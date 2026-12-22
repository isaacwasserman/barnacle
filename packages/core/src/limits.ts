import type { BarnacleConfig, LimitsConfig } from "./types.js";

export type Limits = Required<LimitsConfig>;

const DEFAULTS: Limits = {
	maxRequestBytes: 1024 * 1024,
	maxValueBytes: 1024 * 1024,
	maxStringBytes: 16 * 1024,
	maxResponseBytes: 32 * 1024 * 1024,
	maxTraceObservations: 5000,
	maxSessionTraces: 500,
	maxExportBytes: 1024 * 1024 * 1024,
};

/** Room in `maxResponseBytes` for the fields around a list, such as `aliases`. */
const ENVELOPE_BYTES = 256 * 1024;

export function limitsOf(config: Pick<BarnacleConfig, "limits">): Limits {
	return { ...DEFAULTS, ...config.limits };
}

/** The first `max` UTF-8 bytes of `text`. */
function headOf(text: string, max: number): string {
	const bytes = Buffer.from(text);
	let end = Math.min(max, bytes.length);
	// Do not cut inside a character: back off over continuation bytes.
	while (
		end > 0 &&
		end < bytes.length &&
		((bytes[end] as number) & 0xc0) === 0x80
	)
		end--;
	return bytes.subarray(0, end).toString("utf8");
}

/** A string field, cut to `maxStringBytes`. */
export function limitString<T extends string | null | undefined>(
	value: T,
	limits: Limits,
): T {
	// A UTF-16 unit is at most 3 UTF-8 bytes, so most strings skip the count.
	if (typeof value !== "string" || value.length * 3 <= limits.maxStringBytes)
		return value;
	if (Buffer.byteLength(value) <= limits.maxStringBytes) return value;
	return `${headOf(value, Math.max(0, limits.maxStringBytes - 3))}…` as T;
}

/**
 * The JSON text of a value, or null. A value larger than `maxValueBytes`
 * becomes `{"barnacle.cut": {bytes, preview}}`, where `preview` is the start of
 * its JSON text.
 */
export function limitJson(value: unknown, limits: Limits): string | null {
	if (value === null || value === undefined) return null;
	const text = JSON.stringify(value);
	if (text.length * 3 <= limits.maxValueBytes) return text;
	const bytes = Buffer.byteLength(text);
	if (bytes <= limits.maxValueBytes) return text;
	// Escapes can grow the preview, so it takes half of the limit.
	const preview = headOf(text, Math.floor(limits.maxValueBytes / 2));
	return JSON.stringify({ "barnacle.cut": { bytes, preview } });
}

const READ_CHUNK = 100;

/**
 * Reads rows in chunks until `max` rows, or until the next row would take
 * the JSON size of the rows past the response budget. Memory stays near the
 * budget plus one chunk, however large the rows are.
 */
export async function readWithinBudget<T, R>(options: {
	limits: Limits;
	max: number;
	next: (after: T | undefined, size: number) => Promise<T[]>;
	map: (row: T) => R;
}): Promise<{ items: R[]; last: T | undefined; more: boolean }> {
	const budget = Math.max(0, options.limits.maxResponseBytes - ENVELOPE_BYTES);
	const items: R[] = [];
	let used = 0;
	let last: T | undefined;
	for (;;) {
		const size = Math.min(READ_CHUNK, options.max - items.length + 1);
		const rows = await options.next(last, size);
		for (const row of rows) {
			if (items.length >= options.max) return { items, last, more: true };
			const item = options.map(row);
			used += Buffer.byteLength(JSON.stringify(item));
			if (items.length && used > budget) return { items, last, more: true };
			items.push(item);
			last = row;
		}
		if (rows.length < size) return { items, last, more: false };
	}
}

/** Answers 413 when a request body is larger than `max` bytes. */
async function readBody(request: Request, max: number): Promise<Request> {
	if (!request.body) return request;
	const declared = Number(request.headers.get("content-length") ?? 0);
	if (declared > max) throw tooLarge(max);
	const body = await readCapped(request.body, max);
	if (!body) throw tooLarge(max);
	return new Request(request, { body });
}

/** The bytes of a stream, or null when they pass `max`. */
export async function readCapped(
	stream: ReadableStream<Uint8Array>,
	max: number,
): Promise<Buffer<ArrayBuffer> | null> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return Buffer.concat(chunks);
		size += value.byteLength;
		if (size > max) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
}

function tooLarge(max: number) {
	return Response.json(
		{ message: `Body is larger than ${max} bytes (limits.maxRequestBytes)` },
		{ status: 413 },
	);
}

/** Ingestion endpoints, which check `maxIngestionBytes` themselves. */
const INGEST_PATHS = ["/api/public/otel/v1/traces", "/api/public/scores"];
/** Streamed responses, which `maxExportBytes` limits. */
const STREAM_PATHS = ["/api/public/export/traces"];

/**
 * Wraps a handler with the body limits: a request body (except ingestion and
 * scores, which have `maxIngestionBytes`) of at most `maxRequestBytes`, and a JSON
 * response of at most `maxResponseBytes`. A larger response becomes a 400
 * that asks for a narrower request.
 */
export function withBodyLimits(
	handle: (request: Request) => Promise<Response>,
	limits: Limits,
): (request: Request) => Promise<Response> {
	return async (request) => {
		let sized = request;
		const path = new URL(request.url).pathname;
		if (!INGEST_PATHS.some((p) => path.endsWith(p))) {
			try {
				sized = await readBody(request, limits.maxRequestBytes);
			} catch (error) {
				if (error instanceof Response) return error;
				throw error;
			}
		}
		const response = await handle(sized);
		const type = response.headers.get("content-type") ?? "";
		if (
			!type.includes("application/json") ||
			!response.body ||
			STREAM_PATHS.some((p) => path.endsWith(p))
		)
			return response;
		const body = await response.arrayBuffer();
		if (body.byteLength <= limits.maxResponseBytes)
			return new Response(body, response);
		return Response.json(
			{
				message: `The response is larger than ${limits.maxResponseBytes} bytes (limits.maxResponseBytes). Ask for fewer items or fields.`,
			},
			{ status: 400 },
		);
	};
}
