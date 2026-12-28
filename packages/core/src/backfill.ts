import { PROVIDER_METADATA_ATTRIBUTE, cacheCounts } from "./otlp.js";
import { jsonText, readJsonRecord, writeJson } from "./sql.js";
import type { Db, SvcCtx } from "./types.js";
import { type UsageDetails, costOf, costPart, splitCache } from "./usage.js";

const BATCH_ROWS = 500;

/** Equal cost details. Postgres `jsonb` does not keep the key order. */
const sameCost = (a: UsageDetails | null, b: UsageDetails | null) =>
	a === b ||
	(!!a &&
		!!b &&
		Object.keys(a).length === Object.keys(b).length &&
		Object.entries(a).every(([key, value]) => b[key] === value));

/**
 * Splits cached tokens out of the input of observations stored before Barnacle
 * read the cache attributes, and calculates their cost again. A cost that the
 * SDK sent stays as it is. Running it again changes nothing. Returns the
 * number of observations that changed.
 */
export async function backfillCacheUsage(svc: SvcCtx): Promise<number> {
	let changed = 0;
	let cursor = "";
	for (;;) {
		const after = cursor;
		const batch = await svc.db
			.transaction()
			.execute((trx) => backfillBatch(svc, trx, after));
		changed += batch.changed;
		if (batch.last === null) return changed;
		cursor = batch.last;
	}
}

async function backfillBatch(
	svc: SvcCtx,
	trx: Db,
	cursor: string,
): Promise<{ changed: number; last: string | null }> {
	const { dialect } = svc;
	const prices = svc.config.modelPrices;
	let query = trx
		.selectFrom("observations")
		.select([
			"id",
			"traceId",
			"model",
			"usageDetails",
			"costDetails",
			"metadata",
			"modelParameters",
			"startTime",
			"endTime",
			"totalCost",
		])
		.where("id", ">", cursor)
		.where("usageDetails", "is not", null)
		.where((eb) => jsonText(dialect, eb.ref("metadata")), "like", "%cache%")
		.orderBy("id")
		.limit(BATCH_ROWS);
	if (dialect !== "sqlite") query = query.forUpdate();
	const rows = await query.execute();

	const costDeltas = new Map<string, number>();
	let changed = 0;
	for (const row of rows) {
		const usage = readJsonRecord(dialect, row.usageDetails) as UsageDetails;
		const metadata = readJsonRecord(dialect, row.metadata);
		const attributes = metadata?.attributes as
			| Record<string, unknown>
			| undefined;
		const split = splitCache(
			usage,
			cacheCounts(
				(...keys) =>
					keys.map((key) => attributes?.[key]).find((v) => v != null),
				attributes?.[PROVIDER_METADATA_ATTRIBUTE],
			),
		);
		if (split === usage) continue;

		const stored = readJsonRecord(dialect, row.costDetails) as UsageDetails;
		const calculate = (usageDetails: UsageDetails) =>
			costOf(
				{
					model: row.model,
					modelParameters: readJsonRecord(dialect, row.modelParameters),
					metadata,
					startTime: row.startTime,
					endTime: row.endTime,
					usageDetails,
					costDetails: null,
				},
				prices,
				svc.logger,
			);
		const cost = sameCost(stored, calculate(usage).details)
			? calculate(split)
			: { details: stored, total: row.totalCost };
		await trx
			.updateTable("observations")
			.set({
				usageDetails: writeJson(split),
				costDetails: writeJson(cost.details),
				inputCost: costPart(cost.details, "input"),
				outputCost: costPart(cost.details, "output"),
				totalCost: cost.total,
				updatedAt: new Date().toISOString(),
			})
			.where("id", "=", row.id)
			.execute();
		changed++;
		const delta = (cost.total ?? 0) - (row.totalCost ?? 0);
		costDeltas.set(row.traceId, (costDeltas.get(row.traceId) ?? 0) + delta);
	}

	const traceIds = [...costDeltas.keys()].filter((id) => costDeltas.get(id));
	let traces = trx
		.selectFrom("traces")
		.select(["id", "totalCost"])
		.where("id", "in", traceIds)
		.orderBy("id");
	if (dialect !== "sqlite") traces = traces.forUpdate();
	for (const trace of traceIds.length ? await traces.execute() : []) {
		const delta = costDeltas.get(trace.id) ?? 0;
		await trx
			.updateTable("traces")
			.set({ totalCost: (trace.totalCost ?? 0) + delta })
			.where("id", "=", trace.id)
			.execute();
	}
	return {
		changed,
		last: rows.length === BATCH_ROWS ? (rows.at(-1)?.id ?? null) : null,
	};
}
