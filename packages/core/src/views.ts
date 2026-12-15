import { type RawBuilder, sql } from "kysely";
import type { Column, ColumnKind } from "./conditions.js";
import { type Dialect, jsonNumber } from "./sql.js";
import { CACHE_READ_KEYS, CACHE_WRITE_KEYS } from "./usage.js";

const o = (column: string) => sql.ref(`observations.${column}`);
const t = (column: string) => sql.ref(`traces.${column}`);
const col = (expr: RawBuilder<unknown>, kind: ColumnKind): Column => ({
	expr,
	kind,
});
const seconds = (ms: RawBuilder<unknown>) => sql`(${ms} / 1000.0)`;
const perSecond = (tokens: RawBuilder<unknown>) =>
	sql`case when ${o("latencyMs")} > 0 then ${tokens} / (${o("latencyMs")} / 1000.0) end`;
const isRoot = sql`case when ${o("parentObservationId")} is null then 1 else 0 end`;

/** Tokens of usage keys, one alias group per usage type, summed. */
const usageTokens =
	(groups: readonly (readonly string[])[]) => (dialect: Dialect) =>
		sql.join(
			groups.map(
				(keys) =>
					sql`coalesce(${sql.join(
						keys.map((key) => jsonNumber(dialect, o("usageDetails"), key)),
					)}, 0)`,
			),
			sql` + `,
		);

/**
 * Filter columns of the observations view, as Langfuse names them. Trace
 * fields come from the joined trace.
 */
export const OBSERVATION_COLUMNS: Record<string, Column> = {
	id: col(o("id"), "string"),
	type: col(o("type"), "string"),
	name: col(o("name"), "string"),
	traceId: col(o("traceId"), "string"),
	parentObservationId: col(o("parentObservationId"), "string"),
	startTime: col(o("startTime"), "datetime"),
	endTime: col(o("endTime"), "datetime"),
	environment: col(o("environment"), "string"),
	level: col(o("level"), "string"),
	statusMessage: col(o("statusMessage"), "string"),
	version: col(o("version"), "string"),
	userId: col(t("userId"), "string"),
	sessionId: col(t("sessionId"), "string"),
	isRootObservation: col(isRoot, "boolean"),
	traceName: col(t("name"), "string"),
	traceTags: col(t("tags"), "array"),
	tags: col(t("tags"), "array"),
	release: col(t("release"), "string"),
	traceRelease: col(t("release"), "string"),
	traceVersion: col(t("version"), "string"),
	latency: col(seconds(o("latencyMs")), "number"),
	timeToFirstToken: col(seconds(o("timeToFirstTokenMs")), "number"),
	tokensPerSecond: col(perSecond(o("outputTokens")), "number"),
	inputTokens: col(o("inputTokens"), "number"),
	outputTokens: col(o("outputTokens"), "number"),
	totalTokens: col(o("totalTokens"), "number"),
	tokens: col(o("totalTokens"), "number"),
	inputCost: col(o("inputCost"), "number"),
	outputCost: col(o("outputCost"), "number"),
	totalCost: col(o("totalCost"), "number"),
	model: col(o("model"), "string"),
	providedModelName: col(o("model"), "string"),
	promptName: col(o("promptName"), "string"),
	promptVersion: col(o("promptVersion"), "number"),
	input: col(o("input"), "json"),
	output: col(o("output"), "json"),
	metadata: col(o("metadata"), "object"),
};

/** Filter columns of the `traces` view, a Barnacle extension. */
export const TRACE_COLUMNS: Record<string, Column> = {
	id: col(t("id"), "string"),
	name: col(t("name"), "string"),
	traceName: col(t("name"), "string"),
	userId: col(t("userId"), "string"),
	sessionId: col(t("sessionId"), "string"),
	environment: col(t("environment"), "string"),
	release: col(t("release"), "string"),
	version: col(t("version"), "string"),
	level: col(t("level"), "string"),
	tags: col(t("tags"), "array"),
	timestamp: col(t("timestamp"), "datetime"),
	latency: col(seconds(t("latencyMs")), "number"),
	observationCount: col(t("observationCount"), "number"),
	inputTokens: col(t("inputTokens"), "number"),
	outputTokens: col(t("outputTokens"), "number"),
	totalTokens: col(t("totalTokens"), "number"),
	totalCost: col(t("totalCost"), "number"),
	input: col(t("input"), "json"),
	output: col(t("output"), "json"),
	metadata: col(t("metadata"), "object"),
};

export type Dimension = {
	expr: RawBuilder<unknown>;
	/** Rows of the dimension come from unnesting this JSON array. */
	unnest?: boolean;
	boolean?: boolean;
};

export type Measure = {
	expr: RawBuilder<unknown> | ((dialect: Dialect) => RawBuilder<unknown>);
	/** `count` counts distinct values instead of rows. */
	distinct?: boolean;
};

export type View = {
	base: "observations" | "traces";
	timeColumn: RawBuilder<unknown>;
	columns: Record<string, Column>;
	dimensions: Record<string, Dimension>;
	measures: Record<string, Measure>;
	/** Dimensions that Langfuse refuses to group by. */
	highCardinality: string[];
};

const month = (expr: RawBuilder<unknown>) => sql`substr(${expr}, 1, 7)`;

export const VIEWS: Record<string, View> = {
	observations: {
		base: "observations",
		timeColumn: o("startTime"),
		columns: OBSERVATION_COLUMNS,
		dimensions: {
			environment: { expr: o("environment") },
			type: { expr: o("type") },
			name: { expr: o("name") },
			level: { expr: o("level") },
			version: { expr: o("version") },
			tags: { expr: t("tags"), unnest: true },
			release: { expr: t("release") },
			traceName: { expr: t("name") },
			traceRelease: { expr: t("release") },
			traceVersion: { expr: t("version") },
			providedModelName: { expr: o("model") },
			promptName: { expr: o("promptName") },
			promptVersion: { expr: o("promptVersion") },
			isRootObservation: { expr: isRoot, boolean: true },
			startTimeMonth: { expr: month(o("startTime")) },
		},
		measures: {
			count: { expr: sql`1` },
			latency: { expr: o("latencyMs") },
			streamingLatency: {
				expr: sql`(${o("latencyMs")} - ${o("timeToFirstTokenMs")})`,
			},
			inputTokens: { expr: o("inputTokens") },
			outputTokens: { expr: o("outputTokens") },
			totalTokens: { expr: o("totalTokens") },
			cacheReadTokens: { expr: usageTokens([CACHE_READ_KEYS]) },
			cacheWriteTokens: { expr: usageTokens(CACHE_WRITE_KEYS) },
			outputTokensPerSecond: { expr: perSecond(o("outputTokens")) },
			tokensPerSecond: { expr: perSecond(o("totalTokens")) },
			inputCost: { expr: o("inputCost") },
			outputCost: { expr: o("outputCost") },
			totalCost: { expr: o("totalCost") },
			timeToFirstToken: { expr: o("timeToFirstTokenMs") },
			countScores: { expr: sql`0` },
		},
		highCardinality: [
			"id",
			"traceId",
			"userId",
			"sessionId",
			"parentObservationId",
		],
	},
	traces: {
		base: "traces",
		timeColumn: t("timestamp"),
		columns: TRACE_COLUMNS,
		dimensions: {
			environment: { expr: t("environment") },
			name: { expr: t("name") },
			traceName: { expr: t("name") },
			release: { expr: t("release") },
			version: { expr: t("version") },
			level: { expr: t("level") },
			tags: { expr: t("tags"), unnest: true },
			timestampMonth: { expr: month(t("timestamp")) },
		},
		measures: {
			count: { expr: sql`1` },
			latency: { expr: t("latencyMs") },
			observationCount: { expr: t("observationCount") },
			inputTokens: { expr: t("inputTokens") },
			outputTokens: { expr: t("outputTokens") },
			totalTokens: { expr: t("totalTokens") },
			totalCost: { expr: t("totalCost") },
			uniqueUsers: { expr: t("userId"), distinct: true },
			uniqueSessions: { expr: t("sessionId"), distinct: true },
		},
		highCardinality: ["id", "userId", "sessionId"],
	},
};
