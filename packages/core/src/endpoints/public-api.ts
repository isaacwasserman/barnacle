import { APIError } from "better-call";
import { z } from "zod";
import { headersOf, requireApiKey } from "../auth.js";
import { acceptSpans } from "../ingestion.js";
import { parseOtlpExport } from "../otlp.js";
import {
	DEFAULT_MAX_INGESTION_BYTES,
	type DefineBarnacleEndpoint,
	type SvcCtx,
} from "../types.js";

type Ctx = { context: { serviceCtx: SvcCtx }; request?: Request };

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

async function readLimited(request: Request, limit: number): Promise<string> {
	const declared = Number(request.headers.get("content-length") ?? 0);
	if (declared > limit) {
		throw new APIError("PAYLOAD_TOO_LARGE", {
			message: `Body is larger than ${limit} bytes`,
		});
	}
	if (!request.body) return "";
	const encoding = request.headers.get("content-encoding")?.toLowerCase();
	let stream: ReadableStream<Uint8Array> = request.body;
	if (encoding === "gzip" || encoding === "deflate") {
		stream = stream.pipeThrough(
			new DecompressionStream(encoding) as unknown as TransformStream<
				Uint8Array,
				Uint8Array
			>,
		);
	} else if (encoding && encoding !== "identity") {
		throw new APIError("UNSUPPORTED_MEDIA_TYPE", {
			message: `Content-Encoding "${encoding}" is not supported`,
		});
	}
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			throw new APIError("PAYLOAD_TOO_LARGE", {
				message: `Body is larger than ${limit} bytes`,
			});
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString("utf8");
}

export function createPublicApiEndpoints(
	defineEndpoint: DefineBarnacleEndpoint,
) {
	/** Langfuse SDK health probe. */
	const health = defineEndpoint(
		"/api/public/health",
		{
			method: "GET",
			output: z.object({ status: z.string(), version: z.string() }),
			metadata: { openapi: { tags: ["Ingestion"], summary: "Health check" } },
		},
		async () => ({ status: "OK", version: "barnacle" }),
	);

	/**
	 * OTLP/HTTP trace export, the endpoint that `@langfuse/otel`'s
	 * `LangfuseSpanProcessor` sends to. It accepts OTLP/JSON only.
	 */
	const otelTraces = defineEndpoint(
		"/api/public/otel/v1/traces",
		{
			method: "POST",
			disableBody: true,
			requireRequest: true,
			metadata: {
				openapi: {
					tags: ["Ingestion"],
					summary: "Ingest OpenTelemetry spans (OTLP/JSON)",
					description:
						"Langfuse-compatible OTLP/HTTP trace endpoint. Authenticate with `Authorization: Basic base64(publicKey:secretKey)`. Only `application/json` bodies are accepted; gzip and deflate encodings are supported.",
					security: [{ langfuseBasic: [] }],
				},
			},
		},
		async (ctx) => {
			const {
				context: { serviceCtx: svc },
				request,
			} = ctx as unknown as Ctx & { request: Request };
			requireApiKey(svc.config, headersOf(ctx));
			const contentType =
				request.headers.get("content-type")?.toLowerCase() ?? "";
			if (contentType.includes("protobuf")) {
				return json(
					{
						message:
							"Barnacle accepts OTLP/JSON only. Configure the exporter to send application/json.",
					},
					415,
				);
			}
			const text = await readLimited(
				request,
				svc.config.maxIngestionBytes ?? DEFAULT_MAX_INGESTION_BYTES,
			);
			let body: unknown;
			try {
				body = text ? JSON.parse(text) : {};
			} catch {
				return json({ message: "Body is not valid JSON" }, 400);
			}
			const { spans, rejected } = parseOtlpExport(body);
			try {
				if ((await acceptSpans(svc, spans)) === "busy") {
					const busy = json({ message: "Ingestion buffer is full" }, 503);
					busy.headers.set("retry-after", "1");
					return busy;
				}
			} catch (error) {
				svc.logger.error("failed to store spans", error);
				return json({ message: "Failed to store spans" }, 500);
			}
			if (rejected.length) {
				svc.logger.warn(`rejected ${rejected.length} spans`, rejected);
				return json({
					partialSuccess: {
						rejectedSpans: rejected.length,
						errorMessage: rejected
							.map((r) => `${r.spanId ?? "unknown span"}: ${r.reason}`)
							.join("; "),
					},
				});
			}
			return json({});
		},
	);

	return { health, otelTraces };
}
