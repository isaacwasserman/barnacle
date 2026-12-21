import { z } from "zod";
import { headersOf, requireReader } from "../auth.js";
import { LIVE_GROUP_BY } from "../live-keys.js";
import {
	type LiveQuery,
	liveHubOf,
	liveSnapshotSchema,
	parseCursor,
	parseLiveQuery,
} from "../live.js";
import type { DefineBarnacleEndpoint, EndpointCtx } from "../types.js";

type Ctx = {
	context: { serviceCtx: EndpointCtx };
	query?: LiveQuery;
	request?: Request;
};

const multi = z.union([z.string(), z.array(z.string())]).optional();

const liveQuery = z
	.object({
		environment: multi,
		q: z
			.string()
			.optional()
			.describe("Lucene-style trace search, as in the trace list"),
		groupBy: z.enum(LIVE_GROUP_BY).optional().describe("Default `session`"),
		keys: multi.describe(
			"The rows on screen or pinned. Traces of other rows come only as summaries in `rows`. `~none` is the row of traces without a value.",
		),
		expand: multi.describe(
			"Rows whose traces carry observations, or `*` for all",
		),
		add: multi.describe(
			"Rows new on screen: their traces from the whole window come in this response",
		),
		errorsFirst: z
			.string()
			.optional()
			.describe("`1` puts rows with errors first"),
	})
	.optional();

/** The live timeline: a poll endpoint and an SSE stream of the same data. */
export function createLiveApiEndpoints(defineEndpoint: DefineBarnacleEndpoint) {
	const openapi = {
		tags: ["Live"],
		security: [{ langfuseBasic: [] }, { sessionCookie: [] }],
	};
	const prepare = async (ctx: unknown) => {
		const { context, query } = ctx as Ctx;
		await requireReader(context.serviceCtx, headersOf(ctx));
		const hub = liveHubOf(context.serviceCtx);
		return { hub, request: parseLiveQuery(query, hub.settings) };
	};

	const readLive = defineEndpoint(
		"/api/public/v2/live",
		{
			method: "GET",
			query: liveQuery
				.unwrap()
				.extend({
					since: z
						.string()
						.optional()
						.describe(
							"The `cursor` of the last response. Omit it for a snapshot.",
						),
					from: z
						.string()
						.optional()
						.describe(
							"With `to`: read this time range (ISO 8601) in place of the live window. At most `windowMs` long. Not with `since`.",
						),
					to: z.string().optional().describe("The end of the `from` range"),
				})
				.optional(),
			output: liveSnapshotSchema,
			metadata: {
				openapi: {
					...openapi,
					summary: "Live timeline snapshot or changes (Barnacle extension)",
					description:
						"Without `since`, the traces of the rows with the newest traces. With `since`, the traces that changed after it. Poll it once per `settings.intervalMs`; faster polls get the same result. With `from` and `to`, a snapshot of that time range in the past.",
				},
			},
		},
		async (ctx) => {
			const { hub, request } = await prepare(ctx);
			return hub.read(request);
		},
	);

	const streamLive = defineEndpoint(
		"/api/public/v2/live/stream",
		{
			method: "GET",
			query: liveQuery,
			metadata: {
				openapi: {
					...openapi,
					summary: "Live timeline as server-sent events (Barnacle extension)",
					description:
						"A `snapshot` event, then `delta` events. Each event id is a cursor: a reconnect with `Last-Event-ID` gets the changes after it. The server closes the stream after `streamMs`; reconnect. After `maxViewMs` from the snapshot, it sends `end`: start again without `Last-Event-ID`.",
				},
			},
		},
		async (ctx) => {
			const { hub, request } = await prepare(ctx);
			const raw = (ctx as Ctx).request;
			const lastEventId = raw?.headers.get("last-event-id");
			const cursor = lastEventId ? parseCursor(lastEventId) : null;
			return hub.stream(
				{
					...request,
					since: cursor?.since ?? null,
					viewStart: cursor?.viewStart ?? Date.now(),
				},
				raw?.signal,
			);
		},
	);

	return { readLive, streamLive };
}
