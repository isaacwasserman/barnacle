export type MessagePart =
	| { kind: "text"; text: string }
	/** Model thinking. The text is empty when the provider keeps it hidden or encrypted. */
	| { kind: "reasoning"; text: string }
	| { kind: "call"; id?: string; name: string; args: unknown }
	| {
			kind: "result";
			id?: string;
			name?: string;
			value: unknown;
			error: boolean;
	  }
	| { kind: "data"; value: unknown };

export type ChatMessage = {
	role: string;
	name?: string;
	parts: MessagePart[];
	extra: Record<string, unknown> | null;
};

type Raw = Record<string, unknown>;

const HANDLED = new Set([
	"role",
	"name",
	"content",
	"parts",
	"tool_calls",
	"tool_call_id",
	"finish_reason",
	"reasoning",
	"reasoning_content",
]);

function isRecord(value: unknown): value is Raw {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

function isRawMessage(value: unknown): value is Raw {
	return isRecord(value) && typeof value.role === "string";
}

function parseJson(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function id(value: unknown): string | undefined {
	return typeof value === "string" || typeof value === "number"
		? String(value)
		: undefined;
}

function call(callId: unknown, name: unknown, args: unknown): MessagePart {
	return {
		kind: "call",
		id: id(callId),
		name: typeof name === "string" ? name : "tool",
		args: parseJson(args),
	};
}

function textOf(value: unknown): unknown {
	if (
		Array.isArray(value) &&
		value.length &&
		value.every((v) => isRecord(v) && typeof v.text === "string")
	)
		return value.map((v) => (v as { text: string }).text).join("\n\n");
	return value;
}

function reasoning(text: unknown): MessagePart {
	return { kind: "reasoning", text: typeof text === "string" ? text : "" };
}

function result(
	callId: unknown,
	name: unknown,
	value: unknown,
	error: boolean,
): MessagePart {
	const parsed = parseJson(textOf(value));
	return {
		kind: "result",
		id: id(callId),
		name: typeof name === "string" ? name : undefined,
		value: parsed,
		error: error || (typeof parsed === "string" && /^error\b/i.test(parsed)),
	};
}

function toPart(raw: unknown): MessagePart {
	if (typeof raw === "string") return { kind: "text", text: raw };
	if (!isRecord(raw)) return { kind: "data", value: raw };
	switch (raw.type) {
		case "reasoning":
			return reasoning(raw.text ?? raw.content ?? textOf(raw.summary));
		case "thinking":
			return reasoning(raw.thinking);
		case "redacted_thinking":
			return reasoning("");
		case "tool_call":
			return call(raw.id, raw.name, raw.arguments);
		case "tool-call":
			return call(raw.toolCallId, raw.toolName, raw.input ?? raw.args);
		case "tool_use":
			return call(raw.id, raw.name, raw.input);
		case "tool_call_response":
			return result(raw.id, raw.name, raw.response, false);
		case "tool_result":
			return result(raw.tool_use_id, undefined, raw.content, !!raw.is_error);
		case "tool-result": {
			const output = raw.output ?? raw.result;
			const wrapped = isRecord(output) && "type" in output && "value" in output;
			return result(
				raw.toolCallId,
				raw.toolName,
				wrapped ? output.value : output,
				wrapped && String(output.type).startsWith("error"),
			);
		}
	}
	const text = raw.text ?? (raw.type === "text" ? raw.content : undefined);
	if (typeof text === "string") return { kind: "text", text };
	return { kind: "data", value: raw };
}

function normalize(raw: Raw): ChatMessage {
	const role = raw.role as string;
	let parts: MessagePart[] = [];
	const { content } = raw;
	const thought = raw.reasoning_content ?? raw.reasoning;
	if (typeof thought === "string") parts.push(reasoning(thought));
	if (typeof content === "string") {
		if (content) parts.push({ kind: "text", text: content });
	} else if (Array.isArray(content)) parts.push(...content.map(toPart));
	else if (content !== undefined && content !== null)
		parts.push({ kind: "data", value: content });
	if (Array.isArray(raw.parts)) parts.push(...raw.parts.map(toPart));
	if (Array.isArray(raw.tool_calls))
		for (const c of raw.tool_calls) {
			if (!isRecord(c)) continue;
			const fn = isRecord(c.function) ? c.function : c;
			parts.push(call(c.id, fn.name, fn.arguments ?? fn.args));
		}
	if (role === "tool" && raw.tool_call_id !== undefined) {
		const text = parts
			.map((p) => (p.kind === "text" ? p.text : ""))
			.join("\n\n");
		parts = [result(raw.tool_call_id, raw.name, text, false)];
	}
	const extra = Object.fromEntries(
		Object.entries(raw).filter(([key]) => !HANDLED.has(key)),
	);
	return {
		role,
		name: typeof raw.name === "string" ? raw.name : undefined,
		parts,
		extra: Object.keys(extra).length ? extra : null,
	};
}

/**
 * Finds chat messages in common LLM input and output shapes (OpenTelemetry
 * GenAI, OpenAI, Anthropic, and AI SDK) and puts them in one form.
 */
export function extractMessages(value: unknown): ChatMessage[] | null {
	let list: unknown[] | null = null;
	if (Array.isArray(value) && value.length && value.every(isRawMessage))
		list = value;
	else if (isRawMessage(value)) list = [value];
	else if (isRecord(value)) {
		if (
			Array.isArray(value.messages) &&
			value.messages.length &&
			value.messages.every(isRawMessage)
		)
			list = value.messages;
		else if (Array.isArray(value.choices)) {
			const found = value.choices
				.map((c) => (isRecord(c) ? c.message : undefined))
				.filter(isRawMessage);
			if (found.length) list = found;
		}
	}
	return list ? (list as Raw[]).map(normalize) : null;
}

/**
 * Moves each tool result under the call with the same id. Returns the results
 * by call id and the messages that still have content.
 */
export function pairToolResults(messages: ChatMessage[]) {
	const callIds = new Set<string>();
	for (const m of messages)
		for (const p of m.parts) if (p.kind === "call" && p.id) callIds.add(p.id);
	const results = new Map<string, Extract<MessagePart, { kind: "result" }>>();
	const visible: ChatMessage[] = [];
	for (const m of messages) {
		const parts = m.parts.filter((p) => {
			if (p.kind !== "result" || !p.id || !callIds.has(p.id)) return true;
			results.set(p.id, p);
			return false;
		});
		if (parts.length || m.extra) visible.push({ ...m, parts });
	}
	return { results, visible };
}

export type ToolDefinition = {
	name: string;
	description?: string;
	schema?: unknown;
};

/**
 * Reads the `tools` of a `{ messages, tools }` input in the OpenTelemetry
 * GenAI, OpenAI, Anthropic, and AI SDK shapes.
 */
export function extractTools(value: unknown): ToolDefinition[] | null {
	if (!isRecord(value) || !Array.isArray(value.tools)) return null;
	const tools = value.tools.filter(isRecord).map((raw) => {
		const tool = isRecord(raw.function) ? raw.function : raw;
		return {
			name: typeof tool.name === "string" ? tool.name : "tool",
			description:
				typeof tool.description === "string" ? tool.description : undefined,
			schema: tool.parameters ?? tool.input_schema ?? tool.inputSchema,
		};
	});
	return tools.length ? tools : null;
}
