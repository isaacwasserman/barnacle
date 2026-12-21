import {
	type LangfuseAgent,
	propagateAttributes,
	startActiveObservation,
	startObservation,
} from "@langfuse/tracing";
import { setupLangfuse } from "../src/langfuse-sdk";

/**
 * Sends traffic that looks like a real app until you stop it: users open
 * sessions, send a few turns with pauses between them, and side jobs run
 * beside the turns. Each session has one main trace name.
 */

const baseUrl =
	process.env.LANGFUSE_BASE_URL ?? "http://localhost:3000/api/observability";
const SESSIONS_PER_MINUTE = Number(process.env.SESSIONS_PER_MINUTE ?? 6);
const MAX_SESSIONS = Number(process.env.MAX_SESSIONS ?? 20);
const ERROR_RATE = Number(process.env.ERROR_RATE ?? 0.03);

const sdk = setupLangfuse({
	baseUrl,
	publicKey: process.env.LANGFUSE_PUBLIC_KEY ?? "pk-lf-demo",
	secretKey: process.env.LANGFUSE_SECRET_KEY ?? "sk-lf-demo",
	environment: process.env.LANGFUSE_TRACING_ENVIRONMENT ?? "development",
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const between = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]) =>
	items[Math.floor(Math.random() * items.length)] as T;
const fails = () => Math.random() < ERROR_RATE;

const QUESTIONS = [
	"How do I rotate my API key?",
	"Can I connect our own MCP server?",
	"Why did my invoice go up this month?",
	"Do you support SSO with Okta?",
	"How do I export my data?",
	"Can I add a second workspace?",
];

class Failure extends Error {}

/** Output speed of each model, in tokens per second. */
const SPEED = { "claude-haiku-5-5": 120, "claude-sonnet-5-5": 55 } as const;
type Model = keyof typeof SPEED;

/**
 * A generation that streams: the first token comes after a wait, then the
 * output streams at the model's speed, so a long answer takes many seconds.
 */
async function generate(
	name: string,
	input: unknown,
	{
		model = "claude-sonnet-5-5",
		tokens = [150, 600],
	}: { model?: Model; tokens?: [number, number] } = {},
) {
	const generation = startObservation(
		name,
		{ model, input },
		{ asType: "generation" },
	);
	await sleep(between(600, 2500));
	if (fails()) {
		generation
			.update({
				level: "ERROR",
				statusMessage: "429 rate limited by the model provider",
			})
			.end();
		throw new Failure("The model provider is busy");
	}
	generation.update({ completionStartTime: new Date() });
	const outputTokens = Math.round(between(...tokens));
	await sleep((outputTokens / SPEED[model]) * 1000);
	const output = {
		role: "assistant",
		content: `A reply to ${JSON.stringify(input).slice(0, 40)}`,
	};
	generation
		.update({
			output,
			usageDetails: {
				input: Math.round(between(1500, 12000)),
				output: outputTokens,
			},
		})
		.end();
	return output;
}

async function step(
	name: string,
	asType: "tool" | "retriever" | "guardrail",
	ms: [number, number],
	output: unknown,
) {
	const span = startObservation(
		name,
		{ input: { name } },
		{
			asType: asType as "tool",
		},
	);
	await sleep(between(...ms));
	if (fails()) {
		span.update({ level: "ERROR", statusMessage: `${name} timed out` }).end();
		throw new Failure(`${name} failed`);
	}
	span.update({ output }).end();
}

/** Runs one trace; a failure marks the trace as an error. */
function trace(
	name: string,
	ids: { userId: string; sessionId: string },
	input: unknown,
	body: () => Promise<unknown>,
) {
	return propagateAttributes(
		{ ...ids, traceName: name, tags: ["simulation"] },
		() =>
			startActiveObservation(
				name,
				async (root: LangfuseAgent) => {
					root.update({ input });
					try {
						root.update({ output: await body() });
					} catch (error) {
						if (!(error instanceof Failure)) throw error;
						root.update({ level: "ERROR", statusMessage: error.message });
					}
				},
				{ asType: "agent" },
			),
	);
}

const TOOLS = [
	"lookup-account",
	"list-invoices",
	"check-status",
	"search-orders",
];

/** A support agent turn: about 10 to 40 seconds, with one to three tool rounds. */
const supportTurn = (question: string) => async () => {
	await step("screen-input", "guardrail", [300, 1000], { flagged: false });
	await step("search-docs", "retriever", [800, 2500], [{ id: "kb-12" }]);
	const rounds = Math.floor(between(0, 3));
	for (let i = 0; i < rounds; i++) {
		await generate("choose-tool", question, { tokens: [30, 120] });
		await step(pick(TOOLS), "tool", [1000, 6000], { ok: true });
	}
	return generate("answer", [{ role: "user", content: question }], {
		tokens: [250, 900],
	});
};

/** A research agent turn: about one to three minutes, with parallel tools. */
const researchTurn = (question: string) => async () => {
	const plan = await generate("plan", question, { tokens: [300, 800] });
	const rounds = 2 + Math.floor(Math.random() * 3);
	for (let i = 0; i < rounds; i++) {
		// Tool calls run at the same time, so they overlap on the timeline.
		await Promise.all(
			["web-search", "read-page", "query-db", "fetch-paper"]
				.slice(0, 2 + Math.floor(Math.random() * 3))
				.map((tool) => step(tool, "tool", [3000, 20000], { ok: true })),
		);
		await generate("reflect", plan, { tokens: [100, 400] });
	}
	await generate("write-report", plan, { tokens: [1000, 3000] });
	return { report: "done" };
};

const KINDS = [
	{ name: "support-chat", turn: supportTurn, turns: [3, 10] },
	{ name: "research-agent", turn: researchTurn, turns: [1, 4] },
] as const;

let open = 0;
let sessionCount = 0;

async function session() {
	open++;
	const n = ++sessionCount;
	const kind = Math.random() < 0.75 ? KINDS[0] : KINDS[1];
	const ids = {
		userId: `user-${Math.floor(Math.random() * 20) + 1}`,
		sessionId: `sim-${Date.now().toString(36)}-${n}`,
	};
	const turns = Math.round(between(kind.turns[0], kind.turns[1]));
	const sideJobs: Promise<unknown>[] = [];
	try {
		for (let i = 0; i < turns; i++) {
			const question = pick(QUESTIONS);
			await trace(kind.name, ids, { question }, kind.turn(question));
			if (i === 0)
				sideJobs.push(
					trace("title-generation", ids, { turns: 1 }, () =>
						generate("title", question, {
							model: "claude-haiku-5-5",
							tokens: [8, 20],
						}),
					),
				);
			if (Math.random() < 0.2)
				sideJobs.push(
					trace("moderation", ids, { question }, () =>
						step("classify", "guardrail", [400, 1500], { safe: true }),
					),
				);
			// The user reads the answer and types the next message.
			await sleep(between(10_000, 60_000));
		}
		await trace("memory-extraction", ids, { turns }, () =>
			generate("extract-facts", { turns }, { tokens: [200, 700] }),
		);
		await Promise.all(sideJobs);
	} finally {
		open--;
	}
}

let stopping = false;
async function stop() {
	if (stopping) return;
	stopping = true;
	console.log("\nStopping: sending the last spans...");
	await sdk.flush();
	await sdk.shutdown();
	process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

console.log(
	`Sending simulated traffic to ${baseUrl}: ${SESSIONS_PER_MINUTE} sessions a minute, at most ${MAX_SESSIONS} open. Press Ctrl+C to stop.`,
);
while (!stopping) {
	if (open < MAX_SESSIONS)
		session().catch((error) => console.error("Session failed:", error));
	// Exponential gaps give the uneven arrivals of real users.
	await sleep((-Math.log(1 - Math.random()) * 60_000) / SESSIONS_PER_MINUTE);
}
