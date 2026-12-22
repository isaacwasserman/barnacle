import { type CSSProperties, type ReactNode, useState } from "react";
import { errorMessage } from "../../lib/api.js";
import { formatClock, formatCost, formatDateTime } from "../../lib/format.js";
import { cn } from "../../lib/utils.js";
import { KeyIcon } from "../icons.js";
import { Led } from "../led.js";
import { Module } from "../module.js";
import {
	ColumnResizer,
	Counter,
	Screen,
	SignalState,
	Transport,
	rowAction,
} from "../parts.js";
import { PushButton } from "../switch.js";

export type ListColumn<T, S extends string = string> = {
	key: string;
	label: string;
	/** The sort key that a click on the label selects. */
	sort?: S;
	/** The width in px from the sm breakpoint up. A column without one takes the rest. */
	width?: number;
	end?: boolean;
	/** Hidden below the sm breakpoint. */
	wide?: boolean;
	cell: (row: T) => ReactNode;
	className?: (row: T) => string | false | null | undefined;
	title?: (row: T) => string | undefined;
};

export type ListSort<S extends string> = {
	value: S;
	order: "asc" | "desc";
	onChange: (column: S) => void;
};

type AnyColumn = ListColumn<never, string>;

const COLUMN_MIN = 64;
const COLUMN_MAX = 480;
const FLEX_MIN = 360;
const LIST_MIN = 1080;
const LAMP_WIDTH = 28;

/** A column with the clock time of each row. */
export function timeColumn<T, S extends string = string>(
	column: { key: string; label: string; sort?: S },
	time: (row: T) => string | null | undefined,
): ListColumn<T, S> {
	return {
		...column,
		width: 112,
		className: () => "whitespace-nowrap tabular-nums",
		title: (row) => formatDateTime(time(row)),
		cell: (row) => formatClock(time(row)),
	};
}

/** A column with the cost of each row. */
export function costColumn<T, S extends string = string>(
	cost: (row: T) => number | null | undefined,
	sort?: S,
): ListColumn<T, S> {
	return {
		key: "cost",
		label: "Cost",
		sort,
		width: 112,
		end: true,
		wide: true,
		className: (row) => (cost(row) ? "hw-cost" : "hw-glass-dim"),
		cell: (row) => formatCost(cost(row)),
	};
}

/** The content of a row's main cell: a name, with a detail line below it. */
export function MainCell({
	name,
	title,
	detail,
	detailTitle,
	extra,
}: {
	name: ReactNode;
	title?: string;
	detail?: ReactNode;
	detailTitle?: string;
	/** Shown after the name, such as tags. */
	extra?: ReactNode;
}) {
	return (
		<>
			<div className="flex min-w-0 items-center gap-2">
				<span className="shrink-0 truncate font-medium" title={title}>
					{name}
				</span>
				{extra}
			</div>
			<div className="hw-glass-dim mt-0.5 truncate text-xs" title={detailTitle}>
				{detail ?? "–"}
			</div>
		</>
	);
}

/** The filter panel of a list page: its controls, then the number of results. */
export function ListFilters({
	total,
	action,
	children,
}: {
	total?: number;
	/** A key that joins the results counter, such as an export key. */
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Module bodyClassName="pt-3.5">
			<div className="flex flex-wrap items-center gap-x-8 gap-y-4 pr-4">
				{children}
				{total === undefined ? null : (
					<Counter value={total} caption="Found" action={action} stacked />
				)}
			</div>
		</Module>
	);
}

/**
 * The list panel of a list page: column labels engraved on the panel, a lamp
 * for each row, the rows on a screen, and the pager.
 */
export function ListPanel<T, S extends string = string>({
	id,
	columns,
	rows,
	rowKey,
	onOpen,
	lamp,
	sort,
	loading,
	loaded,
	error,
	onRetry,
	empty,
	page,
	cursor,
	rowData,
}: {
	/** Names the stored column widths. */
	id: string;
	columns: ListColumn<T, S>[];
	rows: T[];
	rowKey: (row: T) => string;
	onOpen: (row: T) => void;
	lamp?: (row: T) => "red" | "amber" | null;
	sort?: ListSort<S>;
	loading: boolean;
	loaded: boolean;
	error?: unknown;
	onRetry: () => void;
	empty: { title: string; message: ReactNode };
	page?: {
		total: number;
		limit: number;
		offset: number;
		onChange: (offset: number) => void;
	};
	/** Cursor paging, for a list without a total: each key is off when it has nowhere to go. */
	cursor?: { onNewest?: () => void; onOlder?: () => void };
	rowData?: (row: T) => Record<`data-${string}`, string>;
}) {
	const widths = useColumnWidths(id, columns as AnyColumn[]);
	return (
		<Module bodyClassName="pt-3.5 pr-3 pb-3 pl-0">
			{error ? (
				<SignalState state="error" title="No signal" onRetry={onRetry}>
					{errorMessage(error)}
				</SignalState>
			) : (
				<div className="overflow-x-auto">
					<div
						className="grid grid-cols-[28px_minmax(0,1fr)] sm:min-w-(--list-min)"
						style={
							{
								"--list-min": `${Math.max(LIST_MIN, widths.total + FLEX_MIN + LAMP_WIDTH)}px`,
							} as CSSProperties
						}
					>
						<span />
						<ColumnLabels
							columns={columns as AnyColumn[]}
							widths={widths}
							sort={sort as ListSort<string> | undefined}
						/>
						<div className="hw-row-lamps" aria-hidden="true">
							{rows.map((row) => {
								const color = lamp?.(row) ?? null;
								return (
									<span key={rowKey(row)}>
										<Led on={!!color} color={color ?? "amber"} size={7} />
									</span>
								);
							})}
						</div>
						<Screen>
							<table
								className={cn(
									"w-full table-fixed text-sm",
									loading && "opacity-60",
								)}
							>
								<Columns columns={columns as AnyColumn[]} widths={widths} />
								<thead className="sr-only">
									<tr>
										{columns.map((c) => (
											<th
												key={c.key}
												className={cn(c.wide && "max-sm:hidden")}
												aria-sort={
													sort && c.sort === sort.value
														? sort.order === "asc"
															? "ascending"
															: "descending"
														: undefined
												}
											>
												{c.label}
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{rows.map((row) => (
										<tr
											key={rowKey(row)}
											className="hw-row hw-list-row hw-glass-line border-b"
											{...rowData?.(row)}
											{...rowAction(() => onOpen(row))}
										>
											{columns.map((c) => (
												<td
													key={c.key}
													className={cn(
														"overflow-hidden px-3",
														!c.width && "max-sm:w-full max-sm:max-w-0",
														c.end && "text-right whitespace-nowrap",
														c.wide && "max-sm:hidden",
														c.className?.(row),
													)}
													title={c.title?.(row)}
												>
													{c.cell(row)}
												</td>
											))}
										</tr>
									))}
								</tbody>
							</table>
							{loaded && !rows.length ? (
								<SignalState state="empty" title={empty.title} surface="glass">
									{empty.message}
								</SignalState>
							) : null}
						</Screen>
					</div>
				</div>
			)}
			{page ? (
				<div className="mt-4 pl-7">
					<Transport {...page} />
				</div>
			) : cursor?.onNewest || cursor?.onOlder ? (
				<nav
					aria-label="Pages"
					className="hw-transport mt-4 flex justify-end gap-2 pl-7"
				>
					<PushButton disabled={!cursor.onNewest} onClick={cursor.onNewest}>
						Newest
					</PushButton>
					<PushButton disabled={!cursor.onOlder} onClick={cursor.onOlder}>
						Older
					</PushButton>
				</nav>
			) : null}
		</Module>
	);
}

function readWidths(key: string): Record<string, number> {
	try {
		const stored = JSON.parse(localStorage.getItem(key) ?? "{}");
		return stored && typeof stored === "object" ? stored : {};
	} catch {
		return {};
	}
}

/** The column widths the user set, kept in localStorage. */
function useColumnWidths(id: string, columns: AnyColumn[]) {
	const key = `barnacle-${id}-columns`;
	const [stored, setStored] = useState<Record<string, number>>(() =>
		typeof window === "undefined" ? {} : readWidths(key),
	);
	const save = (next: Record<string, number>) => {
		setStored(next);
		try {
			localStorage.setItem(key, JSON.stringify(next));
		} catch {}
	};
	const widthOf = (c: AnyColumn) => stored[c.key] ?? c.width ?? 0;
	return {
		widthOf,
		total: columns.reduce((sum, c) => sum + widthOf(c), 0),
		set: (column: string, width: number) =>
			setStored((s) => ({ ...s, [column]: width })),
		commit: (column: string, width: number) =>
			save({ ...stored, [column]: width }),
		reset: (column: string) => {
			const { [column]: _, ...rest } = stored;
			save(rest);
		},
	};
}
type ColumnWidths = ReturnType<typeof useColumnWidths>;

function Columns({
	columns,
	widths,
}: {
	columns: AnyColumn[];
	widths: ColumnWidths;
}) {
	return (
		<colgroup>
			{columns.map((c) => (
				<col
					key={c.key}
					className={cn(
						c.width && "sm:w-(--col-w)",
						c.width && !c.wide && "w-24",
						c.wide && "max-sm:hidden",
					)}
					style={
						c.width
							? ({ "--col-w": `${widths.widthOf(c)}px` } as CSSProperties)
							: undefined
					}
				/>
			))}
		</colgroup>
	);
}

/** The column labels, engraved on the panel. A label with a sort key sorts the list. */
function ColumnLabels({
	columns,
	widths,
	sort,
}: {
	columns: AnyColumn[];
	widths: ColumnWidths;
	sort?: ListSort<string>;
}) {
	let right = 0;
	const edges = [...columns].reverse().flatMap((c) => {
		if (!c.width) return [];
		right += widths.widthOf(c);
		return [{ column: c, right }];
	});
	return (
		<div className="relative">
			<table role="presentation" className="w-full table-fixed">
				<Columns columns={columns} widths={widths} />
				<tbody>
					<tr>
						{columns.map((c) => {
							const active = !!sort && c.sort === sort.value;
							return (
								<td
									key={c.key}
									className={cn("hw-col-label", c.wide && "max-sm:hidden")}
									data-align={c.end ? "end" : undefined}
									data-sorted={active ? "" : undefined}
								>
									{sort && c.sort ? (
										<button
											type="button"
											aria-label={`Sort by ${c.label.toLowerCase()}${active ? `, ${sort.order === "asc" ? "ascending" : "descending"}` : ""}`}
											onClick={() => sort.onChange(c.sort as string)}
										>
											<Led on={active} color="blue" size={5} />
											{c.label}
											{active ? (
												<KeyIcon
													name={sort.order === "asc" ? "asc" : "desc"}
													size={8}
												/>
											) : null}
										</button>
									) : (
										c.label
									)}
								</td>
							);
						})}
					</tr>
				</tbody>
			</table>
			<div className="contents max-sm:hidden">
				{edges.map(({ column, right }) => (
					<ColumnResizer
						key={column.key}
						label={`${column.label} column width`}
						edge="start"
						width={widths.widthOf(column)}
						min={COLUMN_MIN}
						max={COLUMN_MAX}
						onChange={(w) => widths.set(column.key, w)}
						onCommit={(w) => widths.commit(column.key, w)}
						onReset={() => widths.reset(column.key)}
						style={{ right: right - 4, top: -6, bottom: 10 }}
					/>
				))}
			</div>
		</div>
	);
}
