import { z } from "zod";
import { type Alias, aliasSchema } from "./aliases.js";
import {
	type Dialect,
	parseCost,
	readJson,
	readJsonRecord,
	readStringArray,
} from "./sql.js";
import {
	type Db,
	LEVELS,
	OBSERVATION_TYPES,
	type ObservationRow,
	type TraceRow,
} from "./types.js";

const usageSchema = z.record(z.string(), z.number());
const levelSchema = z.enum(LEVELS);

export const traceSummarySchema = z.object({
	id: z.string(),
	name: z.string().nullable(),
	userId: z.string().nullable(),
	sessionId: z.string().nullable(),
	environment: z.string(),
	release: z.string().nullable(),
	version: z.string().nullable(),
	tags: z.array(z.string()),
	timestamp: z.string(),
	endTime: z.string().nullable(),
	latencyMs: z.number().nullable(),
	level: levelSchema,
	observationCount: z.number(),
	inputTokens: z.number(),
	outputTokens: z.number(),
	totalTokens: z.number(),
	totalCost: z.number().nullable(),
	inputPreview: z.string().nullable(),
	outputPreview: z.string().nullable(),
});

export const observationSchema = z.object({
	id: z.string(),
	traceId: z.string(),
	parentObservationId: z.string().nullable(),
	type: z.enum(OBSERVATION_TYPES),
	name: z.string(),
	environment: z.string(),
	startTime: z.string(),
	endTime: z.string().nullable(),
	completionStartTime: z.string().nullable(),
	latencyMs: z.number().nullable(),
	timeToFirstTokenMs: z.number().nullable(),
	level: levelSchema,
	statusMessage: z.string().nullable(),
	version: z.string().nullable(),
	model: z.string().nullable(),
	modelParameters: z.record(z.string(), z.unknown()).nullable(),
	input: z.unknown(),
	output: z.unknown(),
	metadata: z.record(z.string(), z.unknown()).nullable(),
	usageDetails: usageSchema.nullable(),
	costDetails: usageSchema.nullable(),
	inputTokens: z.number(),
	outputTokens: z.number(),
	totalTokens: z.number(),
	totalCost: z.number().nullable(),
	promptName: z.string().nullable(),
	promptVersion: z.number().nullable(),
});

export const traceDetailSchema = traceSummarySchema
	.omit({ inputPreview: true, outputPreview: true })
	.extend({
		input: z.unknown(),
		output: z.unknown(),
		metadata: z.record(z.string(), z.unknown()).nullable(),
		observations: z.array(observationSchema),
		/** More observations exist than `limits` let one response hold. */
		observationsTruncated: z.boolean(),
		aliases: z.array(aliasSchema),
	});

export const sessionSummarySchema = z.object({
	id: z.string(),
	traceCount: z.number(),
	userIds: z.array(z.string()),
	firstSeen: z.string(),
	lastSeen: z.string(),
	durationMs: z.number(),
	totalTokens: z.number(),
	totalCost: z.number().nullable(),
	errorCount: z.number(),
});

export const sessionDetailSchema = sessionSummarySchema.extend({
	traces: z.array(
		traceSummarySchema
			.omit({ inputPreview: true, outputPreview: true })
			.extend({ input: z.unknown(), output: z.unknown() }),
	),
	/** More traces exist than `limits` let one response hold. */
	tracesTruncated: z.boolean(),
	aliases: z.array(aliasSchema),
});

export const userSummarySchema = z.object({
	id: z.string(),
	traceCount: z.number(),
	sessionCount: z.number(),
	firstSeen: z.string(),
	lastSeen: z.string(),
	totalTokens: z.number(),
	totalCost: z.number().nullable(),
	errorCount: z.number(),
});

export type TraceSummary = z.infer<typeof traceSummarySchema>;
export type TraceDetail = z.infer<typeof traceDetailSchema>;
export type Observation = z.infer<typeof observationSchema>;
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
export type SessionDetail = z.infer<typeof sessionDetailSchema>;
export type UserSummary = z.infer<typeof userSummarySchema>;

/** Page metadata of the read API's paged lists. */
export type PageMeta = {
	page: number;
	limit: number;
	totalItems: number;
	totalPages: number;
};
/** `aliases` holds the aliases of ids in `data`. */
export type Page<T> = { data: T[]; meta: PageMeta; aliases: Alias[] };

const PREVIEW_LENGTH = 240;

/** A short one-line text form of an input or output value, for list views. */
export function preview(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	const text = typeof value === "string" ? value : JSON.stringify(value);
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > PREVIEW_LENGTH
		? `${flat.slice(0, PREVIEW_LENGTH)}…`
		: flat;
}

function traceBase(dialect: Dialect, row: TraceRow) {
	return {
		id: row.id,
		name: row.name ?? null,
		userId: row.userId ?? null,
		sessionId: row.sessionId ?? null,
		environment: row.environment,
		release: row.release ?? null,
		version: row.version ?? null,
		tags: readStringArray(dialect, row.tags),
		timestamp: row.timestamp,
		endTime: row.endTime ?? null,
		latencyMs: row.latencyMs ?? null,
		level: row.level as TraceSummary["level"],
		observationCount: Number(row.observationCount),
		inputTokens: Number(row.inputTokens),
		outputTokens: Number(row.outputTokens),
		totalTokens: Number(row.totalTokens),
		totalCost: parseCost(row.totalCost),
	};
}

export function toTraceSummary(dialect: Dialect, row: TraceRow): TraceSummary {
	return {
		...traceBase(dialect, row),
		inputPreview: preview(readJson(dialect, row.input)),
		outputPreview: preview(readJson(dialect, row.output)),
	};
}

export function toTraceWithIo(dialect: Dialect, row: TraceRow) {
	return {
		...traceBase(dialect, row),
		input: readJson(dialect, row.input),
		output: readJson(dialect, row.output),
	};
}

export function toTraceDetail(
	dialect: Dialect,
	row: TraceRow,
	observations: Observation[],
	aliases: Alias[],
	observationsTruncated = false,
): TraceDetail {
	return {
		...toTraceWithIo(dialect, row),
		metadata: readJsonRecord(dialect, row.metadata),
		observations,
		observationsTruncated,
		aliases,
	};
}

function toUsage(
	dialect: Dialect,
	value: unknown,
): Record<string, number> | null {
	const record = readJsonRecord(dialect, value);
	if (!record) return null;
	return Object.fromEntries(
		Object.entries(record).filter(([, v]) => typeof v === "number"),
	) as Record<string, number>;
}

export function toObservation(
	dialect: Dialect,
	row: ObservationRow,
): Observation {
	return {
		id: row.id,
		traceId: row.traceId,
		parentObservationId: row.parentObservationId ?? null,
		type: row.type as Observation["type"],
		name: row.name,
		environment: row.environment,
		startTime: row.startTime,
		endTime: row.endTime ?? null,
		completionStartTime: row.completionStartTime ?? null,
		latencyMs: row.latencyMs ?? null,
		timeToFirstTokenMs: row.completionStartTime
			? Math.max(
					0,
					Date.parse(row.completionStartTime) - Date.parse(row.startTime),
				)
			: null,
		level: row.level as Observation["level"],
		statusMessage: row.statusMessage ?? null,
		version: row.version ?? null,
		model: row.model ?? null,
		modelParameters: readJsonRecord(dialect, row.modelParameters),
		input: readJson(dialect, row.input),
		output: readJson(dialect, row.output),
		metadata: readJsonRecord(dialect, row.metadata),
		usageDetails: toUsage(dialect, row.usageDetails),
		costDetails: toUsage(dialect, row.costDetails),
		inputTokens: Number(row.inputTokens),
		outputTokens: Number(row.outputTokens),
		totalTokens: Number(row.totalTokens),
		totalCost: parseCost(row.totalCost),
		promptName: row.promptName ?? null,
		promptVersion: row.promptVersion ?? null,
	};
}
