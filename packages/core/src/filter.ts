import { APIError } from "better-call";
import {
	type Expression,
	type ExpressionBuilder,
	type SqlBool,
	sql,
} from "kysely";
import { type LiqeQuery, type TagToken, parse } from "liqe";
import { type SearchFieldKind, TRACE_SEARCH_FIELDS } from "./search-fields.js";
import { type Dialect, jsonText } from "./sql.js";
import { type DBTables, type Db, LEVELS } from "./types.js";

type TraceEb = ExpressionBuilder<DBTables, "traces">;

export { TRACE_SEARCH_FIELDS };
const COMPARE: Record<string, ">" | ">=" | "<" | "<="> = {
	":>": ">",
	":>=": ">=",
	":<": "<",
	":<=": "<=",
};

function bad(message: string): never {
	throw new APIError("BAD_REQUEST", { message });
}

function containsCi(
	eb: TraceEb,
	expr: Expression<unknown>,
	term: string,
): Expression<SqlBool> {
	return eb(sql`lower(${expr})`, "like", `%${term.toLowerCase()}%`);
}

function normalizeValue(
	kind: SearchFieldKind,
	field: string,
	raw: string,
): string | number {
	if (kind === "int" || kind === "cost") {
		const n = Number(raw.replace(/s$/, ""));
		if (!Number.isFinite(n)) bad(`"${field}" needs a number`);
		return kind === "int" && raw.endsWith("s") ? n * 1000 : n;
	}
	if (kind === "date") {
		const date = new Date(raw);
		if (Number.isNaN(date.getTime())) bad(`"${field}" needs a date`);
		return date.toISOString();
	}
	return raw;
}

function columnExpr(eb: TraceEb, column: string): Expression<unknown> {
	// biome-ignore lint/suspicious/noExplicitAny: column comes from the allowlist
	return eb.ref(column as any);
}

function freeText(eb: TraceEb, term: string): Expression<SqlBool> {
	return eb.or([
		eb("id", "=", term.toLowerCase()),
		containsCi(eb, eb.ref("name"), term),
		containsCi(eb, eb.ref("userId"), term),
		containsCi(eb, eb.ref("sessionId"), term),
	]);
}

function tagExpression(
	dialect: Dialect,
	eb: TraceEb,
	node: TagToken,
): Expression<SqlBool> {
	const expr = node.expression;
	if (node.field.type !== "Field") {
		const value = "value" in expr ? expr.value : "";
		return freeText(eb, String(value ?? ""));
	}
	const spec = TRACE_SEARCH_FIELDS[node.field.name];
	if (!spec) bad(`Unknown search field: ${node.field.name}`);
	const { column, kind } = spec;
	const operator = node.operator?.operator ?? ":";

	if (expr.type === "RangeExpression") {
		if (!["int", "cost", "date"].includes(kind))
			bad(`"${node.field.name}" does not support ranges`);
		const { min, max, minInclusive, maxInclusive } = expr.range;
		const target = columnExpr(eb, column);
		return eb.and([
			eb(
				target,
				minInclusive ? ">=" : ">",
				normalizeValue(kind, node.field.name, String(min)),
			),
			eb(
				target,
				maxInclusive ? "<=" : "<",
				normalizeValue(kind, node.field.name, String(max)),
			),
		]);
	}

	const term = "value" in expr && expr.value !== null ? String(expr.value) : "";
	if (operator !== ":") {
		const op = COMPARE[operator];
		if (!op || !["int", "cost", "date"].includes(kind)) {
			bad(`Operator "${operator}" is not supported on "${node.field.name}"`);
		}
		return eb(
			columnExpr(eb, column),
			op,
			normalizeValue(kind, node.field.name, term),
		);
	}

	switch (kind) {
		case "id":
			return eb("id", "=", term.toLowerCase());
		case "exact":
			// biome-ignore lint/suspicious/noExplicitAny: column comes from the allowlist
			return eb(column as any, "=", term);
		case "text":
			// biome-ignore lint/suspicious/noExplicitAny: column comes from the allowlist
			return containsCi(eb, eb.ref(column as any), term);
		case "json":
			// biome-ignore lint/suspicious/noExplicitAny: column comes from the allowlist
			return containsCi(eb, jsonText(dialect, eb.ref(column as any)), term);
		case "tag":
			return eb(
				jsonText(dialect, eb.ref("tags")),
				"like",
				`%${JSON.stringify(term)}%`,
			);
		case "level": {
			const level = term.toUpperCase();
			if (!(LEVELS as readonly string[]).includes(level))
				bad(`Unknown level: ${term}`);
			return eb("level", "=", level);
		}
		case "model":
			return eb(
				"id",
				"in",
				eb
					.selectFrom("observations")
					.select("observations.traceId")
					.where((oeb) =>
						oeb(
							sql`lower(${oeb.ref("model")})`,
							"like",
							`%${term.toLowerCase()}%`,
						),
					),
			);
		case "date":
		case "int":
		case "cost":
			return eb(
				columnExpr(eb, column),
				"=",
				normalizeValue(kind, node.field.name, term),
			);
	}
}

function walk(
	dialect: Dialect,
	eb: TraceEb,
	node: LiqeQuery,
): Expression<SqlBool> {
	switch (node.type) {
		case "LogicalExpression": {
			const parts = [
				walk(dialect, eb, node.left),
				walk(dialect, eb, node.right),
			];
			return node.operator.operator === "OR" ? eb.or(parts) : eb.and(parts);
		}
		case "UnaryOperator":
			return eb.not(walk(dialect, eb, node.operand));
		case "ParenthesizedExpression":
			return walk(dialect, eb, node.expression);
		case "Tag":
			return tagExpression(dialect, eb, node);
		case "EmptyExpression":
			return sql<SqlBool>`1 = 1`;
		default:
			bad("Unsupported search expression");
	}
}

/**
 * Builds a `WHERE` expression for the traces table from a Lucene-style query.
 * Text that is not valid Lucene is a plain free-text search. Unknown fields
 * throw 400. A blank query returns null.
 */
export function traceSearch(
	dialect: Dialect,
	query: string | undefined,
): ((eb: TraceEb) => Expression<SqlBool>) | null {
	const trimmed = query?.trim();
	if (!trimmed) return null;
	let ast: LiqeQuery;
	try {
		ast = parse(trimmed);
	} catch {
		return (eb) => freeText(eb, trimmed);
	}
	return (eb) => walk(dialect, eb, ast);
}
