import { useState } from "react";
import { cn } from "../lib/utils.js";
import { SegmentedTabs } from "../ui/tabs.js";

export type BarDatum = { label: string; value: number };

/**
 * A single-series column chart. Each column has a hover tooltip and a full
 * height hit target. A table view shows the same values.
 */
export function BarChart({
	title,
	data,
	format,
	height = 160,
}: {
	title: string;
	data: BarDatum[];
	format: (value: number) => string;
	height?: number;
}) {
	const [view, setView] = useState<"chart" | "table">("chart");
	const [hover, setHover] = useState<number | null>(null);
	const max = Math.max(0, ...data.map((d) => d.value));
	const hovered = hover === null ? null : data[hover];
	return (
		<figure className="flex flex-col gap-3">
			<figcaption className="flex items-center justify-between gap-2">
				<span className="text-sm font-semibold">{title}</span>
				<SegmentedTabs
					size="sm"
					value={view}
					onChange={setView}
					options={[
						{ value: "chart", label: "Chart" },
						{ value: "table", label: "Table" },
					]}
				/>
			</figcaption>
			{view === "table" ? (
				<div className="max-h-48 overflow-y-auto text-sm">
					<table className="w-full">
						<tbody>
							{data.map((d) => (
								<tr
									key={d.label}
									className="border-b border-border last:border-0"
								>
									<td className="py-1 text-muted-foreground">{d.label}</td>
									<td className="py-1 text-right tabular-nums">
										{format(d.value)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : data.length === 0 ? (
				<div
					className="flex items-center justify-center text-sm text-muted-foreground"
					style={{ height }}
				>
					No data in this range
				</div>
			) : (
				<div className="flex gap-2">
					<div
						className="flex flex-col justify-between text-right text-2xs text-muted-foreground tabular-nums"
						style={{ height }}
					>
						<span>{format(max)}</span>
						<span>{format(0)}</span>
					</div>
					<div className="relative flex-1">
						<div
							className="flex items-end gap-0.5 border-b border-border"
							style={{ height }}
							onMouseLeave={() => setHover(null)}
						>
							{data.map((d, i) => (
								<div
									key={d.label}
									className="flex h-full min-w-0 flex-1 items-end justify-center"
									onMouseEnter={() => setHover(i)}
									onFocus={() => setHover(i)}
									// biome-ignore lint/a11y/noNoninteractiveTabindex: lets keyboard users read each value
									tabIndex={0}
									aria-label={`${d.label}: ${format(d.value)}`}
								>
									<div
										className={cn(
											"w-full max-w-10 rounded-t-[4px] bg-primary transition-opacity",
											hover !== null && hover !== i && "opacity-40",
										)}
										style={{
											height: max
												? `${Math.max((d.value / max) * 100, d.value ? 1.5 : 0)}%`
												: 0,
										}}
									/>
								</div>
							))}
						</div>
						{hovered && hover !== null ? (
							<div
								className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-md"
								style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}
							>
								<div className="text-muted-foreground">{hovered.label}</div>
								<div className="font-medium tabular-nums">
									{format(hovered.value)}
								</div>
							</div>
						) : null}
						<div className="mt-1 flex justify-between text-2xs text-muted-foreground">
							<span>{data[0]?.label}</span>
							{data.length > 1 ? <span>{data.at(-1)?.label}</span> : null}
						</div>
					</div>
				</div>
			)}
		</figure>
	);
}
