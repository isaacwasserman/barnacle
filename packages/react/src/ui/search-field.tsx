import {
	type ComponentProps,
	type ReactNode,
	useEffect,
	useState,
} from "react";
import { cn } from "../lib/utils.js";
import { Button } from "./button.js";
import { Icon } from "./icon.js";
import { Label } from "./label.js";
import { Screen } from "./screen.js";

/** A text field on a glass display, with a printed caption. */
export function GlassInput({
	caption,
	captionClassName,
	className,
	children,
	...props
}: ComponentProps<"input"> & {
	caption: string;
	captionClassName?: string;
	/** Keys inside the field, after the input. */
	children?: ReactNode;
}) {
	return (
		<label
			data-slot="glass-input"
			className={cn("hw-glass flex min-w-0 items-center gap-2 px-3", className)}
		>
			<Label tone="glass" className={captionClassName}>
				{caption}
			</Label>
			<input className="hw-input h-9 min-w-0 flex-1" {...props} />
			{children}
		</label>
	);
}

/**
 * A search field on a glass display. `fields` adds a syntax key, which shows
 * the fields a query can filter on. `compact` drops the Enter key (the Return
 * key submits) and shrinks the syntax key.
 */
export function SearchField({
	value,
	onSubmit,
	placeholder,
	fields,
	compact,
}: {
	value: string;
	onSubmit: (value: string) => void;
	placeholder: string;
	fields?: { field: string; help: string }[];
	compact?: boolean;
}) {
	const [draft, setDraft] = useState(value);
	const [help, setHelp] = useState(false);
	useEffect(() => setDraft(value), [value]);
	return (
		<div
			data-slot="search-field"
			className="flex min-w-0 flex-1 basis-96 flex-col gap-2"
		>
			<form
				className="flex min-w-0 flex-wrap items-center gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit(draft.trim());
				}}
			>
				<GlassInput
					caption="Find"
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					placeholder={placeholder}
					aria-label="Search"
					className={cn("flex-1", !compact && "basis-full sm:basis-0")}
				>
					{draft ? (
						<button
							type="button"
							aria-label="Clear search"
							className="px-1 text-dim"
							onClick={() => {
								setDraft("");
								onSubmit("");
							}}
						>
							<Icon name="close" />
						</button>
					) : null}
				</GlassInput>
				{compact ? null : (
					<Button type="submit" className="flex-1 sm:flex-none">
						Enter
					</Button>
				)}
				{fields ? (
					<Button
						className={compact ? "flex-none" : "flex-1 sm:flex-none"}
						led={!compact}
						active={help}
						aria-pressed={compact ? help : undefined}
						aria-expanded={help}
						aria-label={compact ? "Search syntax" : undefined}
						onClick={() => setHelp((h) => !h)}
					>
						{compact ? "?" : "Syntax"}
					</Button>
				) : null}
			</form>
			{help && fields ? (
				<Screen bodyClassName="p-3 text-body">
					<p className="mb-3 max-w-3xl">
						Type words to search ids, names, users, and sessions. Use{" "}
						<code className="hw-glow-text">field:value</code> to filter, and
						combine terms with <code>AND</code>, <code>OR</code>,{" "}
						<code>NOT</code>, and parentheses. Click a field to add it.
					</p>
					<div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
						{fields.map((f) => (
							<button
								key={f.field}
								type="button"
								className="flex gap-2 py-0.5 text-left"
								onClick={() =>
									setDraft((d) => `${d ? `${d} ` : ""}${f.field}:`)
								}
							>
								<code className="hw-glow-text">{f.field}:</code>
								<span className="text-dim">{f.help}</span>
							</button>
						))}
					</div>
				</Screen>
			) : null}
		</div>
	);
}
