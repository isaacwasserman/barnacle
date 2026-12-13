import { type ExpressionBuilder, type SqlBool, sql } from "kysely";
import { z } from "zod";
import { incoming } from "./ingest.js";
import { type Dialect, jsonText, readJsonRecord, writeJson } from "./sql.js";
import type { DBTables, Db, SvcCtx } from "./types.js";

export const aliasSchema = z.object({
	id: z.string(),
	target: z.string(),
	alias: z.string(),
	url: z.string().nullable(),
	metadata: z.record(z.string(), z.unknown()).nullable(),
});

/** A readable name for an id or other text that appears in traces. */
export type Alias = z.infer<typeof aliasSchema>;

export const aliasInputSchema = z.object({
	target: z.string().min(1),
	alias: z.string().min(1),
	url: z.string().nullish(),
	metadata: z.record(z.string(), z.unknown()).nullish(),
});

/** The input of `registerAlias`. */
export type AliasInput = z.input<typeof aliasInputSchema>;

type AliasRow = DBTables["aliases"];

function toAlias(dialect: Dialect, row: AliasRow): Alias {
	return {
		id: row.id,
		target: row.target,
		alias: row.alias,
		url: row.url ?? null,
		metadata: readJsonRecord(dialect, row.metadata),
	};
}

export async function registerAlias(
	{ db, dialect }: SvcCtx,
	input: AliasInput,
): Promise<Alias> {
	const { target, alias, url, metadata } = aliasInputSchema.parse(input);
	const insert = db.insertInto("aliases").values({
		id: crypto.randomUUID(),
		target,
		alias,
		url: url ?? null,
		metadata: writeJson(metadata),
	} as never);
	const updates = Object.fromEntries(
		["alias", "url", "metadata"].map((c) => [c, incoming(dialect, c)]),
	);
	await (dialect === "mysql"
		? insert.onDuplicateKeyUpdate(updates as never)
		: insert.onConflict((oc) =>
				oc.column("target").doUpdateSet(updates as never),
			)
	).execute();
	const row = await db
		.selectFrom("aliases")
		.selectAll()
		.where("target", "=", target)
		.executeTakeFirstOrThrow();
	return toAlias(dialect, row);
}

/** Aliases whose target is one of `values`. */
export async function aliasesOf(
	db: Db,
	dialect: Dialect,
	values: (string | null | undefined)[],
): Promise<Alias[]> {
	const targets = [...new Set(values.filter((v): v is string => !!v))];
	if (!targets.length) return [];
	const rows = await db
		.selectFrom("aliases")
		.selectAll()
		.where("target", "in", targets)
		.execute();
	return rows.map((row) => toAlias(dialect, row));
}

type Haystack = Parameters<typeof jsonText>[1];

function containsTarget(dialect: Dialect, haystack: Haystack) {
	const text = sql`coalesce(${jsonText(dialect, haystack)}, '')`;
	const target = sql.ref("aliases.target");
	return dialect === "pg"
		? sql<SqlBool>`strpos(${text}, ${target}) > 0`
		: sql<SqlBool>`instr(${text}, ${target}) > 0`;
}

const TRACE_TEXT = [
	"id",
	"name",
	"userId",
	"sessionId",
	"release",
	"version",
	"tags",
	"metadata",
	"input",
	"output",
] as const;

const OBSERVATION_TEXT = [
	"name",
	"statusMessage",
	"model",
	"metadata",
	"input",
	"output",
] as const;

export const MAX_ALIASES_PER_DETAIL = 100;

/**
 * Aliases whose target appears in the text of these traces or their
 * observations: at most {@link MAX_ALIASES_PER_DETAIL}, longest target first.
 */
export async function aliasesInTraces(
	db: Db,
	dialect: Dialect,
	traceIds: string[],
): Promise<Alias[]> {
	if (!traceIds.length) return [];
	const rows = await db
		.selectFrom("aliases")
		.selectAll()
		.where((eb: ExpressionBuilder<DBTables, "aliases">) =>
			eb.or([
				eb.exists(
					eb
						.selectFrom("traces")
						.select(sql`1`.as("hit"))
						.where("traces.id", "in", traceIds)
						.where(
							sql<SqlBool>`(${sql.join(
								TRACE_TEXT.map((c) =>
									containsTarget(dialect, sql.ref(`traces.${c}`)),
								),
								sql` or `,
							)})`,
						),
				),
				eb.exists(
					eb
						.selectFrom("observations")
						.select(sql`1`.as("hit"))
						.where("observations.traceId", "in", traceIds)
						.where(
							sql<SqlBool>`(${sql.join(
								OBSERVATION_TEXT.map((c) =>
									containsTarget(dialect, sql.ref(`observations.${c}`)),
								),
								sql` or `,
							)})`,
						),
				),
			]),
		)
		.orderBy(sql`length(${sql.ref("aliases.target")})`, "desc")
		.orderBy("aliases.target")
		.limit(MAX_ALIASES_PER_DETAIL)
		.execute();
	return rows.map((row) => toAlias(dialect, row));
}
