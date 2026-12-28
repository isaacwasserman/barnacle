import { useState } from "react";
import { formatCost, formatNumber } from "../lib/format.js";
import { Screen } from "../ui/screen.js";

export type Day = {
	label: string;
	traces: number;
	errors: number;
	cost: number;
};

const DAY = 86_400_000;
const MIN_DAYS = 14;

/** Fills the days with no traces, so every column is one day, up to today. */
function continuous(data: Day[]): Day[] {
	const byLabel = new Map(data.map((d) => [d.label, d]));
	const today = Date.parse(new Date().toISOString().slice(0, 10));
	const first = data[0] ? Date.parse(data[0].label) : today;
	const start = Math.min(first, today - (MIN_DAYS - 1) * DAY);
	const days: Day[] = [];
	for (let t = start; t <= today; t += DAY) {
		const label = new Date(t).toISOString().slice(0, 10);
		days.push(byLabel.get(label) ?? { label, traces: 0, errors: 0, cost: 0 });
	}
	return days;
}

/**
 * Daily traces and cost as a spectrum-analyzer display: one segmented column
 * per day, errors lit red at the base. Point at a column to read its values.
 */
export function Spectrum({ days: data }: { days: Day[] }) {
	const [hover, setHover] = useState<number | null>(null);
	const days = continuous(data);
	const maxTraces = Math.max(1, ...days.map((d) => d.traces));
	const maxCost = Math.max(0, ...days.map((d) => d.cost));
	const shown = days[hover ?? days.length - 1];
	return (
		<Screen bodyClassName="flex flex-col gap-2 p-3">
			<div
				className="hw-spectrum flex h-36 items-end gap-[3px]"
				onPointerLeave={() => setHover(null)}
			>
				{days.map((d, i) => (
					<div
						key={d.label}
						className="hw-spectrum-col flex h-full min-w-0 flex-1 flex-col justify-end"
						data-active={hover === i ? "" : undefined}
						onPointerEnter={() => setHover(i)}
						title={`${d.label}: ${d.traces} traces, ${d.errors} errors`}
					>
						<div
							className="hw-spectrum-bar text-volume"
							style={{
								height: `${((d.traces - d.errors) / maxTraces) * 100}%`,
							}}
						/>
						<div
							className="hw-spectrum-bar text-error"
							style={{ height: `${(d.errors / maxTraces) * 100}%` }}
						/>
					</div>
				))}
			</div>
			<div className="hw-spectrum hw-spectrum-down flex h-8 items-start gap-[3px]">
				{days.map((d, i) => (
					<div
						key={d.label}
						className="hw-spectrum-col flex h-full min-w-0 flex-1 flex-col"
						data-active={hover === i ? "" : undefined}
						onPointerEnter={() => setHover(i)}
					>
						<div
							className="hw-spectrum-bar text-cost"
							style={{
								height: `${maxCost ? (d.cost / maxCost) * 100 : 0}%`,
							}}
						/>
					</div>
				))}
			</div>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-mono whitespace-nowrap">
				<span className="text-dim text-tick">{days[0]?.label}</span>
				{shown ? (
					<span className="flex justify-center gap-4 text-meta max-sm:order-last max-sm:w-full">
						<span>{shown.label}</span>
						<span className="text-volume">
							{formatNumber(shown.traces)} traces
						</span>
						<span className="text-error">
							{formatNumber(shown.errors)} errors
						</span>
						<span className="text-cost">{formatCost(shown.cost)}</span>
					</span>
				) : null}
				<span className="text-dim text-tick">{days.at(-1)?.label}</span>
			</div>
		</Screen>
	);
}
