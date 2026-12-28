import type { Alias } from "@barnacle/core/client";
import {
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	createContext,
	useContext,
	useMemo,
	useState,
} from "react";
import { cn } from "../lib/utils.js";

type Aliases = { byTarget: Map<string, Alias>; pattern: RegExp | null };

const AliasContext = createContext<Aliases>({
	byTarget: new Map(),
	pattern: null,
});

/** A target matches a whole token, as on the server: not inside a longer run of these. */
const TOKEN = "[\\p{L}\\p{N}_.@-]";

const escapeRegExp = (text: string) =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Makes `aliases` available to the `AliasText` elements inside it. */
export function AliasProvider({
	aliases = [],
	children,
}: { aliases?: Alias[]; children: ReactNode }) {
	const key = aliases.map((a) => a.id).join();
	// biome-ignore lint/correctness/useExhaustiveDependencies: key captures aliases
	const value = useMemo<Aliases>(() => {
		const byTarget = new Map(aliases.map((a) => [a.target, a]));
		// Longest first, so a target that contains another target wins.
		const targets = [...byTarget.keys()].sort((a, b) => b.length - a.length);
		return {
			byTarget,
			pattern: targets.length
				? new RegExp(
						`(?<!${TOKEN})(${targets.map(escapeRegExp).join("|")})(?!${TOKEN})`,
						"u",
					)
				: null,
		};
	}, [key]);
	return (
		<AliasContext.Provider value={value}>{children}</AliasContext.Provider>
	);
}

/** Shows `text` with each alias target in it replaced by an `AliasLink`. */
export function AliasText({ text }: { text: string }) {
	const { byTarget, pattern } = useContext(AliasContext);
	if (!pattern) return text;
	// split with a capture group puts the matches at the odd indexes.
	const parts = text.split(pattern);
	if (parts.length === 1) return text;
	return parts.map((part, index) => {
		const alias = index % 2 === 1 ? byTarget.get(part) : undefined;
		return alias ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: parts have no stable id
			<AliasLink key={index} alias={alias} />
		) : (
			part
		);
	});
}

type Anchor = { left: number; top: number };

/**
 * The alias, then its target in parentheses. Hover shows the metadata; click
 * opens the URL in a new tab. It is a span, not an anchor, because it can be
 * inside a button.
 */
export function AliasLink({ alias }: { alias: Alias }) {
	const [anchor, setAnchor] = useState<Anchor | null>(null);
	const entries = Object.entries(alias.metadata ?? {});
	const open = (event: MouseEvent | KeyboardEvent) => {
		if (!alias.url) return;
		event.preventDefault();
		event.stopPropagation();
		window.open(alias.url, "_blank", "noopener,noreferrer");
	};
	return (
		<span
			className="inline"
			onMouseEnter={(event) => {
				if (!entries.length) return;
				const rect = event.currentTarget.getBoundingClientRect();
				setAnchor({ left: rect.left, top: rect.bottom });
			}}
			onMouseLeave={() => setAnchor(null)}
		>
			<span
				role={alias.url ? "link" : undefined}
				tabIndex={alias.url ? 0 : undefined}
				title={alias.url ?? undefined}
				className={cn("hw-alias", alias.url && "cursor-pointer")}
				onClick={open}
				onKeyDown={(event) => event.key === "Enter" && open(event)}
			>
				{alias.alias}
			</span>{" "}
			<span className="hw-alias-target">({alias.target})</span>
			{anchor ? (
				// pt-1 bridges the gap, so the card stays open while the pointer moves onto it.
				<span
					className="fixed z-50 block pt-1"
					style={{ left: anchor.left, top: anchor.top }}
					onClick={(event) => event.stopPropagation()}
					onKeyDown={(event) => event.stopPropagation()}
				>
					<span
						role="tooltip"
						className="hw-glass block max-w-80 px-3 py-2 text-meta"
					>
						<span className="mb-1 block font-medium">{alias.alias}</span>
						{entries.map(([key, value]) => (
							<span key={key} className="flex gap-2">
								<span className="shrink-0 text-dim">{key}</span>
								<span className="break-all">
									{typeof value === "string" ? value : JSON.stringify(value)}
								</span>
							</span>
						))}
					</span>
				</span>
			) : null}
		</span>
	);
}
