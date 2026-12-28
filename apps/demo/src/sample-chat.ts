import { OpenTelemetry } from "@ai-sdk/otel";
import { propagateAttributes } from "@langfuse/tracing";
import {
	type ModelMessage,
	registerTelemetry,
	simulateReadableStream,
	stepCountIs,
	streamText,
	tool,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Step = {
	/** Thinking before the step. An empty string is thinking that the provider does not show, as with Anthropic's omitted display. */
	reasoning?: string;
	text?: string;
	calls?: { name: string; input: Record<string, unknown> }[];
	firstChunkMs: number;
	streamMs: number;
};

const SYSTEM = `You are Tern, a coding agent that works in the acme/checkout repository.
Read the code and the CI logs before you change anything. Run the tests after each edit.
Do not merge pull requests. Ask for a review instead.`;

/** One coding session: each turn is one streamText call and one trace. */
const TURNS: { user: string; steps: Step[] }[] = [
	{
		user: "CI on main has been red since this morning. `cart.test.ts` fails. Can you find out why?",
		steps: [
			{
				reasoning: "",
				text: "I'll look at the failing check first.",
				calls: [{ name: "getCheckRuns", input: { ref: "main", limit: 2 } }],
				firstChunkMs: 420,
				streamMs: 260,
			},
			{
				calls: [
					{ name: "getJobLog", input: { jobId: "job_5521", grep: "FAIL" } },
					{
						name: "listCommits",
						input: { ref: "main", since: "2026-12-12T18:00:00Z" },
					},
				],
				firstChunkMs: 510,
				streamMs: 140,
			},
			{
				calls: [{ name: "readFile", input: { path: "src/pricing/round.ts" } }],
				firstChunkMs: 480,
				streamMs: 110,
			},
			{
				text: "Commit `a41c9e2` (\"Use banker's rounding for invoice totals\") changed `roundMoney` for **every** caller, not only invoices. The cart test expects `5 × $0.025` to round to `$0.13`, but banker's rounding gives `$0.12` for that half-cent case.\n\nDo you want banker's rounding only for invoices, or everywhere?",
				firstChunkMs: 560,
				streamMs: 1900,
			},
		],
	},
	{
		user: "Only invoices. Carts and checkout must keep half-up rounding. Please fix it.",
		steps: [
			{
				calls: [
					{
						name: "searchCode",
						input: { query: "roundMoney(", path: "src/" },
					},
				],
				firstChunkMs: 450,
				streamMs: 120,
			},
			{
				reasoning:
					"Banker's rounding is only a requirement for invoices. The smallest change is an option on `roundMoney` with half-up as the default, so that the other callers stay the same.",
				text: "Three callers use `roundMoney`. Only `invoice/totals.ts` needs banker's rounding, so I'll add a `mode` option with half-up as the default.",
				calls: [
					{
						name: "editFile",
						input: {
							path: "src/pricing/round.ts",
							find: "export function roundMoney(value: number)",
							replace:
								'export function roundMoney(value: number, mode: "half-up" | "half-even" = "half-up")',
						},
					},
					{
						name: "editFile",
						input: {
							path: "src/invoice/totals.ts",
							find: "roundMoney(subtotal)",
							replace: 'roundMoney(subtotal, "half-even")',
						},
					},
				],
				firstChunkMs: 610,
				streamMs: 900,
			},
			{
				calls: [{ name: "runTests", input: { pattern: "pricing|cart" } }],
				firstChunkMs: 430,
				streamMs: 100,
			},
			{
				text: "The test sandbox timed out before it started. Trying again.",
				calls: [{ name: "runTests", input: { pattern: "pricing|cart" } }],
				firstChunkMs: 470,
				streamMs: 280,
			},
			{
				calls: [{ name: "runTests", input: { pattern: "invoice" } }],
				firstChunkMs: 440,
				streamMs: 90,
			},
			{
				text: "Fixed. Here is the result:\n\n1. `roundMoney` takes a `mode` option. The default is half-up again.\n2. `invoice/totals.ts` asks for `half-even`, so invoices keep the new behavior.\n3. 214 pricing and cart tests pass, and 58 invoice tests pass.",
				firstChunkMs: 540,
				streamMs: 1700,
			},
		],
	},
	{
		user: "Great. Open a PR and ask Priya to review it. Also add a test so this can't regress.",
		steps: [
			{
				calls: [
					{
						name: "writeFile",
						input: {
							path: "src/pricing/round.test.ts",
							summary:
								"Adds half-up and half-even cases for 0.125, 0.135, and -0.125.",
						},
					},
				],
				firstChunkMs: 520,
				streamMs: 1200,
			},
			{
				calls: [{ name: "runTests", input: { pattern: "round" } }],
				firstChunkMs: 460,
				streamMs: 90,
			},
			{
				calls: [
					{
						name: "openPullRequest",
						input: {
							branch: "tern/round-money-mode",
							title: "Keep half-up rounding outside invoices",
							reviewers: ["priya"],
						},
					},
				],
				firstChunkMs: 480,
				streamMs: 240,
			},
			{
				text: "Opened **#482 Keep half-up rounding outside invoices** and requested a review from Priya.\n\n- The new `round.test.ts` covers both modes, including negative amounts.\n- CI is running on the branch now.",
				firstChunkMs: 590,
				streamMs: 1600,
			},
		],
	},
	{
		user: "Thanks Tern, that's everything.",
		steps: [
			{
				calls: [{ name: "getCheckRuns", input: { ref: "#482", limit: 1 } }],
				firstChunkMs: 410,
				streamMs: 80,
			},
			{
				text: "You're welcome. CI on #482 is green. I'll leave the merge to Priya.",
				firstChunkMs: 380,
				streamMs: 700,
			},
		],
	},
];

let sandboxFlaked = false;
let fixed = false;
const tools = {
	getCheckRuns: tool({
		description:
			"Returns the latest CI check runs for a branch or pull request.",
		inputSchema: z.object({ ref: z.string(), limit: z.number() }),
		execute: async ({ ref, limit }) => {
			await sleep(150);
			const runs = ref.startsWith("#")
				? [{ job: "job_5590", name: "test", status: "success", took: "3m12s" }]
				: [
						{
							job: "job_5521",
							name: "test",
							status: "failure",
							commit: "a41c9e2",
						},
						{
							job: "job_5498",
							name: "test",
							status: "success",
							commit: "7d03b1f",
						},
					];
			return runs.slice(0, limit);
		},
	}),
	getJobLog: tool({
		description: "Returns the lines of a CI job log that match a pattern.",
		inputSchema: z.object({ jobId: z.string(), grep: z.string() }),
		execute: async () => {
			await sleep(220);
			return [
				"FAIL src/cart/cart.test.ts > applies the bulk discount per line",
				"  expected 0.13, received 0.12",
				"  at src/cart/cart.test.ts:88:31",
			];
		},
	}),
	listCommits: tool({
		description: "Lists the commits on a branch since a time.",
		inputSchema: z.object({ ref: z.string(), since: z.string() }),
		execute: async () => {
			await sleep(140);
			return [
				{
					sha: "a41c9e2",
					author: "mo",
					message: "Use banker's rounding for invoice totals",
				},
			];
		},
	}),
	readFile: tool({
		description: "Reads a file from the repository.",
		inputSchema: z.object({ path: z.string() }),
		execute: async ({ path }) => {
			await sleep(90);
			return {
				path,
				content:
					"export function roundMoney(value: number) {\n\tconst cents = value * 100;\n\treturn roundHalfEven(cents) / 100;\n}\n",
			};
		},
	}),
	searchCode: tool({
		description: "Searches the repository for a string.",
		inputSchema: z.object({ query: z.string(), path: z.string() }),
		execute: async () => {
			await sleep(180);
			return [
				{ path: "src/cart/line.ts", line: 41 },
				{ path: "src/checkout/summary.ts", line: 17 },
				{ path: "src/invoice/totals.ts", line: 63 },
			];
		},
	}),
	editFile: tool({
		description: "Replaces one exact string in a file.",
		inputSchema: z.object({
			path: z.string(),
			find: z.string(),
			replace: z.string(),
		}),
		execute: async ({ path }) => {
			await sleep(60);
			fixed = true;
			return { path, replaced: 1 };
		},
	}),
	writeFile: tool({
		description: "Creates or replaces a file.",
		inputSchema: z.object({ path: z.string(), summary: z.string() }),
		execute: async ({ path }) => {
			await sleep(70);
			return { path, lines: 46 };
		},
	}),
	runTests: tool({
		description: "Runs the test files that match a pattern in a sandbox.",
		inputSchema: z.object({ pattern: z.string() }),
		execute: async ({ pattern }) => {
			await sleep(420);
			if (!sandboxFlaked) {
				sandboxFlaked = true;
				throw new Error("Sandbox did not start within 30s (runner pool busy)");
			}
			if (!fixed) return { passed: 213, failed: 1 };
			const passed = pattern === "invoice" ? 58 : pattern === "round" ? 6 : 214;
			return { passed, failed: 0 };
		},
	}),
	openPullRequest: tool({
		description: "Pushes a branch and opens a pull request.",
		inputSchema: z.object({
			branch: z.string(),
			title: z.string(),
			reviewers: z.array(z.string()),
		}),
		execute: async () => {
			await sleep(310);
			return {
				number: 482,
				url: "https://git.example.com/acme/checkout/pull/482",
			};
		},
	}),
};

function streamChunks(step: Step, inputTokens: number) {
	const words = step.text?.split(/(?<= )/) ?? [];
	const groups: string[] = [];
	for (let i = 0; i < words.length; i += 3)
		groups.push(words.slice(i, i + 3).join(""));
	const chunks = [
		{ type: "stream-start" as const, warnings: [] },
		...(step.reasoning === undefined
			? []
			: [
					{ type: "reasoning-start" as const, id: "r" },
					...(step.reasoning
						? [
								{
									type: "reasoning-delta" as const,
									id: "r",
									delta: step.reasoning,
								},
							]
						: []),
					{
						type: "reasoning-end" as const,
						id: "r",
						providerMetadata: {
							anthropic: { signature: `sig_${"x".repeat(48)}` },
						},
					},
				]),
		...(step.text
			? [
					{ type: "text-start" as const, id: "t" },
					...groups.map((delta) => ({
						type: "text-delta" as const,
						id: "t",
						delta,
					})),
					{ type: "text-end" as const, id: "t" },
				]
			: []),
		...(step.calls ?? []).map((call, i) => ({
			type: "tool-call" as const,
			toolCallId: `call_${Math.random().toString(36).slice(2, 10)}${i}`,
			toolName: call.name,
			input: JSON.stringify(call.input),
		})),
		{
			type: "finish" as const,
			finishReason: step.calls
				? { unified: "tool-calls" as const, raw: "tool_use" }
				: { unified: "stop" as const, raw: "end_turn" },
			usage: {
				inputTokens: {
					total: inputTokens,
					noCache: undefined,
					cacheRead: undefined,
					cacheWrite: undefined,
				},
				outputTokens: {
					total:
						Math.ceil((step.text?.length ?? 0) / 4) +
						(step.calls?.length ?? 0) * 18,
					text: undefined,
					reasoning: undefined,
				},
			},
		},
	];
	return simulateReadableStream({
		chunks,
		initialDelayInMs: step.firstChunkMs,
		chunkDelayInMs: Math.round(step.streamMs / Math.max(1, chunks.length - 1)),
	});
}

/**
 * Sends a four-turn coding-agent session the way a Vercel AI SDK app does: each user
 * message is one streamText agent loop with the whole history, exported by
 * `@ai-sdk/otel`. The model is a scripted mock, the tools are real functions.
 */
export async function sendSampleChat() {
	registerTelemetry(new OpenTelemetry());
	sandboxFlaked = false;
	fixed = false;
	const script = TURNS.flatMap((turn) => turn.steps);
	let cursor = 0;
	const model = new MockLanguageModelV4({
		provider: "anthropic.messages",
		modelId: "claude-sonnet-5-5",
		doStream: async (options) => {
			const step = script[cursor++] as Step;
			const promptChars = JSON.stringify(options.prompt).length;
			return { stream: streamChunks(step, 900 + Math.round(promptChars / 4)) };
		},
	});

	const messages: ModelMessage[] = [];
	for (const turn of TURNS) {
		messages.push({ role: "user", content: turn.user });
		await propagateAttributes(
			{
				userId: "dana@acme.example",
				sessionId: "session-7f3a",
				traceName: "coding-agent",
				tags: ["coding", "agent"],
			},
			async () => {
				const result = streamText({
					model,
					system: SYSTEM,
					messages,
					tools,
					maxOutputTokens: 64000,
					stopWhen: stepCountIs(turn.steps.length + 1),
					telemetry: { functionId: "coding-agent" },
				});
				await result.consumeStream();
				messages.push(...(await result.response).messages);
			},
		);
		await sleep(600);
	}
}
