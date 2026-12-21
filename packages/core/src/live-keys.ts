export const LIVE_GROUP_BY = ["session", "user", "name"] as const;
export type LiveGroupBy = (typeof LIVE_GROUP_BY)[number];

/** The row key of traces that have no value for the `groupBy` field. */
export const LIVE_NO_GROUP = "~none";

/** The trace field that each `groupBy` value groups by. */
export const LIVE_GROUP_FIELD = {
	session: "sessionId",
	user: "userId",
	name: "name",
} as const;

export const rowKeyOf = (
	groupBy: LiveGroupBy,
	trace: Record<(typeof LIVE_GROUP_FIELD)[LiveGroupBy], string | null>,
): string => trace[LIVE_GROUP_FIELD[groupBy]] ?? LIVE_NO_GROUP;
