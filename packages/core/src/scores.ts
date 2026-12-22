import {
	type Expression,
	type ExpressionBuilder,
	type SqlBool,
	sql,
} from "kysely";
import { z } from "zod";
import { bad } from "./conditions.js";
import { upsertRows } from "./ingest.js";
import {
	PROJECT_ID,
	decodeCursor,
	encodeCursor,
	fieldGroups,
	list,
	parseLimit,
} from "./observations-api.js";
import { barnacleSchema } from "./schema.js";
import { type Dialect, readJsonRecord, writeJson } from "./sql.js";
import type { DBTables, Db } from "./types.js";

type ScoreRow = DBTables["scores"];

/** The width of an indexed string column in MySQL. */
const MAX_ID_LENGTH = 255;
const MAX_TEXT_LENGTH = 500;
const MAX_LIMIT = 100;

const DATA_TYPES = ["NUMERIC", "BOOLEAN", "CATEGORICAL", "TEXT"] as const;
type DataType = (typeof DATA_TYPES)[number];

const id = z.string().min(1).max(MAX_ID_LENGTH);

/** Accepts only an absent or null value, because Barnacle has no such feature. */
const unsupported = (feature: string) =>
	z.null({ error: `Barnacle does not support ${feature}` }).optional();

/** One score of `POST /api/public/scores`, as the Langfuse API defines it. */
export const scoreInputSchema = z
	.object({
		id: id.optional(),
		traceId: id.nullish(),
		observationId: id.nullish(),
		sessionId: id.nullish(),
		name: z.string().min(1),
		value: z.union([z.number(), z.string()]),
		dataType: z.enum(DATA_TYPES).optional(),
		comment: z.string().nullish(),
		metadata: z.record(z.string(), z.unknown()).nullish(),
		environment: z
			.string()
			.max(MAX_ID_LENGTH)
			.regex(/^(?!langfuse)[a-z0-9_-]+$/, {
				error:
					"environment must be lowercase letters, digits, - and _, and must not start with langfuse",
			})
			.optional(),
		source: z
			.literal("API", { error: "Barnacle supports only source API" })
			.optional(),
		timestamp: z.iso.datetime({ offset: true }).optional(),
		datasetRunId: unsupported("dataset runs"),
		configId: unsupported("score configs"),
		queueId: unsupported("annotation queues"),
	})
	.superRefine((score, ctx) => {
		const issue = (message: string) =>
			ctx.addIssue({ code: "custom", message });
		if (!score.traceId === !score.sessionId)
			issue("A score needs traceId or sessionId, but not both");
		if (score.observationId && !score.traceId)
			issue("observationId needs traceId");
		const type = dataTypeOf(score);
		const { value } = score;
		if ((type === "NUMERIC" || type === "BOOLEAN") && typeof value !== "number")
			issue(`A ${type} value must be a number`);
		if (type === "BOOLEAN" && value !== 0 && value !== 1)
			issue("A BOOLEAN value must be 0 or 1");
		if (
			(type === "CATEGORICAL" || type === "TEXT") &&
			typeof value !== "string"
		)
			issue(`A ${type} value must be a string`);
		if (
			type === "TEXT" &&
			typeof value === "string" &&
			(value.length < 1 || value.length > MAX_TEXT_LENGTH)
		)
			issue(`A TEXT value must have 1 to ${MAX_TEXT_LENGTH} characters`);
	});

type ParsedScore = z.output<typeof scoreInputSchema>;

/** As in Langfuse, a score without a data type is NUMERIC for a number and CATEGORICAL for a string. */
function dataTypeOf(score: Pick<ParsedScore, "dataType" | "value">): DataType {
	return (
		score.dataType ??
		(typeof score.value === "number" ? "NUMERIC" : "CATEGORICAL")
	);
}

function toRow(score: ParsedScore, now: string): ScoreRow {
	const numeric = typeof score.value === "number";
	return {
		id: score.id ?? crypto.randomUUID(),
		traceId: score.traceId ?? null,
		observationId: score.observationId ?? null,
		sessionId: score.sessionId ?? null,
		name: score.name,
		dataType: dataTypeOf(score),
		value: numeric ? (score.value as number) : null,
		stringValue: numeric ? null : (score.value as string),
		comment: score.comment ?? null,
		metadata: writeJson(score.metadata),
		environment: score.environment ?? "default",
		source: "API",
		timestamp: new Date(score.timestamp ?? now).toISOString(),
		createdAt: now,
		updatedAt: now,
	} as ScoreRow;
}

const UPDATE_COLUMNS = Object.keys(barnacleSchema.tables.scores.columns).filter(
	(column) => column !== "id" && column !== "createdAt",
);

function messageOf(error: z.ZodError): string {
	return error.issues
		.map((i) =>
			i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
		)
		.join("; ");
}

/**
 * Validates each score and upserts the valid ones by id, so a client can
 * change a score by sending it again. The trace does not need to exist yet.
 */
export async function createScores(
	db: Db,
	dialect: Dialect,
	scores: unknown[],
): Promise<{ ids: string[]; errors: { index: number; message: string }[] }> {
	const now = new Date().toISOString();
	const errors: { index: number; message: string }[] = [];
	const rows = new Map<string, ScoreRow>();
	scores.forEach((input, index) => {
		const parsed = scoreInputSchema.safeParse(input);
		if (!parsed.success) {
			errors.push({ index, message: messageOf(parsed.error) });
			return;
		}
		const row = toRow(parsed.data, now);
		// The same id twice in one statement fails on Postgres; the last one wins.
		rows.delete(row.id);
		rows.set(row.id, row);
	});
	await upsertRows(db, dialect, "scores", [...rows.values()], UPDATE_COLUMNS);
	return { ids: [...rows.keys()], errors };
}

/** Deletes a score. False when no score has the id. */
export async function deleteScore(db: Db, scoreId: string): Promise<boolean> {
	const result = await db
		.deleteFrom("scores")
		.where("id", "=", scoreId)
		.executeTakeFirst();
	return Number(result.numDeletedRows) > 0;
}

const FIELD_GROUPS = ["details", "subject", "annotation"] as const;
type FieldGroup = (typeof FIELD_GROUPS)[number];

const QUERY_DATA_TYPES = [...DATA_TYPES, "CORRECTION"];

const filter = z.string().optional();

/** The query of `GET /api/public/v3/scores`. Lists are comma-separated. */
export const scoresQuerySchema = z.object({
	limit: filter,
	cursor: filter,
	fields: filter,
	id: filter,
	name: filter,
	source: filter,
	dataType: filter,
	environment: filter,
	configId: filter,
	queueId: filter,
	authorUserId: filter,
	value: filter,
	valueMin: filter,
	valueMax: filter,
	traceId: filter,
	sessionId: filter,
	observationId: filter,
	experimentId: filter,
	fromTimestamp: filter,
	toTimestamp: filter,
});
type ScoresQuery = z.infer<typeof scoresQuerySchema>;

function finite(value: string, field: string): number {
	const n = Number(value);
	if (value.trim() === "" || !Number.isFinite(n))
		bad(`${field} must be a finite number`);
	return n;
}

function isoOf(value: string, field: string): string {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) bad(`${field} must be an ISO 8601 date`);
	return date.toISOString();
}

/** The `value` filter, as a column and the values to match. */
function valueFilter(raw: string, dataType: string) {
	const values = list(raw);
	if (dataType === "CATEGORICAL")
		return { column: "stringValue" as const, values };
	const toNumber = (v: string) =>
		dataType === "NUMERIC"
			? finite(v, "value")
			: v === "true" || v === "false"
				? Number(v === "true")
				: bad("A BOOLEAN value filter must be true or false");
	return { column: "value" as const, values: values.map(toNumber) };
}

function scoreWhere(query: ScoresQuery) {
	const dataTypes = list(query.dataType).map((t) => t.toUpperCase());
	for (const type of dataTypes)
		if (!QUERY_DATA_TYPES.includes(type)) bad(`Unknown dataType: ${type}`);
	const single = dataTypes.length === 1 ? dataTypes[0] : undefined;
	if (
		query.value !== undefined &&
		!(single === "NUMERIC" || single === "BOOLEAN" || single === "CATEGORICAL")
	)
		bad("value needs one dataType: NUMERIC, BOOLEAN or CATEGORICAL");
	if (
		(query.valueMin !== undefined || query.valueMax !== undefined) &&
		single !== "NUMERIC"
	)
		bad("valueMin and valueMax need dataType NUMERIC");
	if (query.sessionId && (query.traceId || query.observationId))
		bad("sessionId cannot go with traceId or observationId");
	if (query.observationId && !query.traceId) bad("observationId needs traceId");

	const from =
		query.fromTimestamp && isoOf(query.fromTimestamp, "fromTimestamp");
	const to = query.toTimestamp && isoOf(query.toTimestamp, "toTimestamp");
	const value =
		query.value !== undefined && single
			? valueFilter(query.value, single)
			: null;
	const valueMin =
		query.valueMin === undefined ? null : finite(query.valueMin, "valueMin");
	const valueMax =
		query.valueMax === undefined ? null : finite(query.valueMax, "valueMax");
	// Barnacle stores no experiment, config, queue or author scores.
	const none =
		!!query.experimentId ||
		!!query.configId ||
		!!query.queueId ||
		!!query.authorUserId;

	const inList = {
		id: list(query.id),
		name: list(query.name),
		source: list(query.source).map((s) => s.toUpperCase()),
		dataType: dataTypes,
		environment: list(query.environment),
		traceId: list(query.traceId),
		sessionId: list(query.sessionId),
		observationId: list(query.observationId),
	};

	return (eb: ExpressionBuilder<DBTables, "scores">) => {
		const parts: Expression<SqlBool>[] = Object.entries(inList)
			.filter(([, values]) => values.length)
			.map(([column, values]) =>
				eb(`scores.${column as keyof typeof inList}`, "in", values),
			);
		if (none) parts.push(sql<SqlBool>`1 = 0`);
		if (from) parts.push(eb("scores.timestamp", ">=", from));
		if (to) parts.push(eb("scores.timestamp", "<", to));
		if (value) parts.push(eb(`scores.${value.column}`, "in", value.values));
		if (valueMin !== null) parts.push(eb("scores.value", ">=", valueMin));
		if (valueMax !== null) parts.push(eb("scores.value", "<=", valueMax));
		return eb.and(parts);
	};
}

function scoreValue(row: ScoreRow): number | boolean | string {
	if (row.dataType === "BOOLEAN") return Number(row.value) === 1;
	if (row.dataType === "NUMERIC") return Number(row.value);
	return row.stringValue ?? "";
}

function subjectOf(row: ScoreRow) {
	if (row.observationId)
		return {
			kind: "observation",
			id: row.observationId,
			traceId: row.traceId ?? undefined,
		};
	if (row.traceId) return { kind: "trace", id: row.traceId };
	return { kind: "session", id: row.sessionId ?? "" };
}

/** A score in the shape of Langfuse's `GET /api/public/v3/scores`. */
export type Score = ReturnType<typeof toScoreV3>;

function toScoreV3(
	dialect: Dialect,
	row: ScoreRow,
	groups: ReadonlySet<FieldGroup>,
) {
	return {
		id: row.id,
		projectId: PROJECT_ID,
		name: row.name,
		value: scoreValue(row),
		dataType: row.dataType,
		source: row.source,
		timestamp: row.timestamp,
		environment: row.environment,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		...(groups.has("details")
			? {
					comment: row.comment ?? null,
					configId: null,
					metadata: readJsonRecord(dialect, row.metadata) ?? {},
				}
			: {}),
		...(groups.has("subject") ? { subject: subjectOf(row) } : {}),
		...(groups.has("annotation") ? { authorUserId: null, queueId: null } : {}),
	};
}

/** `GET /api/public/v3/scores`, newest first, with keyset cursor paging. */
export async function listScoresV3(
	db: Db,
	dialect: Dialect,
	query: ScoresQuery,
) {
	const groups = fieldGroups(query.fields, FIELD_GROUPS);
	const limit = parseLimit(query.limit, MAX_LIMIT);
	const where = scoreWhere(query);
	let select = db.selectFrom("scores").selectAll().where(where);
	if (query.cursor) {
		const { t, id } = decodeCursor(query.cursor);
		select = select.where((eb) =>
			eb.or([
				eb("scores.timestamp", "<", t),
				eb.and([eb("scores.timestamp", "=", t), eb("scores.id", "<", id)]),
			]),
		);
	}
	const rows = await select
		.orderBy("scores.timestamp", "desc")
		.orderBy("scores.id", "desc")
		.limit(limit + 1)
		.execute();
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	return {
		data: page.map((row) => toScoreV3(dialect, row, groups)),
		meta: {
			limit,
			...(rows.length > limit && last
				? { cursor: encodeCursor({ t: last.timestamp, id: last.id }) }
				: {}),
		},
	};
}
