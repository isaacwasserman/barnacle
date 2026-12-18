import { useState } from "react";
import { usePortalTheme } from "../lib/theme.js";
import { Fader } from "./fader.js";
import { Knob } from "./knob.js";
import { Lcd } from "./lcd.js";
import { Led, LedLadder } from "./led.js";
import { Legend, Module } from "./module.js";
import { HardwareRoot } from "./root.js";
import { PushButton, Toggle } from "./switch.js";
import { VuMeter } from "./vu-meter.js";

const SECTIONS = ["Overview", "Traces", "Sessions", "Users"] as const;
const RANGES = [
	{ value: "1h", label: "1H" },
	{ value: "24h", label: "24H" },
	{ value: "7d", label: "7D" },
	{ value: "30d", label: "30D" },
	{ value: "90d", label: "90D" },
] as const;
const ENVIRONMENTS = [
	{ value: "", label: "ALL" },
	{ value: "dev", label: "DEV" },
	{ value: "staging", label: "STG" },
	{ value: "production", label: "PROD" },
] as const;
const MODELS = [
	{ name: "claude-sonnet-5-5", share: 0.82, cost: "31.40" },
	{ name: "claude-haiku-5-5", share: 0.46, cost: "4.12" },
	{ name: "claude-opus-5-5", share: 0.94, cost: "6.65" },
] as const;
const TRACES = [
	["9f2c1a", "chat.completion", "Ada Lovelace", "1.21s", "$0.0042", "ok"],
	["4be07d", "agent.plan", "Grace Hopper", "6.84s", "$0.1180", "warn"],
	["c13a9e", "rag.retrieve", "Alan Turing", "0.38s", "$0.0009", "ok"],
	["77d0f4", "agent.tool_call", "Ada Lovelace", "12.02s", "$0.2210", "error"],
	["a0e521", "chat.completion", "Grace Hopper", "0.94s", "$0.0031", "ok"],
] as const;
const STATUS_LED = { ok: "green", warn: "amber", error: "red" } as const;

/** Every hardware part in one rack, for design review. Not part of the API. */
export function HardwareGallery() {
	const { theme, setTheme } = usePortalTheme();
	const [section, setSection] = useState<string>("Overview");
	const [range, setRange] = useState<string>("7d");
	const [env, setEnv] = useState<string>("");
	const [pageSize, setPageSize] = useState(50);
	const [latency, setLatency] = useState(2.5);
	const [minCost, setMinCost] = useState(0.05);
	const [level, setLevel] = useState(0.62);
	const [errorsOnly, setErrorsOnly] = useState(false);

	return (
		<HardwareRoot theme={theme} className="min-h-screen p-4 sm:p-8">
			<div className="mx-auto flex max-w-6xl flex-col gap-3">
				<Module ears>
					<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
						<div className="flex items-center gap-3">
							<Led on color="green" label="Power" />
							<span className="hw-brand text-xl">Barnacle</span>
							<span className="hw-silk hw-silk-dim">
								LLM-1 Observability unit
							</span>
						</div>
						<nav className="flex flex-wrap gap-2" aria-label="Sections">
							{SECTIONS.map((s) => (
								<PushButton
									key={s}
									led
									ledColor="amber"
									active={section === s}
									aria-current={section === s ? "page" : undefined}
									onClick={() => setSection(s)}
								>
									{s}
								</PushButton>
							))}
						</nav>
						<div className="ml-auto flex items-center gap-6">
							<Knob
								label="Environment"
								size={34}
								options={ENVIRONMENTS}
								value={env}
								onChange={setEnv}
								defaultValue=""
							/>
							<Toggle
								label="Theme"
								on="Light"
								off="Dark"
								checked={theme === "light"}
								onChange={(light) => setTheme(light ? "light" : "dark")}
							/>
						</div>
					</div>
				</Module>

				<Module
					ears
					title="Overview · last 7 days"
					meta={
						<>
							<span className="hw-silk hw-silk-dim">Ingest</span>
							<Led on color="green" blink />
						</>
					}
				>
					<div className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
						<Readout label="Traces" value="12480" />
						<Readout label="Cost USD" value="42.17" tint="blue" />
						<Readout label="P95 latency s" value="1.84" tint="green" />
						<Readout label="Error rate %" value="0.4" tint="red" />
					</div>
					<div className="mt-4 flex flex-wrap items-center gap-3">
						<span className="hw-silk hw-silk-dim">Top model</span>
						<Lcd kind="dot" value="CLAUDE-SONNET-5-5" size={16} tint="green" />
						<Lcd kind="dot" value="TOKENS 4.2M IN / 880K OUT" size={16} />
					</div>
				</Module>

				<div className="grid gap-3 lg:grid-cols-[auto_1fr]">
					<Module title="Meters" bodyClassName="flex flex-wrap items-end gap-6">
						<VuMeter label="Token volume" value={level} unit="TOK" />
						<VuMeter
							label="Spend vs budget"
							value={level * 1.3}
							unit="USD"
							marks={["0", "25", "50", "75", "100"]}
						/>
					</Module>
					<Module title="Cost by model">
						<div className="flex flex-col gap-3">
							{MODELS.map((m) => (
								<div key={m.name} className="flex items-center gap-3">
									<span className="w-40 flex-none truncate font-mono text-xs">
										{m.name}
									</span>
									<LedLadder
										value={m.share * level * 1.4}
										segments={24}
										label={m.name}
									/>
									<Lcd value={m.cost} cells={6} size={13} tint="blue" />
								</div>
							))}
						</div>
					</Module>
				</div>

				<Module title="Filters" ears>
					<div className="flex flex-wrap items-end gap-x-10 gap-y-6">
						<Legend label="Rack">
							<Knob
								label="Range"
								size={50}
								options={RANGES}
								value={range}
								onChange={setRange}
								defaultValue="7d"
							/>
						</Legend>
						<Legend label="Vintage">
							<div className="flex gap-6">
								<Knob
									label="Page size"
									look="bakelite"
									size={52}
									min={10}
									max={200}
									step={10}
									value={pageSize}
									onChange={setPageSize}
									defaultValue={50}
								/>
								<Knob
									label="Test level"
									look="bakelite"
									size={52}
									value={level}
									onChange={setLevel}
									step={0.01}
									format={(v) => `${Math.round(v * 100)}%`}
								/>
							</div>
						</Legend>
						<Legend label="Glass">
							<div className="flex items-end gap-6">
								<Knob
									label="Min cost"
									look="glass"
									size={46}
									max={1}
									step={0.01}
									value={minCost}
									onChange={setMinCost}
									format={(v) => `$${v.toFixed(2)}`}
								/>
								<Lcd
									value={minCost.toFixed(2)}
									cells={4}
									size={18}
									tint="blue"
								/>
							</div>
						</Legend>
						<Legend label="Latency ≥ s">
							<div className="flex items-end gap-4">
								<Fader
									label="Latency"
									value={latency}
									onChange={setLatency}
									max={10}
									step={0.1}
									format={(v) => `${v.toFixed(1)} seconds`}
									length={120}
								/>
								<Lcd value={latency.toFixed(1)} cells={4} size={18} />
							</div>
						</Legend>
						<Legend label="Show">
							<Toggle
								label="Errors"
								on="Only"
								off="All"
								checked={errorsOnly}
								onChange={setErrorsOnly}
							/>
						</Legend>
						<Legend label="Level">
							<Fader
								label="Horizontal"
								orientation="horizontal"
								value={level}
								onChange={setLevel}
								step={0.01}
								length={160}
							/>
						</Legend>
					</div>
				</Module>

				<Module
					title="Traces"
					meta={
						<PushButton cap aria-label="Reload">
							↻
						</PushButton>
					}
				>
					<div className="hw-glass overflow-x-auto p-1">
						<table className="w-full border-collapse text-sm">
							<thead>
								<tr className="text-left">
									{["Status", "Trace", "Name", "User", "Latency", "Cost"].map(
										(h) => (
											<th
												key={h}
												className="hw-silk hw-glass-dim hw-glass-line border-b px-3 py-2.5"
											>
												{h}
											</th>
										),
									)}
								</tr>
							</thead>
							<tbody>
								{TRACES.filter((t) => !errorsOnly || t[5] === "error").map(
									([id, name, user, ms, cost, status]) => (
										<tr
											key={id}
											className="hw-glass-row hw-glass-line border-b last:border-b-0"
										>
											<td className="w-6 px-3 py-2">
												<Led
													on
													color={STATUS_LED[status]}
													size={7}
													label={status}
												/>
											</td>
											<td className="px-3 py-2 font-mono">{id}</td>
											<td className="hw-glow-text px-3 py-2">{name}</td>
											<td className="px-3 py-2">{user}</td>
											<td className="px-3 py-2">{ms}</td>
											<td className="hw-cost px-3 py-2">{cost}</td>
										</tr>
									),
								)}
							</tbody>
						</table>
					</div>
				</Module>
			</div>
		</HardwareRoot>
	);
}

function Readout({
	label,
	value,
	tint,
}: {
	label: string;
	value: string;
	tint?: "blue" | "green" | "red";
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<span className="hw-silk hw-silk-dim">{label}</span>
			<Lcd
				value={value}
				cells={6}
				size={28}
				tint={tint}
				label={label}
				className="w-full justify-end"
			/>
		</div>
	);
}
