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
	text?: string;
	calls?: { name: string; input: Record<string, unknown> }[];
	firstChunkMs: number;
	streamMs: number;
};

const SYSTEM = `You are Ferry, the support assistant for Northwind Analytics.
Be concise. Use tools to check account state before you answer.
Never promise refunds or credits; hand billing questions to the billing team.`;

/** One support conversation: each turn is one streamText call and one trace. */
const TURNS: { user: string; steps: Step[] }[] = [
	{
		user: "Hi, my scheduled CSV export to S3 didn't run last night. Workspace is acme-prod.",
		steps: [
			{
				text: "Let me look up the workspace.",
				calls: [{ name: "getWorkspace", input: { slug: "acme-prod" } }],
				firstChunkMs: 420,
				streamMs: 260,
			},
			{
				calls: [{ name: "listExports", input: { workspaceId: "ws_81f2" } }],
				firstChunkMs: 510,
				streamMs: 90,
			},
			{
				calls: [
					{
						name: "getExportRuns",
						input: { exportId: "exp_daily_events", limit: 3 },
					},
				],
				firstChunkMs: 480,
				streamMs: 110,
			},
			{
				text: "Last night's run of **daily-events** (02:00:04 UTC) failed with `AccessDenied: s3:PutObject`. The two runs before it succeeded, so the bucket policy or the export role probably changed yesterday.\n\nDid anyone on your side change the bucket policy, the bucket encryption, or the IAM role?",
				firstChunkMs: 560,
				streamMs: 1900,
			},
		],
	},
	{
		user: "Our infra team moved the bucket to a new KMS key yesterday afternoon. Could that be it?",
		steps: [
			{
				calls: [
					{
						name: "searchDocs",
						input: { query: "S3 export AccessDenied SSE-KMS key policy" },
					},
				],
				firstChunkMs: 450,
				streamMs: 120,
			},
			{
				text: 'Yes, that is the most likely cause. With SSE-KMS, the export role needs permission on the key itself, not only on the bucket. Add this statement to the new key\'s policy:\n\n```json\n{\n  "Sid": "AllowNorthwindExport",\n  "Effect": "Allow",\n  "Principal": { "AWS": "arn:aws:iam::442199007731:role/northwind-export" },\n  "Action": ["kms:GenerateDataKey", "kms:Encrypt"],\n  "Resource": "*"\n}\n```\n\nIn a key policy, `"Resource": "*"` means this key only. Tell me when it is added and I will start a test run.',
				firstChunkMs: 610,
				streamMs: 2600,
			},
		],
	},
	{
		user: "They added it. Can you re-run last night's export? Our dashboards are missing a day.",
		steps: [
			{
				text: "I'll start a small test run first to check the permissions.",
				calls: [
					{
						name: "triggerExport",
						input: { exportId: "exp_daily_events", mode: "test" },
					},
				],
				firstChunkMs: 430,
				streamMs: 300,
			},
			{
				text: "The export API rate-limited that request. Trying again.",
				calls: [
					{
						name: "triggerExport",
						input: { exportId: "exp_daily_events", mode: "test" },
					},
				],
				firstChunkMs: 470,
				streamMs: 280,
			},
			{
				calls: [
					{
						name: "getExportRuns",
						input: { exportId: "exp_daily_events", limit: 1 },
					},
				],
				firstChunkMs: 440,
				streamMs: 90,
			},
			{
				text: "The test run wrote 1,000 rows with the new key. Starting the backfill for 2026-12-12.",
				calls: [
					{
						name: "triggerExport",
						input: {
							exportId: "exp_daily_events",
							mode: "backfill",
							date: "2026-12-12",
						},
					},
				],
				firstChunkMs: 500,
				streamMs: 420,
			},
			{
				text: "The backfill is queued. I'll check that it is writing rows.",
				calls: [
					{
						name: "getExportRuns",
						input: { exportId: "exp_daily_events", limit: 1 },
					},
				],
				firstChunkMs: 460,
				streamMs: 240,
			},
			{
				calls: [
					{
						name: "getExportRuns",
						input: { exportId: "exp_daily_events", limit: 1 },
					},
				],
				firstChunkMs: 450,
				streamMs: 90,
			},
			{
				text: "Done. Here is where things stand:\n\n1. The test run succeeded, so the key policy works.\n2. The backfill for 2026-12-12 is running as `run_9b6`, 61% done, and should finish in about 4 minutes.\n3. The file keeps its usual name, so your dashboards pick it up without changes.",
				firstChunkMs: 540,
				streamMs: 1700,
			},
		],
	},
	{
		user: "Can we get alerted next time an export fails? And will we be charged for the failed run and the re-run?",
		steps: [
			{
				calls: [
					{
						name: "searchDocs",
						input: { query: "export failure notifications" },
					},
					{ name: "getBillingPolicy", input: { topic: "export re-runs" } },
				],
				firstChunkMs: 520,
				streamMs: 160,
			},
			{
				calls: [
					{
						name: "handoffToBilling",
						input: {
							workspaceId: "ws_81f2",
							summary:
								"Export failed after a customer KMS change; asks about charges for the failed run and the backfill.",
						},
					},
				],
				firstChunkMs: 480,
				streamMs: 140,
			},
			{
				text: "Two answers:\n\n- **Alerts:** open Settings → Exports → daily-events → Notifications and add email addresses or a Slack webhook. I can't change notification settings for you.\n- **Charges:** I can't decide on charges, so I've passed this to billing (ticket `BIL-2291`). They reply by email within one business day.",
				firstChunkMs: 590,
				streamMs: 2100,
			},
		],
	},
	{
		user: "Thanks Ferry, that's everything.",
		steps: [
			{
				calls: [
					{
						name: "getExportRuns",
						input: { exportId: "exp_daily_events", limit: 1 },
					},
				],
				firstChunkMs: 410,
				streamMs: 80,
			},
			{
				text: "You're welcome. The backfill is 42% done. The billing email will come separately. Have a good day!",
				firstChunkMs: 380,
				streamMs: 700,
			},
		],
	},
];

let rateLimited = false;
let exportState: "failed" | "tested" | "backfilling" = "failed";
let backfillPolls = 0;
const tools = {
	getWorkspace: tool({
		description: "Finds a workspace by its slug.",
		inputSchema: z.object({ slug: z.string() }),
		execute: async ({ slug }) => {
			await sleep(120);
			return { id: "ws_81f2", slug, plan: "business", region: "eu-west-1" };
		},
	}),
	listExports: tool({
		description: "Lists the scheduled exports of a workspace.",
		inputSchema: z.object({ workspaceId: z.string() }),
		execute: async () => {
			await sleep(160);
			return [
				{
					id: "exp_daily_events",
					name: "daily-events",
					schedule: "0 2 * * *",
					target: "s3://acme-analytics-exports/events/",
				},
				{
					id: "exp_weekly_revenue",
					name: "weekly-revenue",
					schedule: "0 3 * * 1",
					target: "s3://acme-analytics-exports/revenue/",
				},
			];
		},
	}),
	getExportRuns: tool({
		description: "Returns the latest runs of an export.",
		inputSchema: z.object({ exportId: z.string(), limit: z.number() }),
		execute: async ({ limit }) => {
			await sleep(210);
			const runs =
				exportState === "backfilling"
					? [
							{
								run: "run_9b6",
								status: "running",
								progress: ++backfillPolls === 1 ? 0.18 : 0.61,
							},
						]
					: exportState === "tested"
						? [
								{
									run: "run_9b4",
									status: "succeeded",
									rows: 1000,
									mode: "test",
								},
							]
						: [
								{
									run: "run_9a1",
									at: "2026-12-13T02:00:04Z",
									status: "failed",
									error: "AccessDenied: s3:PutObject",
								},
								{
									run: "run_8c7",
									at: "2026-12-12T02:00:03Z",
									status: "succeeded",
									rows: 1204331,
								},
								{
									run: "run_7b2",
									at: "2026-12-11T02:00:05Z",
									status: "succeeded",
									rows: 1188020,
								},
							];
			return runs.slice(0, limit);
		},
	}),
	searchDocs: tool({
		description: "Searches the help center.",
		inputSchema: z.object({ query: z.string() }),
		execute: async ({ query }) => {
			await sleep(180);
			return query.includes("KMS")
				? [
						{ id: "kb-204", title: "Exports to S3 with SSE-KMS", score: 0.91 },
						{
							id: "kb-117",
							title: "Troubleshooting AccessDenied on exports",
							score: 0.84,
						},
					]
				: [{ id: "kb-090", title: "Export notifications", score: 0.88 }];
		},
	}),
	triggerExport: tool({
		description: "Starts an export run.",
		inputSchema: z.object({
			exportId: z.string(),
			mode: z.enum(["test", "backfill"]),
			date: z.string().optional(),
		}),
		execute: async ({ mode }) => {
			await sleep(90);
			if (mode === "test" && !rateLimited) {
				rateLimited = true;
				throw new Error("Export API 429: rate limited, retry after 2s");
			}
			exportState = mode === "test" ? "tested" : "backfilling";
			return mode === "test"
				? { run: "run_9b4", status: "started" }
				: { run: "run_9b6", status: "queued", etaSeconds: 540 };
		},
	}),
	getBillingPolicy: tool({
		description: "Returns the billing policy for a topic.",
		inputSchema: z.object({ topic: z.string() }),
		execute: async () => {
			await sleep(140);
			return { decidedBy: "billing team", agentMayPromise: false };
		},
	}),
	handoffToBilling: tool({
		description: "Opens a billing ticket with a summary.",
		inputSchema: z.object({ workspaceId: z.string(), summary: z.string() }),
		execute: async () => {
			await sleep(260);
			return { ticket: "BIL-2291", replyWithin: "1 business day" };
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
				? { unified: "tool-calls" as const, raw: "tool_calls" }
				: { unified: "stop" as const, raw: "stop" },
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
 * Sends a five-turn support chat the way a Vercel AI SDK app does: each user
 * message is one streamText agent loop with the whole history, exported by
 * `@ai-sdk/otel`. The model is a scripted mock, the tools are real functions.
 */
export async function sendSampleChat() {
	registerTelemetry(new OpenTelemetry());
	rateLimited = false;
	exportState = "failed";
	const script = TURNS.flatMap((turn) => turn.steps);
	let cursor = 0;
	const model = new MockLanguageModelV4({
		provider: "openai.chat",
		modelId: "gpt-4o",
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
				sessionId: "chat-7f3a",
				traceName: "support-chat",
				tags: ["support", "chat"],
			},
			async () => {
				const result = streamText({
					model,
					system: SYSTEM,
					messages,
					tools,
					temperature: 0.3,
					stopWhen: stepCountIs(turn.steps.length + 1),
					telemetry: { functionId: "support-chat" },
				});
				await result.consumeStream();
				messages.push(...(await result.response).messages);
			},
		);
		await sleep(600);
	}
}
