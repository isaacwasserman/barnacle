import { formatNumber } from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { Button } from "./button.js";
import { Icon } from "./icon.js";
import { Label } from "./label.js";
import { Lcd } from "./lcd.js";

function PageLcd({ value, label }: { value: string; label?: string }) {
	return (
		<Lcd
			kind="dot"
			tint="blue"
			value={value}
			cells={label ? 3 : 0}
			size={12}
			className="px-2 py-0.5"
			label={label}
		/>
	);
}

/** Pagination as transport keys with a dot-matrix page counter. */
export function Transport({
	total,
	limit,
	offset,
	onChange,
	className,
}: {
	total: number;
	limit: number;
	offset: number;
	onChange: (offset: number) => void;
	className?: string;
}) {
	const page = Math.floor(offset / limit) + 1;
	const pages = Math.max(1, Math.ceil(total / limit));
	return (
		<nav
			data-slot="transport"
			aria-label="Pages"
			className={cn(
				"hw-transport flex flex-wrap items-center justify-between gap-4",
				className,
			)}
		>
			<PageLcd
				value={
					total
						? `${formatNumber(offset + 1)}–${formatNumber(Math.min(offset + limit, total))} of ${formatNumber(total)}`
						: "No results"
				}
			/>
			<div className="flex items-center gap-2">
				<Button
					aria-label="First page"
					disabled={page <= 1}
					onClick={() => onChange(0)}
				>
					<Icon name="first" />
				</Button>
				<Button
					aria-label="Previous page"
					disabled={page <= 1}
					onClick={() => onChange(Math.max(0, offset - limit))}
				>
					<Icon name="prev" />
				</Button>
				<PageLcd value={`${page}`} label={`Page ${page} of ${pages}`} />
				<Label>of</Label>
				<PageLcd value={`${pages}`} label="Pages" />
				<Button
					aria-label="Next page"
					disabled={page >= pages}
					onClick={() => onChange(offset + limit)}
				>
					<Icon name="next" />
				</Button>
				<Button
					aria-label="Last page"
					disabled={page >= pages}
					onClick={() => onChange((pages - 1) * limit)}
				>
					<Icon name="last" />
				</Button>
			</div>
		</nav>
	);
}

/** Paging by cursor, for a list without a total. A key is off when it has nowhere to go. */
export function CursorTransport({
	onNewest,
	onOlder,
	className,
}: {
	onNewest?: () => void;
	onOlder?: () => void;
	className?: string;
}) {
	return (
		<nav
			data-slot="transport"
			aria-label="Pages"
			className={cn("hw-transport flex justify-end gap-2", className)}
		>
			<Button disabled={!onNewest} onClick={onNewest}>
				Newest
			</Button>
			<Button disabled={!onOlder} onClick={onOlder}>
				Older
			</Button>
		</nav>
	);
}
