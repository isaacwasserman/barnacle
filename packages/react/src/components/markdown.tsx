import type { ReactNode } from "react";
import { AliasText } from "./alias.js";

type Block =
	| { kind: "code"; text: string }
	| { kind: "list"; ordered: boolean; items: string[] }
	| { kind: "heading"; text: string }
	| { kind: "paragraph"; text: string };

const FENCE = /^\s*```/;
const ITEM = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;

/** Splits text into the few Markdown blocks that LLM messages use most. */
export function parseBlocks(text: string): Block[] {
	const blocks: Block[] = [];
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	let paragraph: string[] = [];
	const flush = () => {
		if (paragraph.length)
			blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
		paragraph = [];
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] as string;
		if (FENCE.test(line)) {
			flush();
			const code: string[] = [];
			for (i++; i < lines.length && !FENCE.test(lines[i] as string); i++)
				code.push(lines[i] as string);
			blocks.push({ kind: "code", text: code.join("\n") });
			continue;
		}
		const item = ITEM.exec(line);
		if (item) {
			flush();
			const ordered = !item[1];
			const last = blocks.at(-1);
			if (last?.kind === "list" && last.ordered === ordered)
				last.items.push(item[3] as string);
			else blocks.push({ kind: "list", ordered, items: [item[3] as string] });
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			flush();
			blocks.push({ kind: "heading", text: heading[1] as string });
			continue;
		}
		if (!line.trim()) {
			flush();
			continue;
		}
		const last = blocks.at(-1);
		if (!paragraph.length && last?.kind === "list" && /^\s+\S/.test(line)) {
			last.items[last.items.length - 1] += ` ${line.trim()}`;
			continue;
		}
		paragraph.push(line);
	}
	flush();
	return blocks;
}

function inline(text: string): ReactNode[] {
	return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((piece, i) => {
		if (piece.length > 2 && piece.startsWith("`"))
			return (
				// biome-ignore lint/suspicious/noArrayIndexKey: pieces have no stable id
				<code key={i} className="bg-glass px-1 font-mono text-[13px]">
					<AliasText text={piece.slice(1, -1)} />
				</code>
			);
		if (piece.length > 4 && piece.startsWith("**"))
			return (
				// biome-ignore lint/suspicious/noArrayIndexKey: pieces have no stable id
				<strong key={i} className="font-semibold">
					<AliasText text={piece.slice(2, -2)} />
				</strong>
			);
		// biome-ignore lint/suspicious/noArrayIndexKey: pieces have no stable id
		return <AliasText key={i} text={piece} />;
	});
}

/** Shows message text with code blocks, inline code, bold text, headings, and lists. */
export function Markdown({ text }: { text: string }) {
	return (
		<div className="flex min-w-0 flex-col gap-2 text-sm leading-relaxed break-words">
			{parseBlocks(text).map((block, i) => {
				const key = `${block.kind}-${i}`;
				if (block.kind === "code")
					return (
						<pre
							key={key}
							className="overflow-x-auto bg-glass px-3 py-2 font-mono text-[13px] leading-relaxed"
						>
							{block.text}
						</pre>
					);
				if (block.kind === "list") {
					const List = block.ordered ? "ol" : "ul";
					return (
						<List
							key={key}
							className={
								block.ordered
									? "list-decimal pl-5 marker:text-dim"
									: "list-disc pl-5 marker:text-dim"
							}
						>
							{block.items.map((item, j) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: items have no stable id
								<li key={j}>{inline(item)}</li>
							))}
						</List>
					);
				}
				if (block.kind === "heading")
					return (
						<p key={key} className="font-semibold">
							{inline(block.text)}
						</p>
					);
				return (
					<p key={key} className="whitespace-pre-wrap">
						{inline(block.text)}
					</p>
				);
			})}
		</div>
	);
}
