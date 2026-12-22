import type { Expression, ExpressionBuilder, SqlBool } from "kysely";
import { toObservation, toTraceWithIo } from "./dto.js";
import { limitsOf } from "./limits.js";
import { readQuery } from "./read-budget.js";
import { afterRow, jsonBytes, readJsonRecord } from "./sql.js";
import type {
	DBTables,
	Db,
	ObservationRow,
	SvcCtx,
	TraceRow,
} from "./types.js";

type Svc = Pick<SvcCtx, "db" | "dialect" | "config" | "logger">;
type TraceWhere = (
	eb: ExpressionBuilder<DBTables, "traces">,
) => Expression<SqlBool>;

/** The JSON size at which the stream sends a batch. */
export const BATCH_BYTES = 8 * 1024 * 1024;
/** Most rows that one query looks at to fill a batch. */
const PROBE_ROWS = 100;

/**
 * The rows that `probe` lists first, up to about `batchBytes` of JSON values,
 * and at least one row. `probe` reads only ids and sizes, so a batch of large
 * rows does not load more than it sends.
 */
async function nextRows<R>(
	svc: Svc,
	batchBytes: number,
	probe: (db: Db) => Promise<{ id: string; bytes: unknown }[]>,
	load: (db: Db, ids: string[]) => Promise<R[]>,
): Promise<R[]> {
	return readQuery(svc, async (db) => {
		const ids: string[] = [];
		let total = 0;
		for (const row of await probe(db)) {
			total += Number(row.bytes);
			if (ids.length && total > batchBytes) break;
			ids.push(row.id);
		}
		return ids.length ? load(db, ids) : [];
	});
}

class Batch {
	private parts: string[] = [];
	/** Bytes in this batch. */
	size = 0;
	/** Bytes in all batches. */
	total = 0;

	push(text: string) {
		const bytes = Buffer.byteLength(text);
		this.parts.push(text);
		this.size += bytes;
		this.total += bytes;
	}

	take(): string {
		const text = this.parts.join("");
		this.parts = [];
		this.size = 0;
		return text;
	}
}

/**
 * The export as JSON text in batches of about `batchBytes`:
 * `{"data":[trace, ...],"truncated":false}`. Each trace holds its
 * observations. The export stops before `limits.maxExportBytes` and then
 * says `"truncated":true`.
 */
export async function* exportBatches(
	svc: Svc,
	where: TraceWhere,
	batchBytes = BATCH_BYTES,
): AsyncGenerator<string> {
	const { dialect } = svc;
	const max = limitsOf(svc.config).maxExportBytes;
	const out = new Batch();
	let truncated = false;
	let firstTrace = true;
	let after: [string, string] | undefined;
	out.push('{"data":[');

	traces: for (;;) {
		const traces = await nextRows<TraceRow>(
			svc,
			batchBytes,
			(db) =>
				db
					.selectFrom("traces")
					.select(({ ref }) => [
						"id",
						jsonBytes(dialect, ref("input")).as("i"),
						jsonBytes(dialect, ref("output")).as("o"),
						jsonBytes(dialect, ref("metadata")).as("m"),
					])
					.where(where)
					.where(afterRow("timestamp", after))
					.orderBy("timestamp")
					.orderBy("id")
					.limit(PROBE_ROWS)
					.execute()
					.then((rows) =>
						rows.map((r) => ({
							id: r.id,
							bytes: Number(r.i) + Number(r.o) + Number(r.m),
						})),
					),
			(db, ids) =>
				db
					.selectFrom("traces")
					.selectAll()
					.where("id", "in", ids)
					.orderBy("timestamp")
					.orderBy("id")
					.execute(),
		);
		if (!traces.length) break;

		for (const trace of traces) {
			after = [trace.timestamp, trace.id];
			const head = JSON.stringify({
				...toTraceWithIo(dialect, trace),
				metadata: readJsonRecord(dialect, trace.metadata),
			});
			const open = `${firstTrace ? "" : ","}${head.slice(0, -1)},"observations":[`;
			if (out.total + Buffer.byteLength(open) > max) {
				truncated = true;
				break traces;
			}
			out.push(open);
			firstTrace = false;

			let firstObservation = true;
			let afterObservation: [string, string] | undefined;
			for (;;) {
				const observations = await nextRows<ObservationRow>(
					svc,
					batchBytes,
					(db) =>
						db
							.selectFrom("observations")
							.select(({ ref }) => [
								"id",
								jsonBytes(dialect, ref("input")).as("i"),
								jsonBytes(dialect, ref("output")).as("o"),
								jsonBytes(dialect, ref("metadata")).as("m"),
								jsonBytes(dialect, ref("modelParameters")).as("p"),
							])
							.where("traceId", "=", trace.id)
							.where(afterRow("startTime", afterObservation))
							.orderBy("startTime")
							.orderBy("id")
							.limit(PROBE_ROWS)
							.execute()
							.then((rows) =>
								rows.map((r) => ({
									id: r.id,
									bytes: Number(r.i) + Number(r.o) + Number(r.m) + Number(r.p),
								})),
							),
					(db, ids) =>
						db
							.selectFrom("observations")
							.selectAll()
							.where("id", "in", ids)
							.orderBy("startTime")
							.orderBy("id")
							.execute(),
				);
				if (!observations.length) break;
				for (const observation of observations) {
					afterObservation = [observation.startTime, observation.id];
					const text = `${firstObservation ? "" : ","}${JSON.stringify(toObservation(dialect, observation))}`;
					if (out.total + Buffer.byteLength(text) > max) {
						truncated = true;
						out.push("]}");
						break traces;
					}
					out.push(text);
					firstObservation = false;
					if (out.size >= batchBytes) yield out.take();
				}
			}
			out.push("]}");
			if (out.size >= batchBytes) yield out.take();
		}
	}

	out.push(`],"truncated":${truncated}}`);
	yield out.take();
}

/**
 * The export as a stream. The stream reads the next batch only when the
 * client has taken the last one, so a slow download does not fill memory.
 */
export function exportStream(
	svc: Svc,
	where: TraceWhere,
): ReadableStream<Uint8Array> {
	const batches = exportBatches(svc, where);
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>(
		{
			async pull(controller) {
				const next = await batches.next();
				if (next.done) controller.close();
				else controller.enqueue(encoder.encode(next.value));
			},
			async cancel() {
				await batches.return(undefined);
			},
		},
		{ highWaterMark: 0 },
	);
}
