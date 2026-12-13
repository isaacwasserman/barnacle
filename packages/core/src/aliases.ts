import { type SqlBool, sql } from "kysely";
import { z } from "zod";
import { incoming } from "./ingest.js";
import { type Dialect, readJsonRecord, writeJson } from "./sql.js";
import type { DBTables, Db, SvcCtx } from "./types.js";

/** The longest target: the width of the `target` column in MySQL. */
export const MAX_TARGET_LENGTH = 255;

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
	target: z.string().min(1).max(MAX_TARGET_LENGTH),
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

export const MAX_ALIASES_PER_DETAIL = 100;

const IN_CHUNK = 2000;
const SEPARATORS = /[^\p{L}\p{N}_.@-]+/u;
const EDGE_PUNCTUATION = /^[_.@-]+|[_.@-]+$/g;
const MAX_SCANNED_CHARS = 64 * 1024;
const BLOB_MIN_CHARS = 1024;

/**
 * The strings that could be alias targets in `value`: each string and object
 * key, and each token in them. A token is a run of letters, digits, and
 * `_.@-`, so ids, emails, and slugs are tokens. It skips blobs (long strings
 * with no whitespace, such as base64) and reads only the start of long strings.
 */
export function aliasCandidates(value: unknown): Set<string> {
	const found = new Set<string>();
	const addText = (text: string) => {
		if (text.length <= MAX_TARGET_LENGTH) found.add(text);
		const head = text.slice(0, MAX_SCANNED_CHARS);
		if (head.length >= BLOB_MIN_CHARS && !/\s/.test(head)) return;
		for (const token of head.split(SEPARATORS)) {
			if (!token || token.length > MAX_TARGET_LENGTH) continue;
			found.add(token);
			found.add(token.replace(EDGE_PUNCTUATION, ""));
		}
	};
	const walk = (node: unknown) => {
		if (typeof node === "string") addText(node);
		else if (Array.isArray(node)) node.forEach(walk);
		else if (node && typeof node === "object")
			for (const [key, child] of Object.entries(node)) {
				addText(key);
				walk(child);
			}
	};
	walk(value);
	found.delete("");
	return found;
}

/**
 * Aliases whose target is a string or token in `value`: at most
 * {@link MAX_ALIASES_PER_DETAIL}, longest target first.
 */
export async function aliasesIn(
	db: Db,
	dialect: Dialect,
	value: unknown,
): Promise<Alias[]> {
	const candidates = [...aliasCandidates(value)];
	if (!candidates.length) return [];
	const target = sql.ref("aliases.target");
	const query = db.selectFrom("aliases").selectAll();
	let rows: AliasRow[] = [];
	if (dialect === "pg")
		rows = await query
			.where(sql<SqlBool>`${target} = any(${candidates}::text[])`)
			.execute();
	else if (dialect === "sqlite")
		rows = await query
			.where(
				sql<SqlBool>`${target} in (select value from json_each(${JSON.stringify(candidates)}))`,
			)
			.execute();
	// MySQL: one chunk at a time, so a large trace holds one connection, not the pool.
	else
		for (let i = 0; i < candidates.length; i += IN_CHUNK)
			rows.push(
				...(await query
					.where("target", "in", candidates.slice(i, i + IN_CHUNK))
					.execute()),
			);
	return rows
		.sort(
			(a, b) =>
				b.target.length - a.target.length || a.target.localeCompare(b.target),
		)
		.slice(0, MAX_ALIASES_PER_DETAIL)
		.map((row) => toAlias(dialect, row));
}
