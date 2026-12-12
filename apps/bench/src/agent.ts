import { OpenTelemetry } from "@ai-sdk/otel";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import type { Context } from "@opentelemetry/api";
import {
	NodeTracerProvider,
	type ReadableSpan,
	type Span,
	type SpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { generateText, registerTelemetry, stepCountIs, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { MemorySampler, summarize } from "./stats.ts";

/**
 * One agent process. `BENCH_TARGET` is the Langfuse base URL, or `off` for no
 * telemetry. With `BENCH_FLUSH_EACH=1` each loop ends with a flush, as a
 * serverless function must.
 */
const env = process.env;
const target = env.BENCH_TARGET ?? "off";
const exportMode = (env.BENCH_EXPORT_MODE ?? "batched") as
	| "batched"
	| "immediate";
const loops = Number(env.BENCH_LOOPS ?? 200);
const concurrency = Number(env.BENCH_CONCURRENCY ?? 10);
const modelDelayMs = Number(env.BENCH_MODEL_DELAY_MS ?? 0);
const flushEach = env.BENCH_FLUSH_EACH === "1";
const TOOL_STEPS = 4;

class SpanCounter implements SpanProcessor {
	ended = 0;
	onStart(_span: Span, _context: Context) {}
	onEnd(_span: ReadableSpan) {
		this.ended++;
	}
	async forceFlush() {}
	async shutdown() {}
}

const counter = new SpanCounter();
let processor: LangfuseSpanProcessor | undefined;
let provider: NodeTracerProvider | undefined;
if (target !== "off") {
	processor = new LangfuseSpanProcessor({
		baseUrl: target,
		publicKey: "pk-bench",
		secretKey: "sk-bench",
		exportMode,
	});
	provider = new NodeTracerProvider({ spanProcessors: [counter, processor] });
	provider.register();
	registerTelemetry(new OpenTelemetry());
}

const filler = (label: string, chars: number) =>
	`${label}: ${"lorem ipsum dolor sit amet ".repeat(Math.ceil(chars / 27))}`.slice(
		0,
		chars,
	);

const sleep = (ms: number) =>
	ms > 0
		? new Promise((resolve) => setTimeout(resolve, ms))
		: Promise.resolve();

const model = new MockLanguageModelV4({
	provider: "mock",
	modelId: "mock-gpt",
	doGenerate: async (options) => {
		await sleep(modelDelayMs);
		const toolResults = options.prompt.filter((m) => m.role === "tool").length;
		const usage = {
			inputTokens: {
				total: 1200 + toolResults * 400,
				noCache: undefined,
				cacheRead: undefined,
				cacheWrite: undefined,
			},
			outputTokens: {
				total: 150,
				text: undefined,
				reasoning: undefined,
			},
		};
		if (toolResults < TOOL_STEPS) {
			return {
				content: [
					{ type: "text", text: filler("thinking", 300) },
					{
						type: "tool-call",
						toolCallId: `call-${toolResults}`,
						toolName: "searchDocs",
						input: JSON.stringify({ query: `question part ${toolResults}` }),
					},
				],
				finishReason: { unified: "tool-calls", raw: "tool_calls" },
				usage,
				warnings: [],
			};
		}
		return {
			content: [{ type: "text", text: filler("answer", 1200) }],
			finishReason: { unified: "stop", raw: "stop" },
			usage,
			warnings: [],
		};
	},
});

const tools = {
	searchDocs: tool({
		description: "Searches the help center.",
		inputSchema: z.object({ query: z.string() }),
		execute: async ({ query }) => ({
			query,
			results: Array.from({ length: 3 }, (_, i) => ({
				title: `Article ${i}`,
				body: filler("article", 500),
			})),
		}),
	}),
};

async function agentLoop(index: number) {
	await generateText({
		model,
		tools,
		stopWhen: stepCountIs(TOOL_STEPS + 2),
		system: filler("system prompt", 1500),
		prompt: filler(`customer question ${index}`, 600),
		telemetry: { functionId: "support-agent" },
	});
}

let exportErrors = 0;
process.on("unhandledRejection", () => {
	exportErrors++;
});
const flush = async () => {
	try {
		await processor?.forceFlush();
	} catch {
		exportErrors++;
	}
};

const memory = new MemorySampler();
const loopMs: number[] = [];
const flushMs: number[] = [];
let next = 0;
const cpuStart = process.cpuUsage();
const wallStart = performance.now();

async function worker() {
	while (next < loops) {
		const index = next++;
		const start = performance.now();
		await agentLoop(index);
		const loopEnd = performance.now();
		if (flushEach) await flush();
		loopMs.push(loopEnd - start);
		if (flushEach) flushMs.push(performance.now() - loopEnd);
	}
}

await Promise.all(Array.from({ length: concurrency }, worker));
const runWallMs = performance.now() - wallStart;
const runCpu = process.cpuUsage(cpuStart);
const finalFlushStart = performance.now();
await flush();
const finalFlushMs = performance.now() - finalFlushStart;
const totalCpu = process.cpuUsage(cpuStart);
await provider?.shutdown();

await Bun.write(
	Bun.stdout,
	`${JSON.stringify({
		loops,
		concurrency,
		spansEnded: counter.ended,
		exportErrors,
		runWallMs,
		runCpuMs: (runCpu.user + runCpu.system) / 1000,
		totalCpuMs: (totalCpu.user + totalCpu.system) / 1000,
		finalFlushMs,
		loopMs: summarize(loopMs),
		flushMs: flushEach ? summarize(flushMs) : null,
		memory: memory.summary(),
	})}\n`,
);
process.exit(0);
