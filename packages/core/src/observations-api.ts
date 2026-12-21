import { type SqlBool, sql } from "kysely";
import {
	type Condition,
	bad,
	compileConditions,
	parseConditions,
} from "./conditions.js";
import { limitsOf, readWithinBudget } from "./limits.js";
import {
	type Dialect,
	parseCost,
	readJson,
	readJsonRecord,
	readStringArray,
} from "./sql.js";
import type { BarnacleConfig, Db, ModelPrice } from "./types.js";
import { findPrice, priceOf } from "./usage.js";
import { OBSERVATION_COLUMNS } from "./views.js";

/** The project id that the read API reports. A Barnacle instance is one project. */
export const PROJECT_ID = "barnacle";

export const FIELD_GROUPS = [
	"core",
	"basic",
	"time",
	"io",
	"metadata",
	"model",
	"usage",
	"prompt",
	"metrics",
	"trace_context",
] as const;
type FieldGroup = (typeof FIELD_GROUPS)[number];

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 1000;
const METADATA_PREVIEW = 200;

export type ObservationsQuery = {
	fields?: string;
	expandMetadata?: string;
	limit?: string;
	cursor?: string;
	parseIoAsJson?: string;
	name?: string;
	userId?: string;
	sessionId?: string;
	type?: string;
	traceId?: string;
	level?: string;
	parentObservationId?: string;
	isRootObservation?: string;
	environment?: string | string[];
	fromStartTime?: string;
	toStartTime?: string;
	version?: string;
	filter?: string;
};

type Cursor = { t: string; id: string };

export function encodeCursor(cursor: Cursor): string {
	return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(raw: string): Cursor {
	try {
		const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
		if (typeof value?.t === "string" && typeof value?.id === "string")
			return value;
	} catch {}
	return bad("Invalid cursor");
}

export function list(value: string | undefined): string[] {
	return (value ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
}

export function parseLimit(raw: string | undefined, max = MAX_LIMIT): number {
	if (raw === undefined) return DEFAULT_LIMIT;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1 || n > max)
		bad(`limit must be an integer from 1 to ${max}`);
	return n;
}

/** The comma-separated `fields` groups, or `defaults` when there are none. Throws 400 on an unknown group. */
export function fieldGroups<G extends string>(
	raw: string | undefined,
	allowed: readonly G[],
	defaults: G[] = [],
): Set<G> {
	const groups = list(raw).length ? list(raw) : defaults;
	for (const g of groups)
		if (!(allowed as readonly string[]).includes(g))
			bad(`Unknown field group: ${g}`);
	return new Set(groups as G[]);
}

/** The query parameters as filter conditions, in the same terms as `filter`. */
function paramConditions(query: ObservationsQuery): Condition[] {
	const out: Condition[] = [];
	const eq = (column: string, value: string | undefined) => {
		if (value !== undefined)
			out.push({ type: "string", column, operator: "=", value });
	};
	eq("name", query.name);
	eq("userId", query.userId);
	eq("sessionId", query.sessionId);
	eq("type", query.type);
	eq("traceId", query.traceId);
	eq("level", query.level);
	eq("version", query.version);
	if (query.parentObservationId === "")
		out.push({
			type: "null",
			column: "parentObservationId",
			operator: "is null",
		});
	else eq("parentObservationId", query.parentObservationId);
	if (query.isRootObservation !== undefined) {
		if (!["true", "false"].includes(query.isRootObservation))
			bad("isRootObservation must be true or false");
		out.push({
			type: "boolean",
			column: "isRootObservation",
			operator: "=",
			value: query.isRootObservation === "true",
		});
	}
	const environments = [query.environment ?? []].flat().filter(Boolean);
	if (environments.length)
		out.push({
			type: "stringOptions",
			column: "environment",
			operator: "any of",
			value: environments,
		});
	if (query.fromStartTime)
		out.push({
			type: "datetime",
			column: "startTime",
			operator: ">=",
			value: query.fromStartTime,
		});
	if (query.toStartTime)
		out.push({
			type: "datetime",
			column: "startTime",
			operator: "<",
			value: query.toStartTime,
		});
	return out;
}

/** Input and output as Langfuse sends them: the raw string, or JSON text. */
function ioText(dialect: Dialect, value: unknown): string | null {
	const parsed = readJson(dialect, value);
	if (parsed === null) return null;
	return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
}

function truncatedMetadata(
	dialect: Dialect,
	value: unknown,
	expand: Set<string>,
): Record<string, unknown> | null {
	const record = readJsonRecord(dialect, value);
	if (!record) return null;
	return Object.fromEntries(
		Object.entries(record).map(([key, v]) => {
			if (expand.has(key)) return [key, v];
			const text = typeof v === "string" ? v : JSON.stringify(v);
			return [
				key,
				text.length > METADATA_PREVIEW ? text.slice(0, METADATA_PREVIEW) : v,
			];
		}),
	);
}

function seconds(ms: unknown): number | null {
	return ms === null || ms === undefined ? null : Number(ms) / 1000;
}

function selectRows(db: Db, where: ReturnType<typeof compileConditions>) {
	return db
		.selectFrom("observations")
		.leftJoin("traces", "traces.id", "observations.traceId")
		.selectAll("observations")
		.select([
			"traces.userId as traceUserId",
			"traces.sessionId as traceSessionId",
			"traces.tags as traceTags",
			"traces.release as traceRelease",
			"traces.name as traceName",
		])
		.where(where);
}

type Row = Awaited<
	ReturnType<ReturnType<typeof selectRows>["execute"]>
>[number];

function priceText(
	price: ModelPrice | undefined,
	type: "input" | "output",
): string | null {
	const perToken = price && priceOf(price, type);
	return perToken === undefined ? null : String(perToken);
}

function toV2(
	dialect: Dialect,
	config: BarnacleConfig,
	row: Row,
	groups: Set<FieldGroup>,
	expand: Set<string>,
): Record<string, unknown> {
	const price = row.model
		? findPrice(config.modelPrices, row.model)
		: undefined;
	const out: Record<string, unknown> = {
		modelId: null,
		inputPrice: priceText(price, "input"),
		outputPrice: priceText(price, "output"),
		totalPrice: null,
	};
	if (groups.has("core"))
		Object.assign(out, {
			id: row.id,
			traceId: row.traceId,
			startTime: row.startTime,
			endTime: row.endTime ?? null,
			projectId: PROJECT_ID,
			parentObservationId: row.parentObservationId ?? null,
			type: row.type,
		});
	if (groups.has("basic"))
		Object.assign(out, {
			name: row.name,
			level: row.level,
			statusMessage: row.statusMessage ?? null,
			version: row.version ?? null,
			environment: row.environment,
			bookmarked: false,
			public: false,
			userId: row.traceUserId ?? null,
			sessionId: row.traceSessionId ?? null,
			isRootObservation: !row.parentObservationId,
		});
	if (groups.has("time"))
		Object.assign(out, {
			completionStartTime: row.completionStartTime ?? null,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt,
		});
	if (groups.has("io"))
		Object.assign(out, {
			input: ioText(dialect, row.input),
			output: ioText(dialect, row.output),
		});
	if (groups.has("metadata"))
		out.metadata = truncatedMetadata(dialect, row.metadata, expand);
	if (groups.has("model"))
		Object.assign(out, {
			model: row.model ?? null,
			internalModelId: null,
			modelParameters: readJsonRecord(dialect, row.modelParameters),
		});
	if (groups.has("usage"))
		Object.assign(out, {
			usageDetails: readJsonRecord(dialect, row.usageDetails) ?? {},
			costDetails: readJsonRecord(dialect, row.costDetails) ?? {},
			totalCost: parseCost(row.totalCost),
			usagePricingTierName: null,
		});
	if (groups.has("prompt"))
		Object.assign(out, {
			promptId: null,
			promptName: row.promptName ?? null,
			promptVersion: row.promptVersion ?? null,
		});
	if (groups.has("metrics"))
		Object.assign(out, {
			latency: seconds(row.latencyMs),
			timeToFirstToken: seconds(row.timeToFirstTokenMs),
		});
	if (groups.has("trace_context"))
		Object.assign(out, {
			tags: readStringArray(dialect, row.traceTags),
			release: row.traceRelease ?? null,
			traceName: row.traceName ?? null,
		});
	return out;
}

/** `GET /api/public/v2/observations`, newest first, with keyset cursor paging. */
export async function listObservationsV2(
	db: Db,
	dialect: Dialect,
	config: BarnacleConfig,
	query: ObservationsQuery,
) {
	if (query.parseIoAsJson === "true")
		bad(
			"parseIoAsJson is no longer supported. Parse input and output on the client.",
		);
	const groups = fieldGroups(query.fields, FIELD_GROUPS, ["core", "basic"]);
	const expand = new Set(list(query.expandMetadata));
	const limit = parseLimit(query.limit);
	// As in Langfuse, a `filter` condition replaces the query parameter on the
	// same column; a `startTime` condition replaces both start time parameters.
	const filters = parseConditions(query.filter);
	const filtered = new Set(filters.map((c) => c.column));
	const conditions = [
		...paramConditions(query).filter((c) => !filtered.has(c.column)),
		...filters,
	];
	const where = compileConditions(dialect, OBSERVATION_COLUMNS, conditions);
	const start = sql.ref("observations.startTime");
	const id = sql.ref("observations.id");
	const before = (t: string, at: string) =>
		sql<SqlBool>`(${where} and (${start} < ${t} or (${start} = ${t} and ${id} < ${at})))`;
	const from = query.cursor ? decodeCursor(query.cursor) : undefined;
	const read = await readWithinBudget({
		limits: limitsOf(config),
		max: limit,
		next: (after: Row | undefined, size) => {
			const cursor = after ? { t: after.startTime, id: after.id } : from;
			return selectRows(db, cursor ? before(cursor.t, cursor.id) : where)
				.orderBy("observations.startTime", "desc")
				.orderBy("observations.id", "desc")
				.limit(size)
				.execute();
		},
		map: (row) => toV2(dialect, config, row, groups, expand),
	});
	return {
		data: read.items,
		meta:
			read.more && read.last
				? { cursor: encodeCursor({ t: read.last.startTime, id: read.last.id }) }
				: {},
	};
}
