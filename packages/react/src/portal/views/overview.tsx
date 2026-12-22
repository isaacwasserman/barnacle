import { errorMessage, useAsync, useClient } from "../../lib/api.js";
import { formatCost, formatDuration, formatNumber } from "../../lib/format.js";
import { type OverviewData, loadOverview } from "../../lib/overview-data.js";
import { fieldQuery, useNav } from "../../lib/portal-state.js";
import { LedLadder } from "../../ui/led.js";
import { Module } from "../../ui/module.js";
import { Readout, segCost, segCount, segDuration } from "../../ui/readout.js";
import { Screen } from "../../ui/screen.js";
import { SignalState } from "../../ui/signal-state.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../../ui/table.js";
import { VuMeter } from "../../ui/vu-meter.js";
import { RangeKnob } from "../range-knob.js";
import { Spectrum } from "../spectrum.js";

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
					<div className="self-center max-sm:self-end">
						<RangeKnob />
					</div>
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
			<VuMeter
				label="Error rate"
				unit="ERR %"
				marks={ERROR_MARKS}
				redline={0.4}
				value={totals.errors / totals.traces / ERROR_SCALE}
				fill
				// The space of a readout's unit column, so the face is as wide as an LCD.
				className="pr-8"
			/>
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
					<Table className="sm:min-w-[900px] sm:table-fixed">
						<colgroup>
							<col className="sm:w-56" />
							<col />
							<col />
							<col />
							<col />
						</colgroup>
						<TableHeader>
							<TableRow>
								<TableHead>Name</TableHead>
								<TableHead className={METER_TH}>Traces</TableHead>
								<TableHead className={METER_TH}>
									Error<span className="max-sm:hidden"> rate</span>
								</TableHead>
								<TableHead className={METER_TH}>
									<span className="max-sm:hidden">Avg duration</span>
									<span className="sm:hidden">Avg</span>
								</TableHead>
								<TableHead className={METER_TH}>Cost</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.names.map((row, i) => {
								const rate = rates[i] ?? 0;
								return (
									<TableRow
										key={row.name}
										onOpen={() =>
											go(["traces"], { q: fieldQuery("name", row.name) })
										}
									>
										<TableCell className="truncate py-2 font-medium max-sm:w-full max-sm:max-w-0">
											{row.name}
										</TableCell>
										<MeterCell
											value={formatNumber(row.traces)}
											level={share(row.traces, max.traces)}
										/>
										<MeterCell
											value={`${rate.toFixed(1)}%`}
											level={share(rate, max.rate)}
											zones={[[0, "red"]]}
											tone={
												rate > 0 && rate === max.rate ? "text-error" : undefined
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
											tone="text-cost"
										/>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				</Screen>
			</Module>

			<Module title="Models" inset>
				{models.length ? (
					<Screen bodyClassName="overflow-x-auto">
						<Table className="sm:min-w-[720px]">
							<TableHeader>
								<TableRow>
									<TableHead>Model</TableHead>
									<TableHead>Share of cost</TableHead>
									<TableHead className="text-right max-sm:hidden">
										Generations
									</TableHead>
									<TableHead className="text-right max-sm:hidden">
										Tokens in
									</TableHead>
									<TableHead className="text-right max-sm:hidden">
										Tokens out
									</TableHead>
									<TableHead className="text-right">Cost</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{models.map((row) => (
									<TableRow
										key={row.model}
										onOpen={() =>
											go(["traces"], { q: fieldQuery("model", row.model) })
										}
									>
										<TableCell className="max-w-56 truncate font-mono text-xs max-sm:w-full max-sm:max-w-0">
											{row.model}
										</TableCell>
										<TableCell className="w-[30%]">
											<LedLadder
												value={share(row.totalCost, maxModelCost)}
												segments={20}
												zones={[[0, "blue"]]}
												label={`${row.model} share of cost`}
											/>
										</TableCell>
										<TableCell className="text-right max-sm:hidden">
											{formatNumber(row.generations)}
										</TableCell>
										<TableCell className="text-right max-sm:hidden">
											{formatNumber(row.inputTokens, true)}
										</TableCell>
										<TableCell className="text-right max-sm:hidden">
											{row.outputTokens ? (
												formatNumber(row.outputTokens, true)
											) : (
												<span className="text-dim">none</span>
											)}
										</TableCell>
										<TableCell className="text-cost text-right">
											{formatCost(row.totalCost)}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</Screen>
				) : (
					<SignalState state="empty" title="No generations" />
				)}
			</Module>
		</div>
	);
}

/** Narrow screens drop the meters and keep the right-aligned numbers. */
const METER_TH = "max-sm:px-2 max-sm:text-right";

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
		<TableCell className="py-2 max-sm:px-2">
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
		</TableCell>
	);
}
