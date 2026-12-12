import {
	propagateAttributes,
	startActiveObservation,
	startObservation,
} from "@langfuse/tracing";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const QUESTIONS = [
	"How do I reset my password?",
	"Can I change my billing email?",
	"Why was my card declined?",
	"Do you have an API for exports?",
];

/** Sends one support-agent trace: retrieval, a tool call, and a generation. */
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

					const retrieval = startObservation(
						"search-docs",
						{ input: { query: options.question } },
						{ asType: "retriever" },
					);
					await sleep(15);
					retrieval
						.update({
							output: [{ id: "kb-12", title: "Account settings", score: 0.82 }],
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
					tool.update({ output: { plan: "pro", status: "active" } }).end();

					const generation = startObservation(
						"answer",
						{
							model: "gpt-4o-mini",
							modelParameters: { temperature: 0.2, max_tokens: 512 },
							input: [
								{ role: "system", content: "You are a helpful support agent." },
								{ role: "user", content: options.question },
							],
						},
						{ asType: "generation" },
					);
					await sleep(25);
					const answer = `Here is how to handle "${options.question}": open Settings, then Account.`;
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
