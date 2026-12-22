import { type ClientOptions, createClient } from "better-call/client";
import type { BarnacleRouter } from "./index.js";

export type BarnacleClient<Options extends ClientOptions = ClientOptions> =
	ReturnType<typeof createClient<BarnacleRouter, Options>>;

/**
 * Creates a typed client for the Barnacle endpoints. Pass `credentials:
 * "include"` from a browser so the better-auth session cookie goes with each
 * request.
 */
export function createBarnacleClient<const Options extends ClientOptions>(
	options: Options,
): BarnacleClient<Options> {
	return createClient<BarnacleRouter, Options>(options);
}

export type {
	Observation,
	Page,
	PageMeta,
	SessionDetail,
	SessionSummary,
	TraceDetail,
	TraceSummary,
	UserSummary,
} from "./dto.js";
export type { Alias } from "./aliases.js";
export type { Condition } from "./conditions.js";
export type { MetricsQuery, MetricsRow } from "./metrics.js";
export type { Score } from "./scores.js";
export type { LiveObservation, LiveSnapshot, LiveTrace } from "./live.js";
export {
	LIVE_GROUP_BY,
	LIVE_NO_GROUP,
	type LiveGroupBy,
	rowKeyOf,
} from "./live-keys.js";
export { TRACE_SEARCH_FIELDS } from "./search-fields.js";
export type { Level, ObservationType } from "./types.js";
