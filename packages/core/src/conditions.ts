import { APIError } from "better-call";
import { type RawBuilder, type SqlBool, sql } from "kysely";
import { z } from "zod";
import { type Dialect, jsonText, jsonValue, likeEscape } from "./sql.js";

/**
 * - `string`, `number`, `datetime`: a scalar column.
 * - `boolean`: an expression that is 1 or 0.
 * - `array`: a JSON array of strings (tags).
 * - `json`: a JSON value searched as text (input, output).
 * - `object`: a JSON object filtered by `key` (metadata).
 */
export type ColumnKind =
	| "string"
	| "number"
	| "datetime"
	| "boolean"
	| "array"
	| "json"
	| "object";

export type Column = { expr: RawBuilder<unknown>; kind: ColumnKind };

/** One condition of Langfuse's structured `filter` (observations v2, metrics v2). */
export const conditionSchema = z.object({
	type: z.string(),
	column: z.string(),
	operator: z.string(),
	value: z.unknown().optional(),
	key: z.string().optional(),
});

export type Condition = z.infer<typeof conditionSchema>;

export function bad(message: string): never {
	throw new APIError("BAD_REQUEST", { message });
}

/** Parses the JSON `filter` query parameter. */
export function parseConditions(raw: string | undefined): Condition[] {
	if (!raw) return [];
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		bad("filter must be a JSON array");
	}
	const parsed = z.array(conditionSchema).safeParse(value);
	if (!parsed.success)
		bad(`Invalid filter: ${parsed.error.issues[0]?.message}`);
	return parsed.data;
}

const COMPARE = new Set(["=", ">", "<", ">=", "<="]);

function asString(condition: Condition): string {
	if (typeof condition.value !== "string")
		bad(`Filter on "${condition.column}" needs a string value`);
	return condition.value;
}

function asStrings(condition: Condition): string[] {
	const { value } = condition;
	if (!Array.isArray(value) || !value.every((v) => typeof v === "string"))
		bad(`Filter on "${condition.column}" needs an array of strings`);
	return value;
}

function asNumber(condition: Condition): number {
	const n = condition.value;
	if (typeof n !== "number" || !Number.isFinite(n))
		bad(`Filter on "${condition.column}" needs a JSON number`);
	return n;
}

function asDate(condition: Condition): string {
	const date = new Date(asString(condition));
	if (Number.isNaN(date.getTime()))
		bad(`Filter on "${condition.column}" needs an ISO 8601 date`);
	return date.toISOString();
}

function like(
	expr: RawBuilder<unknown>,
	pattern: string,
	negate = false,
): RawBuilder<SqlBool> {
	const lowered = sql`lower(${expr})`;
	const p = pattern.toLowerCase();
	return negate
		? sql<SqlBool>`(${expr} is null or ${lowered} not like ${p} escape '\\')`
		: sql<SqlBool>`${lowered} like ${p} escape '\\'`;
}

function textCondition(
	expr: RawBuilder<unknown>,
	condition: Condition,
): RawBuilder<SqlBool> {
	switch (condition.operator) {
		case "=":
			return sql<SqlBool>`${expr} = ${asString(condition)}`;
		case "contains":
		case "matches":
			return like(expr, `%${likeEscape(asString(condition))}%`);
		case "does not contain":
			return like(expr, `%${likeEscape(asString(condition))}%`, true);
		case "starts with":
			return like(expr, `${likeEscape(asString(condition))}%`);
		case "ends with":
			return like(expr, `%${likeEscape(asString(condition))}`);
		case "is not empty":
			return sql<SqlBool>`(${expr} is not null and ${expr} <> '')`;
		case "any of":
			return asStrings(condition).length
				? sql<SqlBool>`${expr} in (${sql.join(asStrings(condition))})`
				: sql<SqlBool>`1 = 0`;
		case "none of":
			return asStrings(condition).length
				? sql<SqlBool>`(${expr} is null or ${expr} not in (${sql.join(asStrings(condition))}))`
				: sql<SqlBool>`1 = 1`;
		default:
			return bad(
				`Operator "${condition.operator}" is not supported on "${condition.column}"`,
			);
	}
}

/** A metadata value as a number, or null when it is not numeric. */
function numericMetadata(dialect: Dialect, value: RawBuilder<string>) {
	switch (dialect) {
		case "pg":
			return sql`case when ${value} ~ '^-?[0-9]+(\\.[0-9]+)?([eE][-+]?[0-9]+)?$' then cast(${value} as double precision) end`;
		case "mysql":
			return sql`case when ${value} regexp '^-?[0-9]+(\\.[0-9]+)?$' then cast(${value} as double) end`;
		case "sqlite":
			return sql`case when ${value} glob '[0-9]*' or ${value} glob '-[0-9]*' then cast(${value} as real) end`;
	}
}

function compileOne(
	dialect: Dialect,
	columns: Record<string, Column>,
	condition: Condition,
): RawBuilder<SqlBool> {
	const column = columns[condition.column];
	if (!column) bad(`Unknown filter column: ${condition.column}`);
	const { expr, kind } = column;
	const { operator } = condition;

	if (
		condition.type === "null" ||
		operator === "is null" ||
		operator === "is not null"
	) {
		if (operator === "is null") return sql<SqlBool>`${expr} is null`;
		if (operator === "is not null") return sql<SqlBool>`${expr} is not null`;
	}

	switch (kind) {
		case "string":
			return textCondition(expr, condition);
		case "json": {
			const text = jsonText(dialect, expr);
			if (operator === "=") {
				const value = asString(condition);
				return sql<SqlBool>`(${text} = ${value} or ${text} = ${JSON.stringify(value)})`;
			}
			return textCondition(text, condition);
		}
		case "number":
			if (!COMPARE.has(operator))
				bad(`Operator "${operator}" is not supported on "${condition.column}"`);
			return sql<SqlBool>`${expr} ${sql.raw(operator)} ${asNumber(condition)}`;
		case "datetime":
			if (!COMPARE.has(operator) || operator === "=")
				bad(`Operator "${operator}" is not supported on "${condition.column}"`);
			return sql<SqlBool>`${expr} ${sql.raw(operator)} ${asDate(condition)}`;
		case "boolean": {
			if (typeof condition.value !== "boolean")
				bad(`Filter on "${condition.column}" needs a boolean value`);
			const target = condition.value ? 1 : 0;
			if (operator === "=") return sql<SqlBool>`${expr} = ${target}`;
			if (operator === "<>") return sql<SqlBool>`${expr} <> ${target}`;
			return bad(
				`Operator "${operator}" is not supported on "${condition.column}"`,
			);
		}
		case "array": {
			const text = jsonText(dialect, expr);
			const has = (tag: string) =>
				sql<SqlBool>`coalesce(${text}, '') like ${`%${likeEscape(JSON.stringify(tag))}%`} escape '\\'`;
			const tags = asStrings(condition);
			if (operator === "any of")
				return tags.length
					? sql<SqlBool>`(${sql.join(tags.map(has), sql` or `)})`
					: sql<SqlBool>`1 = 0`;
			if (operator === "all of")
				return tags.length
					? sql<SqlBool>`(${sql.join(tags.map(has), sql` and `)})`
					: sql<SqlBool>`1 = 1`;
			if (operator === "none of")
				return tags.length
					? sql<SqlBool>`not (${sql.join(tags.map(has), sql` or `)})`
					: sql<SqlBool>`1 = 1`;
			return bad(
				`Operator "${operator}" is not supported on "${condition.column}"`,
			);
		}
		case "object": {
			const key = condition.key;
			if (!key) bad(`Filter on "${condition.column}" needs a "key"`);
			if (key.includes('"')) bad("Metadata keys cannot contain double quotes");
			const value = jsonValue(dialect, expr, key);
			if (operator === "is set") return sql<SqlBool>`${value} is not null`;
			if (operator === "is not set") return sql<SqlBool>`${value} is null`;
			if (condition.type === "numberObject") {
				if (!COMPARE.has(operator))
					bad(
						`Operator "${operator}" is not supported on "${condition.column}"`,
					);
				return sql<SqlBool>`${numericMetadata(dialect, value)} ${sql.raw(operator)} ${asNumber(condition)}`;
			}
			if (operator === "=")
				return sql<SqlBool>`${value} = ${asString(condition)}`;
			return textCondition(value, condition);
		}
	}
}

/** Compiles conditions to one SQL condition; an empty list is always true. */
export function compileConditions(
	dialect: Dialect,
	columns: Record<string, Column>,
	conditions: Condition[],
): RawBuilder<SqlBool> {
	if (!conditions.length) return sql<SqlBool>`1 = 1`;
	return sql<SqlBool>`(${sql.join(
		conditions.map((c) => compileOne(dialect, columns, c)),
		sql` and `,
	)})`;
}
