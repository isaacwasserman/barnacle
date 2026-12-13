import {
	propagateAttributes,
	startActiveObservation,
	startObservation,
} from "@langfuse/tracing";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const QUESTIONS = [
	"How do I rotate my API key?",
	"Can I connect our own MCP server to the workspace agent?",
	"Why did my usage-based invoice go up this month?",
	"Do you support SSO with Okta?",
];

/** Sends one support-agent trace: an input guardrail, retrieval, a tool call, and a generation. */
export async function supportTrace(options: {
	userId: string;
	sessionId: string;
	question: string;
	fail?: boolean;
}) {
	return propagateAttributes(
		{
			userId: options.userId,
			sessionId: options.sessionId,
			tags: ["support", "demo"],
			traceName: "support-agent",
		},
		() =>
			startActiveObservation(
				"support-agent",
				async (agent) => {
					agent.update({ input: { question: options.question } });

					const guardrail = startObservation(
						"screen-input",
						{ input: { text: options.question } },
						{ asType: "guardrail" },
					);
					await sleep(6);
					guardrail
						.update({ output: { flagged: false, categories: [] } })
						.end();

					const retrieval = startObservation(
						"search-docs",
						{ input: { query: options.question } },
						{ asType: "retriever" },
					);
					await sleep(15);
					retrieval
						.update({
							output: [
								{ id: "kb-12", title: "Workspace settings", score: 0.86 },
								{ id: "kb-48", title: "API keys and MCP servers", score: 0.79 },
							],
						})
						.end();

					const tool = startObservation(
						"lookup-account",
						{ input: { userId: options.userId } },
						{ asType: "tool" },
					);
					await sleep(8);
					if (options.fail) {
						tool
							.update({
								level: "ERROR",
								statusMessage: "Account service timed out after 5s",
							})
							.end();
						agent.update({
							output: { error: "Could not load the account" },
							level: "ERROR",
						});
						return;
					}
					tool
						.update({ output: { plan: "team", seats: 14, status: "active" } })
						.end();

					const generation = startObservation(
						"answer",
						{
							model: "claude-haiku-5-5",
							modelParameters: { effort: "low", max_tokens: 1024 },
							input: [
								{ role: "system", content: "You are a helpful support agent." },
								{ role: "user", content: options.question },
							],
						},
						{ asType: "generation" },
					);
					await sleep(25);
					const answer = `Here is how to handle "${options.question}": open Settings, then Workspace.`;
					generation
						.update({
							output: { role: "assistant", content: answer },
							usageDetails: {
								input: 120 + options.question.length,
								output: 48,
							},
						})
						.end();
					agent.update({ output: { answer } });
				},
				{ asType: "agent" },
			),
	);
}

/** Sends a set of sample traces across a few users and sessions. */
export async function sendSampleTraces(count = 8) {
	for (let i = 0; i < count; i++) {
		const user = `user-${(i % 3) + 1}`;
		await supportTrace({
			userId: user,
			sessionId: `session-${user}-${Math.floor(i / 3) + 1}`,
			question: QUESTIONS[i % QUESTIONS.length] as string,
			fail: i % 5 === 4,
		});
	}
}
