import { ingestSpans, writeSpans } from "./ingest.js";
import type { ParsedSpan } from "./otlp.js";
import { readJson } from "./sql.js";
import {
	DEFAULT_FLUSH_INTERVAL_MS,
	DEFAULT_MAX_BUFFERED_SPANS,
	type SvcCtx,
} from "./types.js";

/** Queue rows that one worker transaction claims. */
const QUEUE_BATCH_ROWS = 50;
/** Spans that one buffer flush writes in one transaction. */
const BUFFER_BATCH_SPANS = 5000;

class SpanBuffer {
	#spans: ParsedSpan[] = [];
	#timer: ReturnType<typeof setInterval> | undefined;
	#flushing: Promise<number> | undefined;

	constructor(
		private svc: SvcCtx,
		private intervalMs: number,
		private capacity: number,
	) {}

	/** Returns false when the buffer is full. */
	add(spans: ParsedSpan[]): boolean {
		if (this.#spans.length + spans.length > this.capacity) return false;
		this.#spans.push(...spans);
		if (!this.#timer) {
			this.#timer = setInterval(() => void this.flush(), this.intervalMs);
			this.#timer.unref?.();
		}
		if (this.#spans.length >= BUFFER_BATCH_SPANS) void this.flush();
		return true;
	}

	/** Writes the buffered spans. Calls that overlap share one flush. */
	flush(): Promise<number> {
		this.#flushing ??= this.#write().finally(() => {
			this.#flushing = undefined;
		});
		return this.#flushing;
	}

	async #write(): Promise<number> {
		let written = 0;
		while (this.#spans.length) {
			const batch = this.#spans.splice(0, BUFFER_BATCH_SPANS);
			try {
				await ingestSpans(this.svc, batch);
				written += batch.length;
			} catch (error) {
				this.svc.logger.error("failed to write buffered spans", error);
				this.#spans.unshift(...batch);
				break;
			}
		}
		return written;
	}
}

/** Keyed by config: futonic gives each request its own context object, but one config. */
const buffers = new WeakMap<SvcCtx["config"], SpanBuffer>();

function bufferOf(svc: SvcCtx): SpanBuffer | undefined {
	const ingestion = svc.config.ingestion;
	if (ingestion?.mode !== "buffer") return undefined;
	let buffer = buffers.get(svc.config);
	if (!buffer) {
		buffer = new SpanBuffer(
			svc,
			ingestion.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS,
			ingestion.maxBufferedSpans ?? DEFAULT_MAX_BUFFERED_SPANS,
		);
		buffers.set(svc.config, buffer);
	}
	return buffer;
}

/**
 * Takes the spans of one request in the configured mode. Returns `"busy"`
 * when the buffer is full, so the endpoint can ask the SDK to retry.
 */
export async function acceptSpans(
	svc: SvcCtx,
	spans: ParsedSpan[],
): Promise<"ok" | "busy"> {
	if (!spans.length) return "ok";
	switch (svc.config.ingestion?.mode ?? "inline") {
		case "inline":
			await ingestSpans(svc, spans);
			return "ok";
		case "buffer":
			return bufferOf(svc)?.add(spans) ? "ok" : "busy";
		case "queue":
			await svc.db
				.insertInto("ingestQueue")
				.values({
					id: crypto.randomUUID(),
					createdAt: new Date().toISOString(),
					spanCount: spans.length,
					spans: JSON.stringify(spans),
				})
				.execute();
			return "ok";
	}
}

type QueueRow = { id: string; spans: unknown };

async function claimQueueRows(
	svc: SvcCtx,
	trx: SvcCtx["db"],
	limit: number,
): Promise<QueueRow[]> {
	let claim = trx
		.selectFrom("ingestQueue")
		.select(["id", "spans"])
		.orderBy("createdAt")
		.limit(limit);
	// Concurrent workers skip rows that another worker has claimed.
	if (svc.dialect !== "sqlite") claim = claim.forUpdate().skipLocked();
	const rows = await claim.execute();
	if (rows.length) {
		await trx
			.deleteFrom("ingestQueue")
			.where(
				"id",
				"in",
				rows.map((row) => row.id),
			)
			.execute();
	}
	return rows;
}

const spansOf = (svc: SvcCtx, row: QueueRow) =>
	readJson(svc.dialect, row.spans) as ParsedSpan[];

/**
 * Writes one batch of queued spans. A batch that fails is written again one
 * row at a time; a row that still fails is dropped and logged, so it cannot
 * block the queue.
 */
export async function processQueueBatch(svc: SvcCtx): Promise<number> {
	const prices = svc.config.modelPrices;
	try {
		return await svc.db.transaction().execute(async (trx) => {
			const rows = await claimQueueRows(svc, trx, QUEUE_BATCH_ROWS);
			const spans = rows.flatMap((row) => spansOf(svc, row));
			if (spans.length) await writeSpans(trx, svc.dialect, spans, prices);
			return rows.length;
		});
	} catch (error) {
		svc.logger.warn("queue batch failed; retrying rows one at a time", error);
	}
	let rows = 0;
	for (let i = 0; i < QUEUE_BATCH_ROWS; i++) {
		let claimed: QueueRow | undefined;
		try {
			const done = await svc.db.transaction().execute(async (trx) => {
				[claimed] = await claimQueueRows(svc, trx, 1);
				if (claimed)
					await writeSpans(trx, svc.dialect, spansOf(svc, claimed), prices);
				return claimed !== undefined;
			});
			if (!done) break;
			rows++;
		} catch (error) {
			if (!claimed) throw error;
			svc.logger.error(`dropped queued spans ${claimed.id}`, error);
			await svc.db
				.deleteFrom("ingestQueue")
				.where("id", "=", claimed.id)
				.execute();
		}
	}
	return rows;
}

export type DrainOptions = {
	/** Stop after this time, also when spans remain. Default: no limit. */
	timeLimitMs?: number;
};

/** Writes buffered or queued spans until none remain or time runs out. */
export async function drain(
	svc: SvcCtx,
	options: DrainOptions = {},
): Promise<{ spans?: number; queueRows?: number }> {
	const mode = svc.config.ingestion?.mode ?? "inline";
	if (mode === "buffer") return { spans: (await bufferOf(svc)?.flush()) ?? 0 };
	if (mode !== "queue") return {};
	const deadline =
		performance.now() + (options.timeLimitMs ?? Number.POSITIVE_INFINITY);
	let queueRows = 0;
	while (performance.now() < deadline) {
		const rows = await processQueueBatch(svc);
		queueRows += rows;
		if (!rows) break;
	}
	return { queueRows };
}

export type IngestWorkerOptions = {
	/** Wait between polls when the queue is empty. Default 500 ms. */
	pollIntervalMs?: number;
};

export type IngestWorker = {
	/** Stops polling and waits for the batch in progress. */
	stop(): Promise<void>;
};

/**
 * Runs `processBatch` in a loop. It sleeps when a batch finds no queue rows
 * and after an error.
 */
export function startIngestWorker(
	processBatch: () => Promise<number>,
	onError: (error: unknown) => void,
	options: IngestWorkerOptions = {},
): IngestWorker {
	const pollMs = options.pollIntervalMs ?? 500;
	let stopped = false;
	let wake: (() => void) | undefined;
	const sleep = (ms: number) =>
		new Promise<void>((resolve) => {
			wake = resolve;
			setTimeout(resolve, ms);
		});
	const loop = (async () => {
		while (!stopped) {
			try {
				if (!(await processBatch())) await sleep(pollMs);
			} catch (error) {
				onError(error);
				await sleep(pollMs);
			}
		}
	})();
	return {
		async stop() {
			stopped = true;
			wake?.();
			await loop;
		},
	};
}
