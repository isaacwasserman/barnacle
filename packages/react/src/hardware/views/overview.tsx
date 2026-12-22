import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import { formatCost, formatDuration, formatNumber } from "../../lib/format.js";
import { type OverviewData, loadOverview } from "../../lib/overview-data.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { LedLadder } from "../led.js";
import { Module } from "../module.js";
import {
	RangeKnob,
	Readout,
	Screen,
	SignalState,
	rowAction,
	segCost,
	segCount,
	segDuration,
} from "../parts.js";
import { Spectrum } from "../spectrum.js";
import { VuMeter } from "../vu-meter.js";

/** The error-rate meter reads 0 to 50%; its scale turns red at 20%. */
const ERROR_SCALE = 0.5;
const ERROR_MARKS = ["0", "10", "20", "30", "40", "50"];

export function HwOverviewView() {
	const client = useClient();
	const { scope } = useNav();
	const state = useAsync(
		() => loadOverview(client, scope.from, scope.env),
		JSON.stringify([scope.from, scope.env]),
	);
	const data = state.data?.totals.traces ? state.data : undefined;
	return (
		<div className="flex flex-col gap-2">
			<Module title="Totals" ears>
				<div className="flex items-start gap-6 max-sm:flex-col max-sm:items-end max-sm:gap-3">
					<div className="min-w-0 flex-1 max-sm:w-full">
						{state.error ? (
							<SignalState
								state="error"
								title="No signal"
								onRetry={state.reload}
							>
								{errorMessage(state.error)}
							</SignalState>
						) : state.data === undefined ? (
							<SignalState state="loading" title="Loading" />
						) : data ? (
							<Totals data={data} />
						) : (
							<SignalState state="empty" title="No traces">
								Send traces with a Langfuse SDK, or turn the range knob to a
								longer time range.
							</SignalState>
						)}
					</div>
					{data && !state.error ? <ErrorMeter data={data} /> : null}
					<RangeKnob />
				</div>
			</Module>
			{data && !state.error ? <Overview data={data} /> : null}
		</div>
	);
}

function Totals({ data: { totals } }: { data: OverviewData }) {
	return (
		<div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-3 xl:grid-cols-6">
			<Readout
				label="Traces"
				reading={segCount(totals.traces)}
				hint={`${formatNumber(totals.observations)} observations`}
			/>
			<Readout label="Errors" reading={segCount(totals.errors)} tint="red" />
			<Readout label="Cost" reading={segCost(totals.totalCost)} tint="blue" />
			<Readout
				label="Tokens"
				reading={segCount(totals.totalTokens)}
				tint="green"
				hint={`${formatNumber(totals.inputTokens, true)} in${totals.cachedTokens ? ` (${formatNumber(totals.cachedTokens, true)} cached)` : ""}, ${formatNumber(totals.outputTokens, true)} out`}
			/>
			<Readout
				label="Duration p50"
				reading={segDuration(totals.latencyP50Ms)}
				hint={`p95 ${formatDuration(totals.latencyP95Ms)}`}
			/>
			<Readout
				label="Users"
				reading={segCount(totals.users)}
				hint={`${formatNumber(totals.sessions)} sessions`}
			/>
		</div>
	);
}

function ErrorMeter({ data: { totals } }: { data: OverviewData }) {
	return (
		<VuMeter
			label="Error rate"
			unit="ERR %"
			marks={ERROR_MARKS}
			redline={0.4}
			value={totals.errors / totals.traces / ERROR_SCALE}
			width={180}
			className="flex-none"
		/>
	);
}

function Overview({ data }: { data: OverviewData }) {
	const { go } = useNav();
	const models = [...data.models].sort((a, b) => b.totalCost - a.totalCost);
	const maxModelCost = Math.max(0, ...models.map((m) => m.totalCost));
	const rates = data.names.map((row) =>
		row.traces ? (row.errors / row.traces) * 100 : 0,
	);
	const max = {
		traces: Math.max(0, ...data.names.map((r) => r.traces)),
		rate: Math.max(0, ...rates),
		latency: Math.max(0, ...data.names.map((r) => r.avgLatencyMs ?? 0)),
		cost: Math.max(0, ...data.names.map((r) => r.totalCost)),
	};
	const share = (value: number | null, of: number) =>
		of && value ? value / of : 0;

	return (
		<div className="flex flex-col gap-2">
			<Module title="Activity" inset bodyClassName="pt-1">
				<Spectrum days={data.daily} />
			</Module>

			<Module title="Trace names" ears>
				<Screen bodyClassName="overflow-x-auto">
					<table className="w-full text-sm sm:min-w-[900px] sm:table-fixed">
						<colgroup>
							<col className="sm:w-56" />
							<col />
							<col />
							<col />
							<col />
						</colgroup>
						<thead>
							<tr className="hw-glass-line border-b">
								<th className="hw-th px-3 py-1.5">Name</th>
								<th className={METER_TH}>Traces</th>
								<th className={METER_TH}>
									Error<span className="max-sm:hidden"> rate</span>
								</th>
								<th className={METER_TH}>
									<span className="max-sm:hidden">Avg duration</span>
									<span className="sm:hidden">Avg</span>
								</th>
								<th className={METER_TH}>Cost</th>
							</tr>
						</thead>
						<tbody>
							{data.names.map((row, i) => {
								const rate = rates[i] ?? 0;
								return (
									<tr
										key={row.name}
										className="hw-row hw-glass-line border-b last:border-b-0"
										{...rowAction(() =>
											go(["traces"], { q: fieldQuery("name", row.name) }),
										)}
									>
										<td className="truncate px-3 py-2 font-medium max-sm:w-full max-sm:max-w-0">
											{row.name}
										</td>
										<MeterCell
											value={formatNumber(row.traces)}
											level={share(row.traces, max.traces)}
										/>
										<MeterCell
											value={`${rate.toFixed(1)}%`}
											level={share(rate, max.rate)}
											zones={[[0, "red"]]}
											tone={
												rate > 0 && rate === max.rate ? "hw-error" : undefined
											}
										/>
										<MeterCell
											value={formatDuration(row.avgLatencyMs)}
											level={share(row.avgLatencyMs, max.latency)}
											zones={[[0, "amber"]]}
										/>
										<MeterCell
											value={formatCost(row.totalCost)}
											level={share(row.totalCost, max.cost)}
											zones={[[0, "blue"]]}
											tone="hw-cost"
										/>
									</tr>
								);
							})}
						</tbody>
					</table>
				</Screen>
			</Module>

			<Module title="Models" inset>
				{models.length ? (
					<Screen bodyClassName="overflow-x-auto">
						<table className="w-full text-sm sm:min-w-[720px]">
							<thead>
								<tr className="hw-glass-line border-b">
									<th className="hw-th px-3 py-1.5">Model</th>
									<th className="hw-th px-3 py-1.5">Share of cost</th>
									<th className="hw-th px-3 py-1.5 text-right max-sm:hidden">
										Generations
									</th>
									<th className="hw-th px-3 py-1.5 text-right max-sm:hidden">
										Tokens in
									</th>
									<th className="hw-th px-3 py-1.5 text-right max-sm:hidden">
										Tokens out
									</th>
									<th className="hw-th px-3 py-1.5 text-right">Cost</th>
								</tr>
							</thead>
							<tbody>
								{models.map((row) => (
									<tr
										key={row.model}
										className="hw-row hw-glass-line border-b last:border-b-0"
										{...rowAction(() =>
											go(["traces"], { q: fieldQuery("model", row.model) }),
										)}
									>
										<td className="max-w-56 truncate px-3 py-1.5 font-mono text-xs max-sm:w-full max-sm:max-w-0">
											{row.model}
										</td>
										<td className="w-[30%] px-3 py-1.5">
											<LedLadder
												value={share(row.totalCost, maxModelCost)}
												segments={20}
												zones={[[0, "blue"]]}
												label={`${row.model} share of cost`}
											/>
										</td>
										<td className="px-3 py-1.5 text-right max-sm:hidden">
											{formatNumber(row.generations)}
										</td>
										<td className="px-3 py-1.5 text-right max-sm:hidden">
											{formatNumber(row.inputTokens, true)}
										</td>
										<td className="px-3 py-1.5 text-right max-sm:hidden">
											{row.outputTokens ? (
												formatNumber(row.outputTokens, true)
											) : (
												<span className="hw-glass-dim">none</span>
											)}
										</td>
										<td className="hw-cost px-3 py-1.5 text-right">
											{formatCost(row.totalCost)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</Screen>
				) : (
					<SignalState state="empty" title="No generations" />
				)}
			</Module>
		</div>
	);
}

/** Narrow screens drop the meters and keep the right-aligned numbers. */
const METER_TH = "hw-th px-3 py-1.5 max-sm:px-2 max-sm:text-right";

function MeterCell({
	value,
	level,
	zones,
	tone,
}: {
	value: string;
	level: number;
	zones?: Parameters<typeof LedLadder>[0]["zones"];
	tone?: string;
}) {
	return (
		<td className="px-3 py-2 max-sm:px-2">
			<div className="flex items-center justify-end gap-3">
				<LedLadder
					value={level}
					segments={16}
					zones={zones ?? [[0, "green"]]}
					className="max-sm:hidden"
				/>
				<span
					className={`flex-none text-right whitespace-nowrap sm:w-16 ${tone ?? ""}`}
				>
					{value}
				</span>
			</div>
		</td>
	);
}
