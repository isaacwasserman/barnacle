import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import type { OAuthServerApi } from "futonic/oauth";
import { z } from "zod";
import type { BarnacleConfig } from "./types.js";
import { OBSERVATION_COLUMNS, TRACE_COLUMNS, VIEWS } from "./views.js";

const TARGETS = {
	observations: "/api/public/v2/observations",
	metrics: "/api/public/v2/metrics",
	traces: "/api/public/v2/traces",
	trace: "/api/public/v2/traces/:id",
	sessions: "/api/public/v2/sessions",
	session: "/api/public/v2/sessions/:id",
	users: "/api/public/v2/users",
} as const;

type Target = keyof typeof TARGETS;

const names = (record: Record<string, unknown>) =>
	Object.keys(record).join(", ");

const viewDocs = Object.entries(VIEWS)
	.map(
		([name, view]) =>
			`- view "${name}": dimensions ${names(view.dimensions)}; measures ${names(view.measures)}; filter columns ${names(view.columns)}`,
	)
	.join("\n");

const DESCRIPTION = `Read-only query of LLM observability data (traces, observations, sessions, users, metrics). Each target is one read API endpoint; "params" holds its query parameters.

Targets:
- observations: Langfuse GET /api/public/v2/observations. Params: fields (e.g. "core,basic,usage,io,metadata,model"), limit (max 1000), cursor, name, userId, sessionId, type, traceId, level, parentObservationId, isRootObservation, environment, fromStartTime, toStartTime, version, filter. Follow meta.cursor for the next page.
- traces: params fromTimestamp, toTimestamp, environment, page, limit, q (e.g. "name:chat level:ERROR"), name, userId, sessionId, release, version, tags, orderBy (e.g. "timestamp.desc").
- trace: one trace with its observations. Set "id".
- sessions: params fromTimestamp, toTimestamp, environment, page, limit, q.
- session: one session with its traces. Set "id".
- users: params fromTimestamp, toTimestamp, environment, page, limit, q.
- metrics: Langfuse GET /api/public/v2/metrics. "params" is the query object: {view, dimensions?: [{field}], metrics: [{measure, aggregation}], filters?, timeDimension?: {granularity}, fromTimestamp, toTimestamp, orderBy?: [{field, direction}], config?: {bins, row_limit}}. Aggregations: sum, avg, count, max, min, p50, p75, p90, p95, p99, histogram. Granularity: auto, minute, hour, day, week, month.
${viewDocs}

"filter" (observations) and "filters" (metrics) are arrays of conditions, combined with AND: {type, column, operator, value, key?}. Use the Langfuse type names (string, stringOptions, arrayOptions, number, datetime, boolean, stringObject, numberObject). Operators:
- text columns: =, contains, does not contain, starts with, ends with, is not empty, any of, none of ("any of" and "none of" take a string array)
- tags: any of, all of, none of
- number, datetime: =, >, <, >=, <= (datetime has no =)
- boolean: =, <> (value is true or false)
- metadata: set the metadata key in "key"; is set, is not set, the text operators, or number comparisons with type "numberObject"
Observation filter columns: ${names(OBSERVATION_COLUMNS)}. Trace filter columns: ${names(TRACE_COLUMNS)}.
A filter condition replaces the query parameter on the same column. Times are ISO 8601.`;

const inputSchema = z.object({
	target: z.enum(Object.keys(TARGETS) as [Target, ...Target[]]),
	id: z.string().optional().describe('The id, for target "trace" or "session"'),
	params: z
		.record(z.string(), z.unknown())
		.optional()
		.describe('Query parameters, or the metrics query for target "metrics"'),
});

type QueryInput = z.infer<typeof inputSchema>;

function searchParams(input: QueryInput): URLSearchParams {
	const search = new URLSearchParams();
	if (input.target === "metrics") {
		search.set("query", JSON.stringify(input.params ?? {}));
		return search;
	}
	for (const [key, value] of Object.entries(input.params ?? {})) {
		if (value == null) continue;
		if (key === "filter") search.set(key, JSON.stringify(value));
		else if (Array.isArray(value))
			for (const item of value) search.append(key, String(item));
		else if (typeof value === "object") search.set(key, JSON.stringify(value));
		else search.set(key, String(value));
	}
	return search;
}

function pathOf(input: QueryInput): string {
	const path: string = TARGETS[input.target];
	if (!path.includes(":id")) return path;
	if (!input.id) throw new Error(`Target "${input.target}" needs an id`);
	return path.replace(":id", encodeURIComponent(input.id));
}

type Fetch = (request: Request) => Promise<Response>;

export const MCP_RESOURCE = "/mcp";
export const MCP_SCOPES = ["read"];

/** A thrown better-call `APIError` as a response, with its headers (such as `WWW-Authenticate`). */
function errorResponse(error: unknown): Response {
	const { statusCode, body, headers } = error as {
		statusCode?: number;
		body?: unknown;
		headers?: HeadersInit;
	};
	if (typeof statusCode !== "number") throw error;
	return Response.json(body ?? null, { status: statusCode, headers });
}

/**
 * Serves MCP at `<basePath>/mcp` with one read-only `query` tool. Access needs
 * an access token from Barnacle's own OAuth server (`oauth.authorize`). The
 * returned function answers null for other paths. The tool calls the read API
 * in-process, so it shares its validation and output.
 */
export function createMcpEndpoint(
	config: BarnacleConfig,
	oauth: OAuthServerApi<typeof MCP_RESOURCE>,
	basePath: string,
	readApi: Fetch,
): (request: Request) => Promise<Response> | null {
	if (!config.mcp) return () => null;
	const mcpPath = `${basePath}${MCP_RESOURCE}`;
	const authorization = `Basic ${Buffer.from(
		`${config.apiKey.publicKey}:${config.apiKey.secretKey}`,
	).toString("base64")}`;

	const handler = createMcpHandler(() => {
		const server = new McpServer({ name: "barnacle", version: "0.1.0" });
		server.registerTool(
			"query",
			{
				description: DESCRIPTION,
				inputSchema,
				annotations: { readOnlyHint: true, openWorldHint: false },
			},
			async (input) => {
				let response: Response;
				try {
					const url = new URL(
						`${basePath}${pathOf(input)}`,
						"http://barnacle.internal",
					);
					url.search = searchParams(input).toString();
					response = await readApi(
						new Request(url, { headers: { authorization } }),
					);
				} catch (error) {
					return {
						isError: true,
						content: [{ type: "text", text: String(error) }],
					};
				}
				return {
					isError: response.status >= 400,
					content: [{ type: "text", text: await response.text() }],
				};
			},
		);
		return server;
	});

	const serve = async (request: Request) => {
		try {
			await oauth.authorize(request, MCP_RESOURCE, MCP_SCOPES);
		} catch (error) {
			return errorResponse(error);
		}
		return handler.fetch(request);
	};

	return (request) =>
		new URL(request.url).pathname === mcpPath ? serve(request) : null;
}
