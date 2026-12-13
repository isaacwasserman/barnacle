import { useState } from "react";
import { formatCost, formatNumber } from "../lib/format.js";
import { cn } from "../lib/utils.js";
import { SegmentedTabs } from "../ui/tabs.js";

export type Day = {
	label: string;
	traces: number;
	errors: number;
	cost: number;
};

const BANDS = [
	{
		key: "traces",
		label: "Traces",
		tone: "text-volume",
		height: 112,
		format: (v: number) => formatNumber(v, true),
	},
	{
		key: "errors",
		label: "Errors",
		tone: "text-error",
		height: 36,
		format: (v: number) => formatNumber(v, true),
	},
	{
		key: "cost",
		label: "Cost",
		tone: "text-cost",
		height: 36,
		format: formatCost,
	},
] as const;

/** "2026-12-07" → "Mon 7". The day buckets are UTC. */
function dayLabel(iso: string) {
	return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
		weekday: "short",
		day: "numeric",
		timeZone: "UTC",
	});
}

/**
 * Traces, errors, and cost per day as three bands of stepped columns on one
 * day axis. A table view shows the same values.
 */
export function DailyChart({ days }: { days: Day[] }) {
	const [view, setView] = useState<"chart" | "table">("chart");
	const [hover, setHover] = useState<number | null>(null);
	const showValues = days.length <= 14;
	const labelEvery = Math.ceil(days.length / 10);
	return (
		<figure className="flex flex-col gap-3">
			<figcaption className="flex items-center justify-between gap-2">
				<span className="text-[15px] font-semibold">Per day</span>
				<SegmentedTabs
					size="sm"
					label="Per day view"
					value={view}
					onChange={setView}
					options={[
						{ value: "chart", label: "Chart" },
						{ value: "table", label: "Table" },
					]}
				/>
			</figcaption>
			{days.length === 0 ? (
				<div className="py-12 text-center text-sm text-dim">
					No data in this range
				</div>
			) : view === "table" ? (
				<div className="max-h-72 overflow-y-auto text-sm">
					<table className="w-full">
						<thead>
							<tr className="border-b-2 border-line text-xs text-dim">
								<th className="py-1.5 text-left font-normal">Day (UTC)</th>
								{BANDS.map((b) => (
									<th key={b.key} className="py-1.5 text-right font-normal">
										{b.label}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{days.map((d) => (
								<tr key={d.label} className="border-b border-line">
									<td className="py-1.5 text-ink-soft">{d.label}</td>
									{BANDS.map((b) => (
										<td key={b.key} className="py-1.5 text-right">
											{b.format(d[b.key])}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : (
				<div
					className="relative grid grid-cols-[64px_minmax(0,1fr)] gap-y-3"
					onMouseLeave={() => setHover(null)}
				>
					{BANDS.map((band) => {
						const max = Math.max(0, ...days.map((d) => d[band.key]));
						return (
							<div key={band.key} className="contents">
								<span
									className={cn(
										"self-end pb-0.5 text-[13px] font-medium",
										band.tone,
									)}
								>
									{band.label}
								</span>
								<div
									className="flex items-end gap-1.5 border-b border-line"
									style={{
										height: band.height + (band.key === "traces" ? 20 : 0),
									}}
								>
									{days.map((d, i) => {
										const value = d[band.key];
										const share = max ? value / max : 0;
										return (
											<div
												key={d.label}
												className={cn(
													"relative flex h-full min-w-0 flex-1 items-end transition-opacity",
													band.key === "traces"
														? "flex-col justify-end"
														: "gap-1.5",
													hover !== null && hover !== i && "opacity-45",
												)}
												onMouseEnter={() => setHover(i)}
											>
												{showValues && value > 0 && band.key === "traces" ? (
													<span className="pb-1 text-center text-xs text-ink-soft">
														{band.format(value)}
													</span>
												) : null}
												<span
													className={cn(
														"slices block shrink-0",
														band.tone,
														band.key === "traces" ? "w-full" : "w-1/2",
													)}
													style={{
														height: Math.max(
															value ? 4 : 0,
															Math.round((share * band.height) / 6) * 6,
														),
													}}
												/>
												{showValues && value > 0 && band.key !== "traces" ? (
													<span className="truncate text-xs text-ink-soft">
														{band.format(value)}
													</span>
												) : null}
											</div>
										);
									})}
								</div>
							</div>
						);
					})}
					<span />
					<div className="flex gap-1.5 text-xs text-dim">
						{days.map((d, i) => (
							<span key={d.label} className="min-w-0 flex-1 truncate">
								{i % labelEvery === 0 ? dayLabel(d.label) : ""}
							</span>
						))}
					</div>
					{hover !== null && days[hover] ? (
						<div
							className="frame pointer-events-none absolute top-0 z-10 flex -translate-x-1/2 flex-col bg-sunk px-2.5 py-1.5 text-xs whitespace-nowrap"
							style={{
								left: `calc(64px + (100% - 64px) * ${(hover + 0.5) / days.length})`,
							}}
						>
							<span className="text-dim">{days[hover].label}</span>
							{BANDS.map((b) => (
								<span key={b.key} className={b.tone}>
									{b.label} {b.format(days[hover]?.[b.key] ?? 0)}
								</span>
							))}
						</div>
					) : null}
				</div>
			)}
		</figure>
	);
}
