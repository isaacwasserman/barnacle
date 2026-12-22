import { type Expression, type RawBuilder, type SqlBool, sql } from "kysely";

export type Dialect = "pg" | "mysql" | "sqlite";

/** Casts a JSON column to text, so `LIKE` works on it in every dialect. */
export function jsonText(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
): RawBuilder<string> {
	switch (dialect) {
		case "pg":
			return sql<string>`cast(${expr} as text)`;
		case "mysql":
			return sql<string>`cast(${expr} as char)`;
		case "sqlite":
			return sql<string>`${expr}`;
	}
}

export function parseCost(value: unknown): number | null {
	if (value === null || value === undefined || value === "") return null;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
}

/** Encodes a value for a `json` column, or null. */
export function writeJson(value: unknown): string | null {
	return value === null || value === undefined ? null : JSON.stringify(value);
}

/**
 * Decodes a `json` column. SQLite returns the stored text; Postgres and MySQL
 * return the parsed value.
 */
export function readJson(dialect: Dialect, value: unknown): unknown {
	if (value === null || value === undefined) return null;
	if (typeof value !== "string" || dialect !== "sqlite") return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

export function readJsonRecord(
	dialect: Dialect,
	value: unknown,
): Record<string, unknown> | null {
	const parsed = readJson(dialect, value);
	return parsed && typeof parsed === "object" && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: null;
}

export function readStringArray(dialect: Dialect, value: unknown): string[] {
	const parsed = readJson(dialect, value);
	return Array.isArray(parsed)
		? parsed.filter((t): t is string => typeof t === "string")
		: [];
}

/** A JSON object's value at `key`, as text. */
export function jsonValue(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
	key: string,
): RawBuilder<string> {
	switch (dialect) {
		case "pg":
			return sql<string>`(${expr} ->> ${key})`;
		case "mysql":
			return sql<string>`json_unquote(json_extract(${expr}, ${`$."${key}"`}))`;
		case "sqlite":
			return sql<string>`cast(json_extract(${expr}, ${`$."${key}"`}) as text)`;
	}
}

/** A JSON object's number at `key`, or null. */
export function jsonNumber(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
	key: string,
): RawBuilder<number> {
	const type =
		dialect === "pg"
			? "double precision"
			: dialect === "mysql"
				? "double"
				: "real";
	return sql<number>`cast(${jsonValue(dialect, expr, key)} as ${sql.raw(type)})`;
}

/** The Monday (UTC) of the week of an ISO timestamp, as `YYYY-MM-DD`. */
export function weekStart(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
): RawBuilder<string> {
	const day = sql`substr(${expr}, 1, 10)`;
	switch (dialect) {
		case "pg":
			return sql<string>`to_char(date_trunc('week', cast(${day} as date)), 'YYYY-MM-DD')`;
		case "mysql":
			return sql<string>`date_format(date_sub(date(${day}), interval weekday(date(${day})) day), '%Y-%m-%d')`;
		case "sqlite":
			return sql<string>`date(${day}, '-6 days', 'weekday 1')`;
	}
}

/** Escapes `%`, `_` and `\` for a `LIKE … ESCAPE '\'` pattern. */
export function likeEscape(value: string): string {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * True when a JSON array of strings holds `value`, and null when the array is
 * null. On Postgres it is `@>`, so a GIN index on the column applies.
 */
export function jsonArrayHas(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
	value: string,
): RawBuilder<SqlBool> {
	if (dialect === "pg")
		return sql<SqlBool>`${expr} @> cast(${JSON.stringify([value])} as jsonb)`;
	return sql<SqlBool>`${jsonText(dialect, expr)} like ${`%${likeEscape(JSON.stringify(value))}%`} escape '\\'`;
}

/** The UTF-8 size of a JSON column's text, or 0 when it is null. */
export function jsonBytes(
	dialect: Dialect,
	expr: Expression<unknown> | RawBuilder<unknown>,
): RawBuilder<number> {
	if (dialect === "sqlite")
		return sql<number>`coalesce(length(cast(${expr} as blob)), 0)`;
	return sql<number>`coalesce(octet_length(${jsonText(dialect, expr)}), 0)`;
}

/** Keyset paging: the rows after `[at, id]` in `column`, then id, order. */
export function afterRow(column: string, row: [unknown, string] | undefined) {
	if (!row) return sql<SqlBool>`1 = 1`;
	const [at, id] = row;
	const c = sql.ref(column);
	return sql<SqlBool>`(${c} > ${at} or (${c} = ${at} and ${sql.ref("id")} > ${id}))`;
}
