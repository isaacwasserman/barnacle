import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "../lib/utils.js";
import { Badge } from "../ui/badge.js";
import { Button } from "../ui/button.js";
import { SegmentedTabs } from "../ui/tabs.js";
import { AliasText } from "./alias.js";
import { JsonView } from "./json-view.js";

type ChatMessage = {
	role: string;
	content?: unknown;
	name?: string;
	tool_calls?: unknown;
	[key: string]: unknown;
};

function isMessage(value: unknown): value is ChatMessage {
	return (
		!!value &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		typeof (value as ChatMessage).role === "string"
	);
}

/** Finds chat messages in common LLM input and output shapes. */
export function extractMessages(value: unknown): ChatMessage[] | null {
	if (Array.isArray(value) && value.length && value.every(isMessage))
		return value;
	if (isMessage(value)) return [value];
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		if (Array.isArray(record.messages) && record.messages.every(isMessage))
			return record.messages;
		if (Array.isArray(record.choices)) {
			const messages = record.choices
				.map((c) =>
					c && typeof c === "object"
						? (c as { message?: unknown }).message
						: undefined,
				)
				.filter(isMessage);
			if (messages.length) return messages;
		}
	}
	return null;
}

function contentText(content: unknown): { text: string | null; rest: unknown } {
	if (typeof content === "string") return { text: content, rest: null };
	if (Array.isArray(content)) {
		const texts = content
			.map((part) =>
				part && typeof part === "object" && "text" in part
					? String((part as { text: unknown }).text)
					: null,
			)
			.filter((t): t is string => t !== null);
		const others = content.filter(
			(part) => !(part && typeof part === "object" && "text" in part),
		);
		return {
			text: texts.length ? texts.join("\n\n") : null,
			rest: others.length ? others : null,
		};
	}
	return { text: null, rest: content ?? null };
}

function Messages({ messages }: { messages: ChatMessage[] }) {
	return (
		<div className="flex flex-col gap-2">
			{messages.map((message, index) => {
				const { role, content, name, ...extra } = message;
				const { text, rest } = contentText(content);
				const hasExtra = Object.keys(extra).length > 0;
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: messages have no stable id
						key={index}
						className={cn(
							"flex flex-col gap-1.5 rounded-md border border-border px-3 py-2",
							role === "assistant"
								? "bg-muted/50"
								: role === "system"
									? "bg-accent/40"
									: "bg-background",
						)}
					>
						<div className="flex items-center gap-1.5">
							<Badge variant="outline" className="font-normal">
								{role}
							</Badge>
							{name ? (
								<span className="text-xs text-muted-foreground">{name}</span>
							) : null}
						</div>
						{text ? (
							<div className="text-sm break-words whitespace-pre-wrap">
								<AliasText text={text} />
							</div>
						) : null}
						{rest ? <JsonView value={rest} defaultDepth={1} /> : null}
						{hasExtra ? <JsonView value={extra} defaultDepth={1} /> : null}
					</div>
				);
			})}
		</div>
	);
}

function CopyButton({ value }: { value: unknown }) {
	const [copied, setCopied] = useState(false);
	return (
		<Button
			variant="ghost"
			size="icon"
			className="size-6"
			aria-label="Copy"
			onClick={() => {
				const text =
					typeof value === "string" ? value : JSON.stringify(value, null, 2);
				navigator.clipboard?.writeText(text).then(() => {
					setCopied(true);
					setTimeout(() => setCopied(false), 1200);
				});
			}}
		>
			{copied ? <Check /> : <Copy />}
		</Button>
	);
}

/** Shows an input, output, or metadata value: chat messages, text, or a JSON tree. */
export function IoView({
	label,
	value,
	emptyText = "No data",
}: { label: string; value: unknown; emptyText?: string }) {
	const messages = extractMessages(value);
	const [mode, setMode] = useState<"pretty" | "json">("pretty");
	const empty =
		value === null ||
		value === undefined ||
		(typeof value === "string" && !value);
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-2">
				<h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
					{label}
				</h4>
				{empty ? null : (
					<div className="flex items-center gap-1">
						{typeof value === "object" ? (
							<SegmentedTabs
								size="sm"
								value={mode}
								onChange={setMode}
								options={[
									{ value: "pretty", label: "Pretty" },
									{ value: "json", label: "JSON" },
								]}
							/>
						) : null}
						<CopyButton value={value} />
					</div>
				)}
			</div>
			<div className="rounded-md border border-border bg-background px-3 py-2">
				{empty ? (
					<div className="text-sm text-muted-foreground">{emptyText}</div>
				) : typeof value === "string" ? (
					<div className="text-sm break-words whitespace-pre-wrap">
						<AliasText text={value} />
					</div>
				) : mode === "json" ? (
					<pre className="overflow-x-auto text-xs leading-5">
						{JSON.stringify(value, null, 2)}
					</pre>
				) : messages ? (
					<Messages messages={messages} />
				) : (
					<JsonView value={value} />
				)}
			</div>
		</section>
	);
}
