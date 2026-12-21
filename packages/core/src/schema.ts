import type { ServiceDBSchema } from "futonic";

/**
 * Barnacle's tables. Keys are the logical camelCase names that endpoints query;
 * futonic maps them to `barnacle_<snake_case>` tables and columns.
 *
 * Timestamps are ISO-8601 strings in UTC (`Date#toISOString`), so a text sort
 * is a time sort on every dialect. Costs are USD floats.
 */
export const barnacleSchema = {
	tables: {
		traces: {
			name: "traces",
			columns: {
				id: { type: "string", primaryKey: true },
				name: { type: "string", optional: true },
				userId: { type: "string", optional: true },
				sessionId: { type: "string", optional: true },
				environment: { type: "string" },
				release: { type: "string", optional: true },
				version: { type: "string", optional: true },
				tags: { type: "json", optional: true },
				metadata: { type: "json", optional: true },
				input: { type: "json", optional: true },
				output: { type: "json", optional: true },
				timestamp: { type: "string" },
				endTime: { type: "string", optional: true },
				latencyMs: { type: "integer", optional: true },
				level: { type: "string" },
				observationCount: { type: "integer" },
				inputTokens: { type: "integer" },
				outputTokens: { type: "integer" },
				totalTokens: { type: "integer" },
				totalCost: { type: "float", optional: true },
				createdAt: { type: "string" },
				updatedAt: { type: "string" },
			},
			indexes: [
				{ columns: ["timestamp"] },
				{ columns: ["sessionId"] },
				{ columns: ["userId"] },
				{ columns: ["updatedAt"] },
			],
		},
		observations: {
			name: "observations",
			columns: {
				id: { type: "string", primaryKey: true },
				traceId: { type: "string" },
				parentObservationId: { type: "string", optional: true },
				type: { type: "string" },
				name: { type: "string" },
				environment: { type: "string" },
				startTime: { type: "string" },
				endTime: { type: "string", optional: true },
				completionStartTime: { type: "string", optional: true },
				latencyMs: { type: "integer", optional: true },
				timeToFirstTokenMs: { type: "integer", optional: true },
				level: { type: "string" },
				statusMessage: { type: "string", optional: true },
				version: { type: "string", optional: true },
				model: { type: "string", optional: true },
				modelParameters: { type: "json", optional: true },
				input: { type: "json", optional: true },
				output: { type: "json", optional: true },
				metadata: { type: "json", optional: true },
				usageDetails: { type: "json", optional: true },
				costDetails: { type: "json", optional: true },
				inputTokens: { type: "integer" },
				outputTokens: { type: "integer" },
				totalTokens: { type: "integer" },
				inputCost: { type: "float", optional: true },
				outputCost: { type: "float", optional: true },
				totalCost: { type: "float", optional: true },
				promptName: { type: "string", optional: true },
				promptVersion: { type: "integer", optional: true },
				createdAt: { type: "string" },
				updatedAt: { type: "string" },
			},
			indexes: [{ columns: ["traceId"] }, { columns: ["startTime", "id"] }],
		},
		ingestQueue: {
			name: "ingest_queue",
			columns: {
				id: { type: "string", primaryKey: true },
				createdAt: { type: "string" },
				spanCount: { type: "integer" },
				spans: { type: "json" },
			},
			indexes: [{ columns: ["createdAt"] }],
		},
		aliases: {
			name: "aliases",
			columns: {
				id: { type: "string", primaryKey: true },
				target: { type: "string" },
				alias: { type: "string" },
				url: { type: "string", optional: true },
				metadata: { type: "json", optional: true },
			},
			indexes: [{ columns: ["target"], unique: true }],
		},
		/**
		 * Langfuse scores, such as user feedback. A score is on a trace (and
		 * maybe one of its observations) or on a session. `value` holds NUMERIC
		 * and BOOLEAN values; `stringValue` holds CATEGORICAL and TEXT values.
		 */
		scores: {
			name: "scores",
			columns: {
				id: { type: "string", primaryKey: true },
				traceId: { type: "string", optional: true },
				observationId: { type: "string", optional: true },
				sessionId: { type: "string", optional: true },
				name: { type: "string" },
				dataType: { type: "string" },
				value: { type: "float", optional: true },
				stringValue: { type: "string", optional: true },
				comment: { type: "string", optional: true },
				metadata: { type: "json", optional: true },
				environment: { type: "string" },
				source: { type: "string" },
				timestamp: { type: "string" },
				createdAt: { type: "string" },
				updatedAt: { type: "string" },
			},
			indexes: [
				{ columns: ["traceId"] },
				{ columns: ["sessionId"] },
				{ columns: ["timestamp", "id"] },
			],
		},
	},
} satisfies ServiceDBSchema;

export type BarnacleSchema = typeof barnacleSchema;
