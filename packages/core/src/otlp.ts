import {
	LEVELS,
	type Level,
	OBSERVATION_TYPES,
	type ObservationType,
} from "./types.js";
import { type CacheCounts, type UsageDetails, splitCache } from "./usage.js";

/** OTLP/JSON `AnyValue`. 64-bit integers can come as strings. */
export type OtlpAnyValue = {
	stringValue?: string;
	boolValue?: boolean;
	intValue?: number | string;
	doubleValue?: number | string;
	arrayValue?: { values?: OtlpAnyValue[] };
	kvlistValue?: { values?: OtlpKeyValue[] };
	bytesValue?: string;
};
export type OtlpKeyValue = { key: string; value?: OtlpAnyValue };

type OtlpSpan = {
	traceId?: string;
	spanId?: string;
	parentSpanId?: string;
	name?: string;
	startTimeUnixNano?: string | number;
	endTimeUnixNano?: string | number;
	attributes?: OtlpKeyValue[];
	events?: { name?: string; attributes?: OtlpKeyValue[] }[];
	status?: { code?: number | string; message?: string };
};

export type OtlpExportRequest = {
	resourceSpans?: {
		resource?: { attributes?: OtlpKeyValue[] };
		scopeSpans?: {
			scope?: { name?: string; version?: string };
			spans?: OtlpSpan[];
		}[];
	}[];
};

/** One observation, ready to store. */
export type ObservationInput = {
	id: string;
	traceId: string;
	parentObservationId: string | null;
	type: ObservationType;
	name: string;
	environment: string;
	startTime: string;
	endTime: string | null;
	completionStartTime: string | null;
	level: Level;
	statusMessage: string | null;
	version: string | null;
	model: string | null;
	modelParameters: Record<string, unknown> | null;
	input: unknown;
	output: unknown;
	metadata: Record<string, unknown> | null;
	usageDetails: UsageDetails | null;
	costDetails: UsageDetails | null;
	promptName: string | null;
	promptVersion: number | null;
};

/**
 * Trace fields from one span. `explicit` fields come from `langfuse.trace.*`
 * and related attributes and replace stored values. `fallback` fields come
 * from a root span and only fill empty values.
 */
export type TraceUpdate = {
	traceId: string;
	environment: string;
	explicit: {
		name?: string;
		userId?: string;
		sessionId?: string;
		tags?: string[];
		metadata?: Record<string, unknown>;
		input?: unknown;
		output?: unknown;
		release?: string;
		version?: string;
	};
	fallback: { name?: string; input?: unknown; output?: unknown };
};

export type ParsedSpan = { observation: ObservationInput; trace: TraceUpdate };

export type ParseResult = {
	spans: ParsedSpan[];
	rejected: { spanId: string | null; reason: string }[];
};

export function anyValueToJs(value: OtlpAnyValue | undefined): unknown {
	if (!value) return null;
	if (value.stringValue !== undefined) return value.stringValue;
	if (value.boolValue !== undefined) return value.boolValue;
	if (value.intValue !== undefined) return Number(value.intValue);
	if (value.doubleValue !== undefined) return Number(value.doubleValue);
	if (value.arrayValue)
		return (value.arrayValue.values ?? []).map(anyValueToJs);
	if (value.kvlistValue) return keyValuesToObject(value.kvlistValue.values);
	if (value.bytesValue !== undefined) return value.bytesValue;
	return null;
}

function keyValuesToObject(
	values: OtlpKeyValue[] | undefined,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const kv of values ?? []) out[kv.key] = anyValueToJs(kv.value);
	return out;
}

/** Langfuse SDKs JSON-encode most values. Parse when the text is JSON. */
export function parseMaybeJson(value: unknown): unknown {
	if (typeof value !== "string") return value;
	const trimmed = value.trim();
	if (!trimmed) return value;
	try {
		return JSON.parse(trimmed);
	} catch {
		return value;
	}
}

const HEX = /^[0-9a-f]+$/i;

/**
 * OTLP/JSON sends ids as hex. Some exporters send base64 (the protobuf JSON
 * mapping), so convert those.
 */
export function normalizeId(id: unknown, bytes: number): string | null {
	if (typeof id !== "string" || !id) return null;
	if (id.length === bytes * 2 && HEX.test(id)) return id.toLowerCase();
	try {
		const raw = Buffer.from(id, "base64");
		if (raw.length === bytes) return raw.toString("hex");
	} catch {}
	return null;
}

function nanosToIso(value: string | number | undefined): string | null {
	if (value === undefined || value === null || value === "") return null;
	try {
		const ms = Number(BigInt(value) / 1_000_000n);
		if (ms <= 0) return null;
		return new Date(ms).toISOString();
	} catch {
		return null;
	}
}

function toIso(value: unknown): string | null {
	const parsed = parseMaybeJson(value);
	if (typeof parsed !== "string" && typeof parsed !== "number") return null;
	const date = new Date(parsed);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function asString(value: unknown): string | undefined {
	if (value === null || value === undefined) return undefined;
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean")
		return String(value);
	return JSON.stringify(value);
}

function asNumber(value: unknown): number | undefined {
	const n = typeof value === "string" ? Number(value) : value;
	return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	const parsed = parseMaybeJson(value);
	return parsed && typeof parsed === "object" && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: undefined;
}

function toUsage(value: unknown): UsageDetails | undefined {
	const record = asRecord(value);
	if (!record) return undefined;
	const out: UsageDetails = {};
	for (const [key, raw] of Object.entries(record)) {
		const n = asNumber(raw);
		if (n !== undefined) out[key] = n;
	}
	return Object.keys(out).length ? out : undefined;
}

function toTags(value: unknown): string[] | undefined {
	const parsed = parseMaybeJson(value);
	if (Array.isArray(parsed))
		return parsed.filter((t): t is string => typeof t === "string");
	if (typeof parsed === "string")
		return parsed
			.split(",")
			.map((t) => t.trim())
			.filter(Boolean);
	return undefined;
}

/** Attribute reader that records which keys it used. */
class Attributes {
	readonly #values: Map<string, unknown>;
	readonly #used = new Set<string>();

	constructor(values: Record<string, unknown>) {
		this.#values = new Map(Object.entries(values));
	}

	get(...keys: string[]): unknown {
		for (const key of keys) {
			if (this.#values.has(key)) {
				this.#used.add(key);
				const value = this.#values.get(key);
				if (value !== null && value !== undefined && value !== "") return value;
			}
		}
		return undefined;
	}

	/** A value that stays in the observation's metadata. */
	peek(key: string): unknown {
		return this.#values.get(key);
	}

	/** Collects `prefix.<rest>` keys into an object keyed by `<rest>`. */
	withPrefix(prefix: string): Record<string, unknown> | undefined {
		const out: Record<string, unknown> = {};
		for (const [key, value] of this.#values) {
			if (key.startsWith(prefix)) {
				this.#used.add(key);
				out[key.slice(prefix.length)] = parseMaybeJson(value);
			}
		}
		return Object.keys(out).length ? out : undefined;
	}

	/** Rebuilds OpenLLMetry `gen_ai.prompt.0.role` style keys into an array. */
	indexed(prefix: string): Record<string, unknown>[] | undefined {
		const rows = new Map<number, Record<string, unknown>>();
		const pattern = new RegExp(
			`^${prefix.replace(/\./g, "\\.")}\\.(\\d+)\\.(.+)$`,
		);
		for (const [key, value] of this.#values) {
			const match = pattern.exec(key);
			if (!match) continue;
			this.#used.add(key);
			const index = Number(match[1]);
			const row = rows.get(index) ?? {};
			row[match[2] as string] = parseMaybeJson(value);
			rows.set(index, row);
		}
		if (!rows.size) return undefined;
		return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
	}

	unused(): Record<string, unknown> {
		const out: Record<string, unknown> = {};
		for (const [key, value] of this.#values) {
			if (!this.#used.has(key) && !key.startsWith("langfuse."))
				out[key] = value;
		}
		return out;
	}
}

const OPENINFERENCE_KINDS: Record<string, ObservationType> = {
	LLM: "GENERATION",
	TOOL: "TOOL",
	AGENT: "AGENT",
	CHAIN: "CHAIN",
	RETRIEVER: "RETRIEVER",
	EMBEDDING: "EMBEDDING",
	GUARDRAIL: "GUARDRAIL",
	EVALUATOR: "EVALUATOR",
};

const GEN_AI_OPERATION_TYPES: Record<string, ObservationType> = {
	invoke_agent: "AGENT",
	execute_tool: "TOOL",
};

/** Agent spans repeat the usage of their model calls, so they carry no usage. */
const AGGREGATE_OPERATIONS = new Set(["invoke_agent", "agent_step"]);

function resolveType(
	attrs: Attributes,
	operation: string | undefined,
	hasModel: boolean,
	hasUsage: boolean,
): ObservationType {
	const explicit = asString(
		attrs.get("langfuse.observation.type"),
	)?.toUpperCase();
	if (explicit && (OBSERVATION_TYPES as readonly string[]).includes(explicit))
		return explicit as ObservationType;
	const kind = asString(attrs.get("openinference.span.kind"))?.toUpperCase();
	if (kind && OPENINFERENCE_KINDS[kind]) return OPENINFERENCE_KINDS[kind];
	const fromOperation = operation && GEN_AI_OPERATION_TYPES[operation];
	if (fromOperation) return fromOperation;
	return hasModel || hasUsage ? "GENERATION" : "SPAN";
}

/** Span attributes that count cached input tokens, by SDK. */
const CACHE_READ_ATTRIBUTES = [
	"gen_ai.usage.cache_read.input_tokens",
	"gen_ai.usage.cache_read_input_tokens",
	"ai.usage.inputTokenDetails.cacheReadTokens",
	"ai.usage.cachedInputTokens",
	"llm.token_count.prompt_details.cache_read",
];
const CACHE_WRITE_ATTRIBUTES = [
	"gen_ai.usage.cache_creation.input_tokens",
	"gen_ai.usage.cache_creation_input_tokens",
	"ai.usage.inputTokenDetails.cacheWriteTokens",
	"llm.token_count.prompt_details.cache_write",
];

/**
 * The cache counts of a span. `get` returns the first attribute of `keys` that
 * is set. Anthropic's TTL split comes from the AI SDK's provider metadata.
 */
export function cacheCounts(
	get: (...keys: string[]) => unknown,
	providerMetadata: unknown,
): CacheCounts {
	const anthropic = asRecord(asRecord(providerMetadata)?.anthropic);
	const ttl = asRecord(asRecord(anthropic?.usage)?.cache_creation);
	return {
		read: asNumber(get(...CACHE_READ_ATTRIBUTES)),
		write: asNumber(get(...CACHE_WRITE_ATTRIBUTES)),
		write5m: asNumber(ttl?.ephemeral_5m_input_tokens),
		write1h: asNumber(ttl?.ephemeral_1h_input_tokens),
	};
}

export const PROVIDER_METADATA_ATTRIBUTE = "ai.response.providerMetadata";

function resolveUsage(attrs: Attributes): UsageDetails | undefined {
	const usage =
		toUsage(attrs.get("langfuse.observation.usage_details")) ??
		instrumentationUsage(attrs);
	if (!usage) return undefined;
	return splitCache(
		usage,
		cacheCounts(
			(...keys) => attrs.get(...keys),
			attrs.peek(PROVIDER_METADATA_ATTRIBUTE),
		),
	);
}

function instrumentationUsage(attrs: Attributes): UsageDetails | undefined {
	const usage: UsageDetails = {};
	const input = asNumber(
		attrs.get(
			"gen_ai.usage.input_tokens",
			"gen_ai.usage.prompt_tokens",
			"ai.usage.inputTokens",
			"ai.usage.promptTokens",
			"llm.token_count.prompt",
		),
	);
	const output = asNumber(
		attrs.get(
			"gen_ai.usage.output_tokens",
			"gen_ai.usage.completion_tokens",
			"ai.usage.outputTokens",
			"ai.usage.completionTokens",
			"llm.token_count.completion",
		),
	);
	const total = asNumber(
		attrs.get(
			"gen_ai.usage.total_tokens",
			"ai.usage.totalTokens",
			"llm.token_count.total",
		),
	);
	if (input !== undefined) usage.input = input;
	if (output !== undefined) usage.output = output;
	if (total !== undefined) usage.total = total;
	return Object.keys(usage).length ? usage : undefined;
}

function resolveModelParameters(
	attrs: Attributes,
): Record<string, unknown> | undefined {
	const explicit = asRecord(attrs.get("langfuse.observation.model.parameters"));
	if (explicit) return explicit;
	const params = attrs.withPrefix("gen_ai.request.");
	if (params) params.model = undefined;
	const cleaned = params
		? Object.fromEntries(
				Object.entries(params).filter(([, v]) => v !== undefined),
			)
		: undefined;
	return cleaned && Object.keys(cleaned).length ? cleaned : undefined;
}

function resolveTools(attrs: Attributes): unknown[] | undefined {
	const value = parseMaybeJson(
		attrs.get("gen_ai.tool.definitions", "ai.prompt.tools"),
	);
	const tools = Array.isArray(value)
		? value.map(parseMaybeJson)
		: attrs.indexed("llm.tools")?.map((row) => row["tool.json_schema"] ?? row);
	return tools?.length ? tools : undefined;
}

/** Adds tool definitions to the input in the `{ messages, tools }` shape that Langfuse SDKs log. */
function withTools(input: unknown, tools: unknown[] | undefined): unknown {
	if (!tools) return input;
	if (input === undefined) return { tools };
	if (Array.isArray(input)) return { messages: input, tools };
	if (input && typeof input === "object")
		return "tools" in input ? input : { ...input, tools };
	return { input, tools };
}

function resolveInput(attrs: Attributes): unknown {
	const explicit = attrs.get("langfuse.observation.input");
	if (explicit !== undefined) return parseMaybeJson(explicit);
	const messages = attrs.get("gen_ai.input.messages");
	if (messages !== undefined) {
		const list = parseMaybeJson(messages);
		const instructions = parseMaybeJson(
			attrs.get("gen_ai.system_instructions"),
		);
		return Array.isArray(list) &&
			Array.isArray(instructions) &&
			instructions.length
			? [{ role: "system", parts: instructions }, ...list]
			: list;
	}
	const value = attrs.get(
		"gen_ai.prompt",
		"input.value",
		"ai.prompt.messages",
		"ai.prompt",
		"gen_ai.tool.call.arguments",
	);
	if (value !== undefined) return parseMaybeJson(value);
	return attrs.indexed("gen_ai.prompt");
}

function resolveOutput(attrs: Attributes): unknown {
	const value = attrs.get(
		"langfuse.observation.output",
		"gen_ai.output.messages",
		"gen_ai.completion",
		"output.value",
		"ai.response.text",
		"ai.response.object",
		"ai.response.toolCalls",
		"gen_ai.tool.call.result",
	);
	if (value !== undefined) return parseMaybeJson(value);
	return attrs.indexed("gen_ai.completion");
}

function resolveMetadata(
	attrs: Attributes,
	key: string,
): Record<string, unknown> | undefined {
	const whole = asRecord(attrs.get(key));
	const flattened = attrs.withPrefix(`${key}.`);
	if (!whole && !flattened) return undefined;
	return { ...whole, ...flattened };
}

function exceptionMessage(span: OtlpSpan): string | undefined {
	for (const event of span.events ?? []) {
		if (event.name !== "exception") continue;
		const attrs = keyValuesToObject(event.attributes);
		const message = asString(attrs["exception.message"]);
		const type = asString(attrs["exception.type"]);
		if (message || type) return [type, message].filter(Boolean).join(": ");
	}
	return undefined;
}

function parseSpan(
	span: OtlpSpan,
	resource: Record<string, unknown>,
	scope: { name?: string; version?: string } | undefined,
): ParsedSpan | { reason: string } {
	const traceId = normalizeId(span.traceId, 16);
	const id = normalizeId(span.spanId, 8);
	if (!traceId) return { reason: "missing or invalid traceId" };
	if (!id) return { reason: "missing or invalid spanId" };
	const startTime = nanosToIso(span.startTimeUnixNano);
	if (!startTime) return { reason: "missing startTimeUnixNano" };

	const attrs = new Attributes(keyValuesToObject(span.attributes));
	const parentObservationId = normalizeId(span.parentSpanId, 8);
	const asRoot = attrs.get("langfuse.internal.as_root") === true;
	const isRoot = !parentObservationId || asRoot;

	const environment =
		asString(
			attrs.get("langfuse.environment") ??
				resource["langfuse.environment"] ??
				resource["deployment.environment.name"] ??
				resource["deployment.environment"],
		) ?? "default";
	const release = asString(
		attrs.get("langfuse.release") ?? resource["langfuse.release"],
	);
	const version = asString(attrs.get("langfuse.version"));

	const operation = asString(attrs.get("gen_ai.operation.name"));
	const aggregate =
		operation !== undefined && AGGREGATE_OPERATIONS.has(operation);
	const model = aggregate
		? undefined
		: asString(
				attrs.get(
					"langfuse.observation.model.name",
					"gen_ai.response.model",
					"gen_ai.request.model",
					"ai.model.id",
					"llm.model_name",
				),
			);
	const usageDetails = aggregate ? undefined : resolveUsage(attrs);
	const costDetails = aggregate
		? undefined
		: (toUsage(attrs.get("langfuse.observation.cost_details")) ??
			(() => {
				const total = asNumber(attrs.get("gen_ai.usage.cost"));
				return total === undefined ? undefined : { total };
			})());

	const explicitLevel = asString(
		attrs.get("langfuse.observation.level"),
	)?.toUpperCase();
	const statusCode = String(span.status?.code ?? "");
	const isError = statusCode === "2" || statusCode === "STATUS_CODE_ERROR";
	const level: Level =
		explicitLevel && (LEVELS as readonly string[]).includes(explicitLevel)
			? (explicitLevel as Level)
			: isError
				? "ERROR"
				: "DEFAULT";
	const statusMessage =
		asString(attrs.get("langfuse.observation.status_message")) ??
		(span.status?.message || undefined) ??
		(isError ? exceptionMessage(span) : undefined);

	const input = withTools(resolveInput(attrs), resolveTools(attrs));
	const output = resolveOutput(attrs);
	const observationMetadata = resolveMetadata(
		attrs,
		"langfuse.observation.metadata",
	);
	const modelParameters = resolveModelParameters(attrs);
	const type = resolveType(
		attrs,
		operation,
		model !== undefined,
		usageDetails !== undefined,
	);

	const explicit: TraceUpdate["explicit"] = {
		name: asString(attrs.get("langfuse.trace.name")),
		userId: asString(attrs.get("user.id", "langfuse.user.id")),
		sessionId: asString(attrs.get("session.id", "langfuse.session.id")),
		tags: toTags(attrs.get("langfuse.trace.tags")),
		metadata: resolveMetadata(attrs, "langfuse.trace.metadata"),
		input: (() => {
			const v = attrs.get("langfuse.trace.input");
			return v === undefined ? undefined : parseMaybeJson(v);
		})(),
		output: (() => {
			const v = attrs.get("langfuse.trace.output");
			return v === undefined ? undefined : parseMaybeJson(v);
		})(),
		release,
		version,
	};
	for (const key of Object.keys(explicit) as (keyof typeof explicit)[]) {
		if (explicit[key] === undefined) delete explicit[key];
	}

	const promptVersion = asNumber(
		attrs.get("langfuse.observation.prompt.version"),
	);
	const firstChunkSeconds = asNumber(
		attrs.get("gen_ai.client.operation.time_to_first_chunk"),
	);
	const completionStartTime =
		toIso(attrs.get("langfuse.observation.completion_start_time")) ??
		(firstChunkSeconds === undefined
			? null
			: new Date(
					Date.parse(startTime) + firstChunkSeconds * 1000,
				).toISOString());
	const promptName = asString(attrs.get("langfuse.observation.prompt.name"));

	const extraAttributes = attrs.unused();
	const metadata: Record<string, unknown> = { ...observationMetadata };
	if (Object.keys(extraAttributes).length)
		metadata.attributes = extraAttributes;
	if (Object.keys(resource).length) metadata.resourceAttributes = resource;
	if (scope?.name)
		metadata.scope = { name: scope.name, version: scope.version };

	return {
		observation: {
			id,
			traceId,
			parentObservationId: asRoot ? null : parentObservationId,
			type,
			name: span.name || type.toLowerCase(),
			environment,
			startTime,
			endTime: nanosToIso(span.endTimeUnixNano),
			completionStartTime,
			level,
			statusMessage: statusMessage ?? null,
			version: version ?? null,
			model: model ?? null,
			modelParameters: modelParameters ?? null,
			input: input ?? null,
			output: output ?? null,
			metadata: Object.keys(metadata).length ? metadata : null,
			usageDetails: usageDetails ?? null,
			costDetails: costDetails ?? null,
			promptName: promptName ?? null,
			promptVersion: promptVersion ?? null,
		},
		trace: {
			traceId,
			environment,
			explicit,
			fallback: isRoot
				? {
						name: span.name || undefined,
						input: input ?? undefined,
						output: output ?? undefined,
					}
				: {},
		},
	};
}

/** Converts an OTLP/JSON export request into observations and trace updates. */
export function parseOtlpExport(body: unknown): ParseResult {
	const result: ParseResult = { spans: [], rejected: [] };
	const request = body as OtlpExportRequest;
	if (
		!request ||
		typeof request !== "object" ||
		!Array.isArray(request.resourceSpans)
	) {
		return result;
	}
	for (const resourceSpans of request.resourceSpans) {
		const resource = keyValuesToObject(resourceSpans?.resource?.attributes);
		for (const scopeSpans of resourceSpans?.scopeSpans ?? []) {
			for (const span of scopeSpans?.spans ?? []) {
				const parsed = parseSpan(span, resource, scopeSpans.scope);
				if ("reason" in parsed) {
					result.rejected.push({
						spanId: typeof span?.spanId === "string" ? span.spanId : null,
						reason: parsed.reason,
					});
				} else {
					result.spans.push(parsed);
				}
			}
		}
	}
	return result;
}
