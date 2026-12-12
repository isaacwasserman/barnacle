import { LangfuseSpanProcessor } from "@langfuse/otel";
import { context, propagation, trace } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

/** Sets up the official Langfuse v6 SDK to export to a Barnacle mount. */
export function setupLangfuse(options: {
	baseUrl: string;
	publicKey: string;
	secretKey: string;
	environment?: string;
}) {
	const processor = new LangfuseSpanProcessor({
		baseUrl: options.baseUrl,
		publicKey: options.publicKey,
		secretKey: options.secretKey,
		environment: options.environment,
		exportMode: "immediate",
	});
	const provider = new NodeTracerProvider({ spanProcessors: [processor] });
	provider.register();
	return {
		flush: () => processor.forceFlush(),
		shutdown: async () => {
			await provider.shutdown();
			trace.disable();
			context.disable();
			propagation.disable();
		},
	};
}
