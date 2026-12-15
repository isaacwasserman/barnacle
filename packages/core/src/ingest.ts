import { sql } from "kysely";
import type {
	ObservationInput,
	ParsedSpan,
	TraceUpdate,
	UsageDetails,
} from "./otlp.js";
import {
	type Dialect,
	readJson,
	readJsonRecord,
	readStringArray,
	writeJson,
} from "./sql.js";
import type {
	Db,
	ModelPrice,
	ObservationRow,
	SvcCtx,
	TraceRow,
} from "./types.js";

type Tokens = {
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
};

function pick(usage: UsageDetails, ...keys: string[]): number | undefined {
	for (const key of keys) if (usage[key] !== undefined) return usage[key];
	return undefined;
}

export function tokensOf(usage: UsageDetails | null): Tokens {
	if (!usage) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
	const input =
		pick(usage, "input", "prompt_tokens", "promptTokens", "input_tokens") ?? 0;
	const output =
		pick(
			usage,
			"output",
			"completion_tokens",
			"completionTokens",
			"output_tokens",
		) ?? 0;
	const total =
		pick(usage, "total", "total_tokens", "totalTokens") ?? input + output;
	return {
		inputTokens: Math.round(input),
		outputTokens: Math.round(output),
		totalTokens: Math.round(total),
	};
}

/** The first configured price whose `match` fits the model. */
export function findPrice(
	prices: ModelPrice[] | undefined,
	model: string,
): ModelPrice | undefined {
	return prices?.find((p) =>
		typeof p.match === "string" ? p.match === model : p.match.test(model),
	);
}

/** The SDK's cost when it sent one, else a cost from the configured prices. */
export function costOf(
	observation: ObservationInput,
	tokens: Tokens,
	prices: ModelPrice[] | undefined,
): { details: UsageDetails | null; total: number | null } {
	const sent = observation.costDetails;
	if (sent) {
		const total =
			sent.total ?? Object.entries(sent).reduce((sum, [, v]) => sum + v, 0);
		return { details: sent, total };
	}
	if (!observation.model || !prices?.length || !tokens.totalTokens) {
		return { details: null, total: null };
	}
	const model = observation.model;
	const price = findPrice(prices, model);
	if (!price) return { details: null, total: null };
	const round = (n: number) => Number(n.toFixed(12));
	const input = round(tokens.inputTokens * price.inputPerToken);
	const output = round(tokens.outputTokens * price.outputPerToken);
	const total = round(input + output);
	return { details: { input, output, total }, total };
}

/** The sum of the cost keys that start with `prefix`, as Langfuse sums them. */
function costPart(details: UsageDetails | null, prefix: string): number | null {
	if (!details) return null;
	const parts = Object.entries(details).filter(([key]) =>
		key.startsWith(prefix),
	);
	return parts.length ? parts.reduce((sum, [, value]) => sum + value, 0) : null;
}

function toObservationRow(
	observation: ObservationInput,
	prices: ModelPrice[] | undefined,
	now: string,
): ObservationRow {
	const tokens = tokensOf(observation.usageDetails);
	const cost = costOf(observation, tokens, prices);
	const latencyMs = observation.endTime
		? Math.max(
				0,
				Date.parse(observation.endTime) - Date.parse(observation.startTime),
			)
		: null;
	return {
		id: observation.id,
		traceId: observation.traceId,
		parentObservationId: observation.parentObservationId,
		type: observation.type,
		name: observation.name,
		environment: observation.environment,
		startTime: observation.startTime,
		endTime: observation.endTime,
		completionStartTime: observation.completionStartTime,
		latencyMs,
		timeToFirstTokenMs: observation.completionStartTime
			? Math.max(
					0,
					Date.parse(observation.completionStartTime) -
						Date.parse(observation.startTime),
				)
			: null,
		level: observation.level,
		statusMessage: observation.statusMessage,
		version: observation.version,
		model: observation.model,
		modelParameters: writeJson(observation.modelParameters),
		input: writeJson(observation.input),
		output: writeJson(observation.output),
		metadata: writeJson(observation.metadata),
		usageDetails: writeJson(observation.usageDetails),
		costDetails: writeJson(cost.details),
		...tokens,
		inputCost: costPart(cost.details, "input"),
		outputCost: costPart(cost.details, "output"),
		totalCost: cost.total,
		promptName: observation.promptName,
		promptVersion: observation.promptVersion,
		createdAt: now,
		updatedAt: now,
	};
}

type TraceState = {
	name: string | null;
	userId: string | null;
	sessionId: string | null;
	environment: string;
	release: string | null;
	version: string | null;
	tags: string[];
	metadata: Record<string, unknown> | null;
	input: unknown;
	output: unknown;
};

function stateFromRow(dialect: Dialect, row: TraceRow): TraceState {
	return {
		name: row.name,
		userId: row.userId,
		sessionId: row.sessionId,
		environment: row.environment,
		release: row.release,
		version: row.version,
		tags: readStringArray(dialect, row.tags),
		metadata: readJsonRecord(dialect, row.metadata),
		input: readJson(dialect, row.input),
		output: readJson(dialect, row.output),
	};
}

function emptyState(environment: string): TraceState {
	return {
		name: null,
		userId: null,
		sessionId: null,
		environment,
		release: null,
		version: null,
		tags: [],
		metadata: null,
		input: null,
		output: null,
	};
}

export function mergeTrace(state: TraceState, update: TraceUpdate): TraceState {
	const { explicit, fallback } = update;
	const tags = explicit.tags
		? [...new Set([...state.tags, ...explicit.tags])]
		: state.tags;
	return {
		name: explicit.name ?? state.name ?? fallback.name ?? null,
		userId: explicit.userId ?? state.userId,
		sessionId: explicit.sessionId ?? state.sessionId,
		environment:
			state.environment === "default" ? update.environment : state.environment,
		release: explicit.release ?? state.release,
		version: explicit.version ?? state.version,
		tags,
		metadata: explicit.metadata
			? { ...state.metadata, ...explicit.metadata }
			: state.metadata,
		input: explicit.input ?? state.input ?? fallback.input ?? null,
		output: explicit.output ?? state.output ?? fallback.output ?? null,
	};
}

function traceColumns(state: TraceState) {
	return {
		name: state.name,
		userId: state.userId,
		sessionId: state.sessionId,
		environment: state.environment,
		release: state.release,
		version: state.version,
		tags: state.tags.length ? JSON.stringify(state.tags) : null,
		metadata: writeJson(state.metadata),
		input: writeJson(state.input),
		output: writeJson(state.output),
	};
}

const OBSERVATION_UPDATE_COLUMNS = [
	"traceId",
	"parentObservationId",
	"type",
	"name",
	"environment",
	"startTime",
	"endTime",
	"completionStartTime",
	"latencyMs",
	"timeToFirstTokenMs",
	"level",
	"statusMessage",
	"version",
	"model",
	"modelParameters",
	"input",
	"output",
	"metadata",
	"usageDetails",
	"costDetails",
	"inputTokens",
	"outputTokens",
	"totalTokens",
	"inputCost",
	"outputCost",
	"totalCost",
	"promptName",
	"promptVersion",
	"updatedAt",
] as const satisfies readonly (keyof ObservationRow)[];

const TRACE_UPDATE_COLUMNS = [
	"name",
	"userId",
	"sessionId",
	"environment",
	"release",
	"version",
	"tags",
	"metadata",
	"input",
	"output",
	"timestamp",
	"endTime",
	"latencyMs",
	"level",
	"observationCount",
	"inputTokens",
	"outputTokens",
	"totalTokens",
	"totalCost",
	"updatedAt",
] as const satisfies readonly (keyof TraceRow)[];

/** Rows per INSERT, so one statement stays under the bind-parameter limits. */
const CHUNK_ROWS = 500;

function chunks<T>(rows: T[]): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < rows.length; i += CHUNK_ROWS)
		out.push(rows.slice(i, i + CHUNK_ROWS));
	return out;
}

const snakeCase = (name: string) =>
	name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * The incoming value of a column in an upsert. It is raw SQL because futonic's
 * table-prefix plugin would rename a `excluded` table reference.
 */
export function incoming(dialect: Dialect, column: string) {
	const name = snakeCase(column);
	return dialect === "mysql"
		? sql.raw(`values(\`${name}\`)`)
		: sql.raw(`excluded."${name}"`);
}

async function upsertRows(
	trx: Db,
	dialect: Dialect,
	table: "observations" | "traces",
	rows: (ObservationRow | TraceRow)[],
	updateColumns: readonly string[],
): Promise<void> {
	const updates = Object.fromEntries(
		updateColumns.map((column) => [column, incoming(dialect, column)]),
	);
	for (const chunk of chunks(rows)) {
		const insert = trx.insertInto(table).values(chunk as never);
		await (dialect === "mysql"
			? insert.onDuplicateKeyUpdate(updates as never)
			: insert.onConflict((oc) => oc.column("id").doUpdateSet(updates as never))
		).execute();
	}
}

type Totals = Pick<
	TraceRow,
	| "timestamp"
	| "endTime"
	| "latencyMs"
	| "level"
	| "observationCount"
	| "inputTokens"
	| "outputTokens"
	| "totalTokens"
	| "totalCost"
>;

type PreviousObservation = Pick<
	ObservationRow,
	"inputTokens" | "outputTokens" | "totalTokens" | "totalCost"
>;

const SEVERITY: Record<string, number> = { DEFAULT: 0, WARNING: 1, ERROR: 2 };

/**
 * Adds a batch to a trace's stored totals. A re-sent observation adds the
 * difference to its earlier version. Only roots set the level, because a
 * failed child such as a tool call is often recovered from. The level only
 * goes up, so a re-sent root that drops from ERROR does not lower it.
 */
export function addToTotals<T extends Totals>(
	totals: T,
	batch: ObservationRow[],
	previous: Map<string, PreviousObservation>,
): T {
	const next = { ...totals };
	for (const row of batch) {
		const before = previous.get(row.id);
		if (!before) next.observationCount += 1;
		next.inputTokens += row.inputTokens - (before?.inputTokens ?? 0);
		next.outputTokens += row.outputTokens - (before?.outputTokens ?? 0);
		next.totalTokens += row.totalTokens - (before?.totalTokens ?? 0);
		if (row.totalCost !== null || before?.totalCost != null) {
			next.totalCost =
				(next.totalCost ?? 0) + (row.totalCost ?? 0) - (before?.totalCost ?? 0);
		}
		if (row.startTime < next.timestamp) next.timestamp = row.startTime;
		if (row.endTime && (!next.endTime || row.endTime > next.endTime))
			next.endTime = row.endTime;
		if (
			!row.parentObservationId &&
			(SEVERITY[row.level] ?? 0) > (SEVERITY[next.level] ?? 0)
		)
			next.level = row.level;
	}
	next.latencyMs = next.endTime
		? Math.max(0, Date.parse(next.endTime) - Date.parse(next.timestamp))
		: null;
	return next;
}

/** Stores parsed spans in one transaction: upserts observations, then merges traces. */
export async function ingestSpans(
	svc: SvcCtx,
	spans: ParsedSpan[],
): Promise<void> {
	if (!spans.length) return;
	await svc.db
		.transaction()
		.execute((trx) =>
			writeSpans(trx, svc.dialect, spans, svc.config.modelPrices),
		);
}

export async function writeSpans(
	trx: Db,
	dialect: Dialect,
	spans: ParsedSpan[],
	prices: ModelPrice[] | undefined,
): Promise<void> {
	// A crash can lose the last few hundred milliseconds of commits, but not
	// corrupt them. A queued batch is then still in the queue, because its delete
	// is lost too. Waiting for the WAL flush made each batch about 4x slower.
	if (dialect === "pg")
		await sql`set local synchronous_commit = off`.execute(trx);
	const now = new Date().toISOString();
	const observations = new Map<string, ObservationRow>();
	for (const { observation } of spans)
		observations.set(
			observation.id,
			toObservationRow(observation, prices, now),
		);
	const updatesByTrace = new Map<string, TraceUpdate[]>();
	for (const { trace } of spans) {
		const updates = updatesByTrace.get(trace.traceId) ?? [];
		updates.push(trace);
		updatesByTrace.set(trace.traceId, updates);
	}
	const rowsByTrace = new Map<string, ObservationRow[]>();
	for (const row of observations.values()) {
		const rows = rowsByTrace.get(row.traceId) ?? [];
		rows.push(row);
		rowsByTrace.set(row.traceId, rows);
	}
	const traceIds = [...updatesByTrace.keys()].sort();

	const previous = new Map<string, PreviousObservation>(
		(
			await trx
				.selectFrom("observations")
				.select([
					"id",
					"inputTokens",
					"outputTokens",
					"totalTokens",
					"totalCost",
				])
				.where("id", "in", [...observations.keys()])
				.execute()
		).map((row) => [row.id, row]),
	);
	const sortedRows = [...observations.values()].sort((a, b) =>
		a.id < b.id ? -1 : 1,
	);
	await upsertRows(
		trx,
		dialect,
		"observations",
		sortedRows,
		OBSERVATION_UPDATE_COLUMNS,
	);

	// The trace row must exist before the lock, so concurrent batches for one
	// trace wait for each other instead of racing on the insert. The lock comes
	// last to keep it short.
	const skeletons = trx.insertInto("traces").values(
		traceIds.map((id) => ({
			id,
			...traceColumns(
				emptyState(updatesByTrace.get(id)?.[0]?.environment ?? "default"),
			),
			timestamp: (rowsByTrace.get(id) ?? [])
				.map((row) => row.startTime)
				.sort()[0] as string,
			endTime: null,
			latencyMs: null,
			level: "DEFAULT",
			observationCount: 0,
			inputTokens: 0,
			outputTokens: 0,
			totalTokens: 0,
			totalCost: null,
			createdAt: now,
			updatedAt: now,
		})),
	);
	await (dialect === "mysql"
		? skeletons.ignore()
		: skeletons.onConflict((oc) => oc.column("id").doNothing())
	).execute();
	let locking = trx
		.selectFrom("traces")
		.selectAll()
		.where("id", "in", traceIds)
		.orderBy("id");
	if (dialect !== "sqlite") locking = locking.forUpdate();
	const traces = await locking.execute();

	const rows = traces.map((row): TraceRow => {
		let state = stateFromRow(dialect, row);
		for (const update of updatesByTrace.get(row.id) ?? [])
			state = mergeTrace(state, update);
		return {
			...addToTotals(row, rowsByTrace.get(row.id) ?? [], previous),
			...traceColumns(state),
			updatedAt: now,
		};
	});
	await upsertRows(trx, dialect, "traces", rows, TRACE_UPDATE_COLUMNS);
}
