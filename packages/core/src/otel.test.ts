import { describe, expect, test } from "bun:test";
import { ExportResultCode } from "@opentelemetry/core";
import {
	BasicTracerProvider,
	type ReadableSpan,
	SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { createInProcessSpanExporter } from "./otel.js";
import { KEYS, MOUNT, createTestService } from "./test-helpers.js";

describe("createInProcessSpanExporter", () => {
	test("writes spans through the handler without a network call", async () => {
		const { handler } = createTestService();
		const exporter = createInProcessSpanExporter({
			handler,
			basePath: `${MOUNT}/`,
			apiKey: KEYS,
		});
		const provider = new BasicTracerProvider({
			spanProcessors: [new SimpleSpanProcessor(exporter)],
		});
		const span = provider.getTracer("test").startSpan("chat", {
			attributes: { "langfuse.trace.name": "support-chat", "user.id": "u1" },
		});
		const { traceId } = span.spanContext();
		span.end();
		await provider.forceFlush();

		const res = await handler.handle(
			new Request(`http://localhost${MOUNT}/api/public/v2/traces/${traceId}`, {
				headers: { "x-test-user": "alice" },
			}),
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			name: "support-chat",
			userId: "u1",
		});
	});

	test("reports a failure when Barnacle refuses the key pair", async () => {
		const { handler } = createTestService();
		const exporter = createInProcessSpanExporter({
			handler,
			basePath: MOUNT,
			apiKey: { publicKey: KEYS.publicKey, secretKey: "wrong" },
		});
		const provider = new BasicTracerProvider();
		const span = provider.getTracer("test").startSpan("chat");
		span.end();

		const result = await new Promise<{ code: ExportResultCode; error?: Error }>(
			(resolve) => exporter.export([span as unknown as ReadableSpan], resolve),
		);
		expect(result.code).toBe(ExportResultCode.FAILED);
		expect(result.error?.message).toContain("401");
	});
});
