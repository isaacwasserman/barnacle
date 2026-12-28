import { Fragment, type ReactNode, useState } from "react";
import { usePortalTheme } from "../lib/theme.js";
import { Button } from "./button.js";
import { ChipList } from "./chip.js";
import { CopyButton } from "./copy-button.js";
import { Counter } from "./counter.js";
import { Disclosure } from "./disclosure.js";
import { Fader } from "./fader.js";
import { Field } from "./field.js";
import { FoldKey } from "./fold-key.js";
import { Icon } from "./icon.js";
import { Knob } from "./knob.js";
import { Label } from "./label.js";
import { Lcd } from "./lcd.js";
import { Led, LedLadder, LevelLed } from "./led.js";
import { Legend, Module, RackRow } from "./module.js";
import { NamePlate } from "./name-plate.js";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.js";
import { PresetBrowser } from "./preset-browser.js";
import { Readout, segCost, segCount, segDuration } from "./readout.js";
import { Resizer, useStoredWidth } from "./resizer.js";
import { HardwareRoot } from "./root.js";
import { Screen, ScreenGroup } from "./screen.js";
import { GlassInput, SearchField } from "./search-field.js";
import { SegmentedTabs } from "./segmented-tabs.js";
import { SignalState } from "./signal-state.js";
import { Strip } from "./strip.js";
import { Toggle } from "./switch.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	TableScreen,
} from "./table.js";
import { CursorTransport, Transport } from "./transport.js";
import { VuMeter } from "./vu-meter.js";

const RANGES = [
	{ value: "1h", label: "1H" },
	{ value: "24h", label: "24H" },
	{ value: "7d", label: "7D" },
	{ value: "30d", label: "30D" },
] as const;

const ENVIRONMENTS = [
	{ value: "", label: "All" },
	{ value: "staging", label: "Staging" },
	{ value: "production", label: "Production" },
];

const TRACES = [
	{ id: "9f2c1a", name: "chat.completion", ms: "1.21s", cost: "$0.0042" },
	{ id: "4be07d", name: "agent.plan", ms: "6.84s", cost: "$0.1180" },
	{ id: "77d0f4", name: "agent.tool_call", ms: "12.02s", cost: "$0.2210" },
];

const COLORS = [
	["ink", "text-ink"],
	["dim", "text-dim"],
	["glow", "text-glow"],
	["volume", "text-volume"],
	["cost", "text-cost"],
	["warning", "text-warning"],
	["error", "text-error"],
] as const;

const TYPE_SCALE = [
	["title", "text-title", "Page and item titles"],
	["body", "text-body", "Text, names, table cells"],
	["data", "text-data", "Messages, code, JSON"],
	["meta", "text-meta", "Times, ids, side notes"],
	["tick", "text-tick", "Ruler ticks"],
] as const;

/** The name of a component, as it is written in code. */
function Name({ children }: { children: ReactNode }) {
	return <code className="font-mono text-dim text-meta">{children}</code>;
}

/** One example: the part, with its component name under it. */
function Example({ name, children }: { name: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col items-start gap-2">
			{children}
			<Name>{name}</Name>
		</div>
	);
}

function Row({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-end gap-x-8 gap-y-5">{children}</div>
	);
}

/**
 * Every component of the design system, with its variants, for design review.
 * The demo app serves it at /gallery. Not part of the package's API.
 */
export function DesignSystemCatalog() {
	const { theme, setTheme } = usePortalTheme();
	const [range, setRange] = useState("7d");
	const [env, setEnv] = useState("");
	const [level, setLevel] = useState(0.62);
	const [mode, setMode] = useState<"pretty" | "json">("pretty");
	const [latched, setLatched] = useState(true);
	const [errorsOnly, setErrorsOnly] = useState(false);
	const [folded, setFolded] = useState(false);
	const [open, setOpen] = useState(false);
	const [offset, setOffset] = useState(50);
	const [query, setQuery] = useState("");
	const column = useStoredWidth("barnacle-catalog-column", 220);

	return (
		<HardwareRoot theme={theme} className="min-h-screen p-4 sm:p-8">
			<div className="mx-auto flex max-w-6xl flex-col gap-3">
				<Module
					ears
					title="Design system"
					meta={
						<Toggle
							label="Theme"
							on="Light"
							off="Dark"
							checked={theme === "light"}
							onChange={(light) => setTheme(light ? "light" : "dark")}
						/>
					}
				>
					<p className="max-w-3xl text-dim text-body">
						The parts in <Name>src/ui</Name>. Views build pages from these parts
						only. Each part takes its colors from the <Name>--hw-*</Name> tokens
						in <Name>ui/hardware.css</Name>.
					</p>
				</Module>

				<Module title="Tokens">
					<Row>
						<Example name="Screen + text-{token}">
							<Screen bodyClassName="flex flex-wrap gap-x-5 gap-y-2 px-3 py-2">
								{COLORS.map(([name, utility]) => (
									<span key={name} className={utility}>
										{name}
									</span>
								))}
								<span className="hw-glow-text">hw-glow-text</span>
							</Screen>
						</Example>
						<Example name="Label tone=bright | dim | glass">
							<div className="flex items-center gap-4">
								<Label tone="bright">Bright</Label>
								<Label>Dim</Label>
								<Screen bodyClassName="px-3 py-2">
									<Label tone="glass">On glass</Label>
								</Screen>
							</div>
						</Example>
						<Example name="text-{size}">
							<Screen bodyClassName="grid grid-cols-[auto_auto] items-baseline gap-x-5 gap-y-1 px-3 py-2">
								{TYPE_SCALE.map(([name, utility, use]) => (
									<Fragment key={name}>
										<span className={utility}>{name}</span>
										<span className="text-dim text-meta">{use}</span>
									</Fragment>
								))}
							</Screen>
						</Example>
					</Row>
				</Module>

				<Module title="Keys">
					<Row>
						<Example name="Button">
							<Button>Enter</Button>
						</Example>
						<Example name="Button led active">
							<Button led active={latched} onClick={() => setLatched(!latched)}>
								Syntax
							</Button>
						</Example>
						<Example name='Button variant="cap"'>
							<Button variant="cap" aria-label="Reload">
								↻
							</Button>
						</Example>
						<Example name='Button size="icon"'>
							<Button size="icon" aria-label="Next">
								<Icon name="next" />
							</Button>
						</Example>
						<Example name="Button disabled">
							<Button disabled>Older</Button>
						</Example>
						<Example name='Button variant="ghost"'>
							<Button variant="ghost">
								<Icon name="copy" /> Ghost
							</Button>
						</Example>
						<Example name="CopyButton">
							<CopyButton value="9f2c1a" label="Copy id" />
						</Example>
						<Example name="SegmentedTabs">
							<SegmentedTabs
								value={mode}
								onChange={setMode}
								options={[
									{
										value: "pretty",
										label: <Icon name="text" />,
										title: "Pretty",
									},
									{
										value: "json",
										label: <Icon name="braces" />,
										title: "JSON",
									},
								]}
							/>
						</Example>
						<Example name="Counter action={<Button variant=flush>}">
							<Counter
								value={1284}
								caption="Found"
								stacked
								action={
									<Button variant="flush" aria-label="Export">
										<Icon name="download" size={8} />
									</Button>
								}
							/>
						</Example>
					</Row>
					<Screen
						title="Keys on glass"
						className="mt-5"
						bodyClassName="flex flex-wrap items-center gap-4 p-3"
					>
						<Example name="Button">
							<Button>Open</Button>
						</Example>
						<Example name="FoldKey">
							<FoldKey
								open={!folded}
								label="Fold"
								onClick={() => setFolded(!folded)}
							/>
						</Example>
						<Example name='Button variant="link"'>
							<Button variant="link">session-7f21</Button>
						</Example>
						<Example name='Button variant="inline"'>
							<Button variant="inline">ada@example.com</Button>
						</Example>
						<Example name="Disclosure">
							<Disclosure open={open} onClick={() => setOpen(!open)}>
								Input
							</Disclosure>
						</Example>
						<Example name="ChipList">
							<ChipList items={["prod", "beta", "eval"]} onSelect={() => {}} />
						</Example>
					</Screen>
				</Module>

				<Module title="Controls">
					<Row>
						<Example name="SearchField">
							<div className="w-[28rem] max-w-full">
								<SearchField
									value={query}
									onSubmit={setQuery}
									placeholder="name:chat latency:>2000"
									fields={[
										{ field: "name", help: "Trace name" },
										{ field: "user", help: "User id" },
									]}
								/>
							</div>
						</Example>
						<Example name="GlassInput">
							<GlassInput
								caption="Go to"
								type="datetime-local"
								aria-label="Go to"
							/>
						</Example>
						<Example name="PresetBrowser">
							<PresetBrowser
								label="Environment"
								value={env}
								options={ENVIRONMENTS}
								onChange={setEnv}
							/>
						</Example>
					</Row>
					<div className="mt-5">
						<Row>
							<Legend label="Knob look=alu">
								<Knob
									label="Range"
									size={46}
									options={RANGES}
									value={range}
									onChange={setRange}
									defaultValue="7d"
								/>
							</Legend>
							<Legend label="Knob look=bakelite">
								<Knob
									label="Level"
									look="bakelite"
									size={46}
									value={level}
									onChange={setLevel}
									step={0.01}
									format={(v) => `${Math.round(v * 100)}%`}
								/>
							</Legend>
							<Legend label="Knob look=glass">
								<Knob
									label="Level"
									look="glass"
									size={46}
									value={level}
									onChange={setLevel}
									step={0.01}
									format={(v) => `${Math.round(v * 100)}%`}
								/>
							</Legend>
							<Legend label="Fader">
								<Fader
									label="Level"
									value={level}
									onChange={setLevel}
									step={0.01}
									length={110}
								/>
							</Legend>
							<Legend label="Toggle">
								<Toggle
									label="Errors"
									on="Only"
									off="All"
									checked={errorsOnly}
									onChange={setErrorsOnly}
								/>
							</Legend>
						</Row>
					</div>
				</Module>

				<RackRow>
					<Module title="Displays" className="min-w-0 flex-1">
						<Row>
							<Example name='Lcd kind="seg" tint'>
								<div className="flex gap-2">
									<Lcd value="42.17" cells={5} size={20} />
									<Lcd value="1.84" cells={4} size={20} tint="green" />
									<Lcd value="0.4" cells={3} size={20} tint="red" />
								</div>
							</Example>
							<Example name='Lcd kind="dot"'>
								<Lcd
									kind="dot"
									value="CLAUDE-SONNET-5-5"
									size={14}
									tint="blue"
								/>
							</Example>
							<Example name="Readout">
								<div className="grid w-80 grid-cols-3 gap-4">
									<Readout label="Traces" reading={segCount(12480)} size={20} />
									<Readout
										label="Time"
										reading={segDuration(1840)}
										size={20}
										tint="green"
									/>
									<Readout
										label="Cost"
										reading={segCost(42.17)}
										size={20}
										tint="blue"
									/>
								</div>
							</Example>
							<Example name="Strip">
								<div className="flex gap-2">
									<Strip>gpt-4o</Strip>
									<Strip tint="blue">1.2K tok</Strip>
									<Strip tint="red" dot>
										NO SIGNAL
									</Strip>
								</div>
							</Example>
							<Example name="NamePlate level">
								<NamePlate level="ERROR" className="w-72">
									agent.tool_call
								</NamePlate>
							</Example>
						</Row>
					</Module>
					<Module title="Lamps and meters" className="min-w-0 flex-1">
						<Row>
							<Example name="Led color">
								<div className="flex gap-3">
									<Led on />
									<Led on color="amber" />
									<Led on color="red" />
									<Led on color="blue" blink />
									<Led on={false} />
								</div>
							</Example>
							<Example name="LevelLed">
								<div className="flex gap-4">
									<LevelLed level="DEFAULT" />
									<LevelLed level="WARNING" />
									<LevelLed level="ERROR" />
								</div>
							</Example>
							<Example name="LedLadder">
								<div className="w-48">
									<LedLadder value={level} segments={20} label="Level" />
								</div>
							</Example>
							<Example name="VuMeter">
								<VuMeter label="Volume" value={level} width={180} />
							</Example>
						</Row>
					</Module>
				</RackRow>

				<Module title="Data">
					<div className="grid gap-5 lg:grid-cols-2">
						<Example name="TableScreen + TableRow onOpen">
							<TableScreen className="w-full">
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Trace</TableHead>
											<TableHead className="text-right">Time</TableHead>
											<TableHead className="text-right">Cost</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{TRACES.map((t) => (
											<TableRow key={t.id} onOpen={() => {}}>
												<TableCell className="font-medium">{t.name}</TableCell>
												<TableCell className="text-right">{t.ms}</TableCell>
												<TableCell className="text-cost text-right">
													{t.cost}
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</TableScreen>
						</Example>
						<Example name="ScreenGroup + Screen title">
							<ScreenGroup className="w-full">
								<Screen bodyClassName="grid grid-cols-2 gap-x-6 p-3">
									<Field label="Traces">12</Field>
									<Field label="Errors">0</Field>
								</Screen>
								<Screen title="Conversation" bodyClassName="p-3">
									<span className="text-body">coding-agent</span>
								</Screen>
							</ScreenGroup>
						</Example>
						<Example name="Screen title meta + Field">
							<Screen
								title="Session"
								meta={<Counter value={3} caption="Traces" />}
								bodyClassName="grid grid-cols-2 gap-x-6 gap-y-3 p-3"
								className="w-full"
							>
								<Field label="First seen">Dec 22, 09:14</Field>
								<Field label="User">
									<Button variant="link">ada@example.com</Button>
								</Field>
								<Field label="Tokens">4,210</Field>
								<Field label="Cost">
									<span className="text-cost">$0.0042</span>
								</Field>
							</Screen>
						</Example>
						<Example name="Transport">
							<Transport
								total={420}
								limit={50}
								offset={offset}
								onChange={setOffset}
							/>
						</Example>
						<Example name="CursorTransport">
							<CursorTransport onOlder={() => {}} />
						</Example>
						<Example name='Resizer variant="column"'>
							<Screen className="relative w-full" bodyClassName="flex h-16">
								<div
									className="flex items-center border-line border-r px-3 text-dim text-body"
									style={{ width: column.width }}
								>
									Drag the edge
								</div>
								<Resizer
									label="Column width"
									width={column.width}
									min={120}
									max={360}
									onChange={column.setWidth}
									onCommit={column.commit}
									onReset={column.reset}
									style={{ left: column.width - 4 }}
								/>
							</Screen>
						</Example>
					</div>
				</Module>

				<Module title="States and overlays">
					<div className="grid gap-5 lg:grid-cols-3">
						<Example name="SignalState">
							<SignalState state="empty" title="No match">
								Change the search.
							</SignalState>
						</Example>
						<Example name='SignalState state="error"'>
							<SignalState state="error" title="No signal" onRetry={() => {}}>
								Request failed (502)
							</SignalState>
						</Example>
						<Example name='SignalState surface="glass"'>
							<Screen className="w-full">
								<SignalState state="loading" title="Loading" surface="glass" />
							</Screen>
						</Example>
						<Example name="Popover">
							<Popover>
								<PopoverTrigger asChild>
									<Button>Open popover</Button>
								</PopoverTrigger>
								<PopoverContent className="w-80">
									<Screen bodyClassName="grid grid-cols-2 gap-3 p-3">
										<Field label="Score">0.92</Field>
										<Field label="Source">API</Field>
									</Screen>
								</PopoverContent>
							</Popover>
						</Example>
					</div>
				</Module>
			</div>
		</HardwareRoot>
	);
}
