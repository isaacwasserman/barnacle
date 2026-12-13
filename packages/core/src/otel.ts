import { type ExportResult, ExportResultCode } from "@opentelemetry/core";
import { JsonTraceSerializer } from "@opentelemetry/otlp-transformer";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";
import type { ApiKeyPair } from "./types.js";

export type InProcessSpanExporterOptions = {
	/** The handler from `barnacle.createHandler`. */
	handler: { handle: (request: Request) => Promise<Response> | Response };
	/** The `basePath` given to `barnacle.createHandler`. */
	basePath: string;
	/** The `config.apiKey` given to `createBarnacle`. */
	apiKey: ApiKeyPair;
};

/**
 * An OpenTelemetry span exporter that gives spans to Barnacle's OTLP endpoint
 * in this process, without a network round trip. Use it when Barnacle runs in
 * the same process as the code that makes the AI calls.
 */
export function createInProcessSpanExporter({
	handler,
	basePath,
	apiKey,
}: InProcessSpanExporterOptions): SpanExporter {
	const url = `http://localhost${basePath.replace(/\/$/, "")}/api/public/otel/v1/traces`;
	const authorization = `Basic ${btoa(`${apiKey.publicKey}:${apiKey.secretKey}`)}`;
	return {
		export(
			spans: ReadableSpan[],
			resultCallback: (result: ExportResult) => void,
		) {
			const body = JsonTraceSerializer.serializeRequest(spans);
			if (!body) {
				resultCallback({ code: ExportResultCode.FAILED });
				return;
			}
			const request = new Request(url, {
				method: "POST",
				headers: { authorization, "content-type": "application/json" },
				body: new TextDecoder().decode(body),
			});
			Promise.resolve()
				.then(() => handler.handle(request))
				.then(async (response) => {
					if (response.ok) {
						resultCallback({ code: ExportResultCode.SUCCESS });
						return;
					}
					resultCallback({
						code: ExportResultCode.FAILED,
						error: new Error(
							`Barnacle refused ${spans.length} spans: ${response.status} ${await response.text()}`,
						),
					});
				})
				.catch((error: unknown) => {
					resultCallback({
						code: ExportResultCode.FAILED,
						error: error instanceof Error ? error : new Error(String(error)),
					});
				});
		},
		shutdown: () => Promise.resolve(),
	};
}
