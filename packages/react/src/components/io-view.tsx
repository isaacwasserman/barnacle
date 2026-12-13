import { useState } from "react";
import {
	type ChatMessage,
	type MessagePart,
	extractMessages,
	pairToolResults,
} from "../lib/messages.js";
import { cn } from "../lib/utils.js";
import { Button } from "../ui/button.js";
import { SegmentedTabs } from "../ui/tabs.js";
import { AliasText } from "./alias.js";
import { Glyph } from "./glyph.js";
import { JsonView } from "./json-view.js";
import { Markdown } from "./markdown.js";

const FOLD_KEEP = 4;

function preview(value: unknown): string {
	const text = JSON.stringify(value) ?? String(value);
	return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

function ToolCall({
	call,
	result,
}: {
	call: Extract<MessagePart, { kind: "call" }>;
	result?: Extract<MessagePart, { kind: "result" }>;
}) {
	const args =
		call.args && typeof call.args === "object" && !Array.isArray(call.args)
			? Object.entries(call.args)
			: null;
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<div className="font-mono text-[13px] leading-relaxed break-words">
				<span className="text-volume">{call.name}</span>
				<span className="text-dim">(</span>
				{args ? (
					args.map(([key, value], i) => (
						<span key={key}>
							{i > 0 ? <span className="text-dim">, </span> : null}
							<span className="text-dim">{key}: </span>
							<span className="text-ink-soft">
								<AliasText text={preview(value)} />
							</span>
						</span>
					))
				) : call.args === undefined || call.args === null ? null : (
					<span className="text-ink-soft">{preview(call.args)}</span>
				)}
				<span className="text-dim">)</span>
			</div>
			{result ? <ToolResult result={result} /> : null}
		</div>
	);
}

function ToolResult({
	result,
}: { result: Extract<MessagePart, { kind: "result" }> }) {
	const { value, error } = result;
	const [open, setOpen] = useState(false);
	return (
		<div className="flex min-w-0 gap-2 border-l-2 border-line pl-3">
			{value !== null && typeof value === "object" ? (
				open ? (
					<JsonView value={value} className="min-w-0 flex-1 -ml-4" />
				) : (
					<button
						type="button"
						onClick={() => setOpen(true)}
						aria-expanded={false}
						className="flex min-w-0 items-center gap-1 text-left font-mono text-[13px] leading-relaxed text-ink-soft hover:text-ink"
					>
						<Glyph
							name="right"
							size={1.5}
							className="w-2.5 shrink-0 text-dim"
						/>
						<span className="truncate">{JSON.stringify(value)}</span>
					</button>
				)
			) : (
				<div
					className={cn(
						"min-w-0 text-[13px] leading-relaxed break-words whitespace-pre-wrap",
						error ? "text-error" : "text-ink-soft",
					)}
				>
					{value === undefined || value === "" ? (
						"No result"
					) : (
						<AliasText text={String(value)} />
					)}
				</div>
			)}
		</div>
	);
}

function Parts({
	parts,
	results,
}: {
	parts: MessagePart[];
	results: Map<string, Extract<MessagePart, { kind: "result" }>>;
}) {
	return parts.map((part, i) => {
		const key = i;
		if (part.kind === "text") return <Markdown key={key} text={part.text} />;
		if (part.kind === "call")
			return (
				<ToolCall
					key={key}
					call={part}
					result={part.id ? results.get(part.id) : undefined}
				/>
			);
		if (part.kind === "result")
			return (
				<div key={key} className="flex flex-col gap-1">
					{part.name ? (
						<span className="font-mono text-[13px] text-volume">
							{part.name}
						</span>
					) : null}
					<ToolResult result={part} />
				</div>
			);
		return <JsonView key={key} value={part.value} defaultDepth={1} />;
	});
}

function Messages({ messages }: { messages: ChatMessage[] }) {
	const { results, visible } = pairToolResults(messages);
	const [showAll, setShowAll] = useState(false);
	const hidden =
		!showAll && visible.length > FOLD_KEEP + 1 ? visible.length - FOLD_KEEP : 0;
	return (
		<div className="@container flex flex-col">
			{hidden ? (
				<button
					type="button"
					onClick={() => setShowAll(true)}
					className="flex items-center gap-2 border-y border-dashed border-line py-2 text-left text-[13px] text-dim hover:text-ink"
				>
					<Glyph name="right" size={1.5} className="w-2.5" />
					{hidden} earlier messages
				</button>
			) : null}
			{visible.slice(hidden).map((message, index) => {
				const { role, name, parts, extra } = message;
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: messages have no stable id
						key={hidden + index}
						className="grid grid-cols-1 gap-1 py-1.5 @md:grid-cols-[84px_minmax(0,1fr)] @md:gap-3"
					>
						<div className="flex gap-2 pt-0.5 text-[13px] text-dim @md:flex-col @md:gap-0">
							{role.charAt(0).toUpperCase() + role.slice(1)}
							{name ? (
								<span className="truncate text-faint">{name}</span>
							) : null}
						</div>
						<div
							className={cn(
								"flex min-w-0 flex-col gap-2",
								role === "assistant" && "bg-raise px-3 py-2",
							)}
						>
							<Parts parts={parts} results={results} />
							{extra ? <JsonView value={extra} defaultDepth={0} /> : null}
						</div>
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
			aria-label={copied ? "Copied" : "Copy"}
			onClick={() => {
				const text =
					typeof value === "string" ? value : JSON.stringify(value, null, 2);
				navigator.clipboard?.writeText(text).then(() => {
					setCopied(true);
					setTimeout(() => setCopied(false), 1200);
				});
			}}
		>
			<Glyph name={copied ? "check" : "copy"} />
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
		<section className="flex flex-col gap-2 py-3.5">
			<div className="flex items-center justify-between gap-2">
				<h4 className="text-[13px] text-dim">{label}</h4>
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
			<div>
				{empty ? (
					<div className="text-sm text-faint">{emptyText}</div>
				) : typeof value === "string" ? (
					<Markdown text={value} />
				) : mode === "json" ? (
					<pre className="overflow-x-auto text-[13px] leading-relaxed text-ink-soft">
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
