export type SearchFieldKind =
	| "id"
	| "exact"
	| "text"
	| "json"
	| "tag"
	| "level"
	| "date"
	| "int"
	| "cost"
	| "model";

/** Search fields. Only these can appear in a query, so a query cannot reach other columns. */
export const TRACE_SEARCH_FIELDS: Record<
	string,
	{ column: string; kind: SearchFieldKind; help: string }
> = {
	id: { column: "id", kind: "id", help: "Trace id" },
	name: { column: "name", kind: "text", help: "Trace name contains" },
	user: { column: "userId", kind: "exact", help: "User id" },
	session: { column: "sessionId", kind: "exact", help: "Session id" },
	env: { column: "environment", kind: "exact", help: "Environment" },
	release: { column: "release", kind: "exact", help: "Release" },
	version: { column: "version", kind: "exact", help: "Version" },
	tag: { column: "tags", kind: "tag", help: "Has tag" },
	level: { column: "level", kind: "level", help: "DEFAULT, WARNING, or ERROR" },
	input: { column: "input", kind: "json", help: "Input contains" },
	output: { column: "output", kind: "json", help: "Output contains" },
	metadata: { column: "metadata", kind: "json", help: "Metadata contains" },
	model: {
		column: "model",
		kind: "model",
		help: "Uses a model whose name contains",
	},
	timestamp: {
		column: "timestamp",
		kind: "date",
		help: "Start time, e.g. timestamp:>2026-01-01",
	},
	latency: {
		column: "latencyMs",
		kind: "int",
		help: "Latency in ms, e.g. latency:>2000",
	},
	tokens: { column: "totalTokens", kind: "int", help: "Total tokens" },
	observations: {
		column: "observationCount",
		kind: "int",
		help: "Observation count",
	},
	cost: {
		column: "totalCost",
		kind: "cost",
		help: "Total cost in USD, e.g. cost:>0.01",
	},
};
