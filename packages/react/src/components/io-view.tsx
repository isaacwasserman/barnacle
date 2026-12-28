import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
	type ChatMessage,
	type MessagePart,
	type ToolDefinition,
	extractMessages,
	extractTools,
	pairToolResults,
} from "../lib/messages.js";
import { cn } from "../lib/utils.js";
import { CopyButton } from "../ui/copy-button.js";
import { Disclosure } from "../ui/disclosure.js";
import { Icon } from "../ui/icon.js";
import { SegmentedTabs } from "../ui/segmented-tabs.js";
import { AliasText } from "./alias.js";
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
	const box = useRef<HTMLDivElement>(null);
	const line = useRef<HTMLSpanElement>(null);
	const [stacked, setStacked] = useState(false);
	const argCount = args?.length ?? 0;
	useLayoutEffect(() => {
		const outer = box.current;
		const probe = line.current;
		if (!outer || !probe || !argCount) return;
		const fit = () => setStacked(probe.offsetWidth > outer.clientWidth);
		fit();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(fit);
		observer.observe(outer);
		return () => observer.disconnect();
	}, [argCount]);

	const name = <span className="text-volume">{call.name}</span>;
	const value = (v: unknown) => (
		<span className="text-ink">
			<AliasText text={preview(v)} />
		</span>
	);
	const inline = (
		<>
			{name}
			<span className="text-dim">(</span>
			{args ? (
				args.map(([key, v], i) => (
					<span key={key}>
						{i > 0 ? <span className="text-dim">, </span> : null}
						<span className="text-dim">{key}: </span>
						{value(v)}
					</span>
				))
			) : call.args === undefined || call.args === null ? null : (
				<span className="text-ink">{preview(call.args)}</span>
			)}
			<span className="text-dim">)</span>
		</>
	);
	return (
		<div className="flex min-w-0 flex-col border border-line">
			<div className="px-2.5 py-1.5">
				<div ref={box} className="relative font-mono text-data break-words">
					{/* Measures the one-line form; when it is wider than the box, each argument gets its own line. */}
					<span
						aria-hidden="true"
						className="pointer-events-none invisible absolute inset-0 overflow-hidden"
					>
						<span ref={line} className="whitespace-nowrap">
							{inline}
						</span>
					</span>
					{stacked && args ? (
						<>
							<div>
								{name}
								<span className="text-dim">(</span>
							</div>
							{args.map(([key, v], i) => (
								<div key={key} className="pl-[2ch]">
									<span className="text-dim">{key}: </span>
									{value(v)}
									{i < args.length - 1 ? (
										<span className="text-dim">,</span>
									) : null}
								</div>
							))}
							<div className="text-dim">)</div>
						</>
					) : (
						inline
					)}
				</div>
			</div>
			{result ? <ToolResult result={result} /> : null}
		</div>
	);
}

/** The output well under a tool call: text, or JSON that opens from one line. */
function ToolResult({
	result,
}: { result: Extract<MessagePart, { kind: "result" }> }) {
	const { value, error } = result;
	const [open, setOpen] = useState(false);
	const json = value !== null && typeof value === "object";
	return (
		<div className="min-w-0 border-t border-line bg-glass px-2.5 py-1.5 text-data">
			{json && open ? (
				<JsonView value={value} className="min-w-0" />
			) : json ? (
				<Disclosure
					open={false}
					onClick={() => setOpen(true)}
					className="w-full"
				>
					<span className="truncate font-mono">{JSON.stringify(value)}</span>
				</Disclosure>
			) : (
				<div
					className={cn(
						"break-words whitespace-pre-wrap",
						error ? "text-error" : "text-ink",
					)}
				>
					{value === undefined || value === "" ? (
						<span className="text-dim">No result</span>
					) : (
						<AliasText text={String(value)} />
					)}
				</div>
			)}
		</div>
	);
}

/** Shows three lines of its content, with a control to show all of it. */
function Clamp({
	children,
	className,
}: { children: ReactNode; className?: string }) {
	const box = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [clipped, setClipped] = useState(false);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el || open) return;
		const fit = () => setClipped(el.scrollHeight > el.clientHeight + 1);
		fit();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(fit);
		observer.observe(el);
		return () => observer.disconnect();
	}, [open]);
	return (
		<div className={cn("flex min-w-0 flex-col gap-1", className)}>
			<div
				ref={box}
				className={cn(
					"text-body leading-relaxed",
					!open && "max-h-[3lh] overflow-hidden",
				)}
			>
				{children}
			</div>
			{clipped || open ? (
				<button
					type="button"
					onClick={() => setOpen(!open)}
					aria-expanded={open}
					className="self-start text-data"
				>
					<span className="text-dim hover:text-ink">
						{open ? "Show less" : "Show more"}
					</span>
				</button>
			) : null}
		</div>
	);
}

function Reasoning({ text }: { text: string }) {
	if (!text)
		return (
			<div
				title="The provider did not send the reasoning text."
				className="border-l-2 border-line pl-3 text-body leading-relaxed text-dim"
			>
				Reasoning not shown
			</div>
		);
	return (
		<Clamp className="border-l-2 border-line pl-3 text-dim">
			<Markdown text={text} />
		</Clamp>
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
		if (part.kind === "reasoning")
			return <Reasoning key={key} text={part.text} />;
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
				<div key={key} className="flex min-w-0 flex-col border border-line">
					{part.name ? (
						<span className="px-2.5 py-1.5 font-mono text-data text-volume">
							{part.name}
						</span>
					) : null}
					<ToolResult result={part} />
				</div>
			);
		return <JsonView key={key} value={part.value} defaultDepth={1} />;
	});
}

function Tool({ tool }: { tool: ToolDefinition }) {
	const [open, setOpen] = useState(false);
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<Disclosure
				open={open}
				onClick={() => setOpen(!open)}
				className="items-baseline gap-2 text-data"
			>
				<span className="shrink-0 font-mono text-volume">{tool.name}</span>
				{tool.description ? (
					<span className={cn("min-w-0 text-dim", !open && "truncate")}>
						{tool.description}
					</span>
				) : null}
			</Disclosure>
			{open && tool.schema !== undefined ? (
				<JsonView value={tool.schema} className="min-w-0" />
			) : null}
		</div>
	);
}

function Tools({ tools }: { tools: ToolDefinition[] }) {
	const [open, setOpen] = useState(false);
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<Disclosure
				open={open}
				onClick={() => setOpen(!open)}
				className="group items-baseline gap-2 text-data"
			>
				<span className="shrink-0 text-dim group-hover:text-ink">
					{tools.length} {tools.length === 1 ? "tool" : "tools"}
				</span>
				{open ? null : (
					<span className="min-w-0 truncate font-mono text-dim">
						{tools.map((tool) => tool.name).join(", ")}
					</span>
				)}
			</Disclosure>
			{open ? (
				<div className="flex min-w-0 flex-col gap-1 pl-4.5">
					{tools.map((tool, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: tool names can repeat
						<Tool key={i} tool={tool} />
					))}
				</div>
			) : null}
		</div>
	);
}

function RoleLabel({ label, name }: { label: string; name?: string }) {
	return (
		<div className="flex min-w-0 gap-1.5 text-data text-dim">
			<span className="shrink-0">{label}</span>
			{name ? <span className="truncate text-dim">{name}</span> : null}
		</div>
	);
}

/** User turns are boxes on the right; the model and tools speak on the left. */
function Message({
	message,
	results,
}: {
	message: ChatMessage;
	results: Map<string, Extract<MessagePart, { kind: "result" }>>;
}) {
	const { role, name, parts, extra } = message;
	const body = (
		<>
			<Parts parts={parts} results={results} />
			{extra ? <JsonView value={extra} defaultDepth={0} /> : null}
		</>
	);
	if (role === "user")
		return (
			<div className="flex min-w-0 flex-col items-end gap-1 pl-[15%]">
				{name ? <RoleLabel label="User" name={name} /> : null}
				<div className="flex min-w-0 max-w-full flex-col gap-2 bg-glass-hi px-3 py-2">
					{body}
				</div>
			</div>
		);
	if (role === "system" || role === "developer")
		return (
			<div className="flex min-w-0 flex-col gap-1">
				<RoleLabel label="System prompt" name={name} />
				<Clamp className="text-ink">
					<div className="flex flex-col gap-2">{body}</div>
				</Clamp>
			</div>
		);
	return (
		<div className="flex min-w-0 flex-col gap-2">
			{role !== "assistant" || name ? (
				<RoleLabel
					label={role.charAt(0).toUpperCase() + role.slice(1)}
					name={name}
				/>
			) : null}
			{body}
		</div>
	);
}

function Messages({
	messages,
	tools,
}: { messages: ChatMessage[]; tools: ToolDefinition[] | null }) {
	const { results, visible } = pairToolResults(messages);
	const [showAll, setShowAll] = useState(false);
	const hidden =
		!showAll && visible.length > FOLD_KEEP + 1 ? visible.length - FOLD_KEEP : 0;
	return (
		<div className="flex flex-col gap-4">
			{tools ? <Tools tools={tools} /> : null}
			{hidden ? (
				<div className="border-y border-dashed border-line">
					<Disclosure
						onClick={() => setShowAll(true)}
						className="group w-full gap-2 py-2 text-data"
					>
						<span className="text-dim group-hover:text-ink">
							Show {hidden} earlier messages
						</span>
					</Disclosure>
				</div>
			) : null}
			{visible.slice(hidden).map((message, index) => (
				<Message
					// biome-ignore lint/suspicious/noArrayIndexKey: messages have no stable id
					key={hidden + index}
					message={message}
					results={results}
				/>
			))}
		</div>
	);
}

/** Shows an input, output, or metadata value: chat messages, text, or a JSON tree. */
export function IoView({
	label,
	value,
	emptyText = "No data",
}: { label: string; value: unknown; emptyText?: string }) {
	const messages = extractMessages(value);
	const tools = messages && extractTools(value);
	const [mode, setMode] = useState<"pretty" | "json">("pretty");
	const [open, setOpen] = useState(true);
	const empty =
		value === null ||
		value === undefined ||
		(typeof value === "string" && !value);
	return (
		<section className="flex flex-col gap-2 py-3.5">
			<div className="flex items-center justify-between gap-2">
				<h4 className="text-data text-dim">
					<Disclosure open={open} onClick={() => setOpen(!open)}>
						{label}
					</Disclosure>
				</h4>
				{empty ? null : (
					<div className="flex items-center gap-1">
						{open && typeof value === "object" ? (
							<SegmentedTabs
								value={mode}
								onChange={setMode}
								options={[
									{
										value: "pretty",
										label: <Icon name="text" />,
										title: "Pretty",
									},
									{
										value: "json",
										label: <Icon name="braces" />,
										title: "JSON",
									},
								]}
							/>
						) : null}
						<CopyButton value={value} />
					</div>
				)}
			</div>
			<div hidden={!open}>
				{empty ? (
					<div className="text-body text-dim">{emptyText}</div>
				) : typeof value === "string" ? (
					<Markdown text={value} />
				) : mode === "json" ? (
					<pre className="overflow-x-auto text-data text-ink">
						{JSON.stringify(value, null, 2)}
					</pre>
				) : messages ? (
					<Messages messages={messages} tools={tools} />
				) : (
					<JsonView value={value} />
				)}
			</div>
		</section>
	);
}
