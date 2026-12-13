import { setupLangfuse } from "../src/langfuse-sdk";
import { sendSampleChat } from "../src/sample-chat";
import { sendSampleTraces } from "../src/sample-traces";

const baseUrl =
	process.env.LANGFUSE_BASE_URL ?? "http://localhost:3000/api/observability";
const sdk = setupLangfuse({
	baseUrl,
	publicKey: process.env.LANGFUSE_PUBLIC_KEY ?? "pk-lf-demo",
	secretKey: process.env.LANGFUSE_SECRET_KEY ?? "sk-lf-demo",
	environment: process.env.LANGFUSE_TRACING_ENVIRONMENT ?? "development",
});
await sendSampleTraces(Number(process.env.COUNT ?? 12));
await sendSampleChat();
await sdk.flush();
await sdk.shutdown();
console.log(`Sent sample traces to ${baseUrl}`);
