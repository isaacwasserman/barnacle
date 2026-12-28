import { expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { clampStep } from "./use-slider.js";

if (!GlobalRegistrator.isRegistered)
	GlobalRegistrator.register({ url: "http://localhost/app" });
const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Knob } = await import("./knob.js");

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("clampStep snaps to the step and stays in range", () => {
	const range = { min: 10, max: 200, step: 10 };
	expect(clampStep(54, range)).toBe(50);
	expect(clampStep(56, range)).toBe(60);
	expect(clampStep(-5, range)).toBe(10);
	expect(clampStep(999, range)).toBe(200);
	expect(clampStep(0.30000000000000004, { min: 0, max: 1, step: 0.1 })).toBe(
		0.3,
	);
});

const RANGES = [
	{ value: "1h", label: "1H" },
	{ value: "7d", label: "7D" },
	{ value: "30d", label: "30D" },
] as const;

function Selector() {
	const [range, setRange] = useState<string>("7d");
	return (
		<Knob
			label="Range"
			options={RANGES}
			value={range}
			onChange={setRange}
			defaultValue="7d"
		/>
	);
}

test("a selector knob moves one detent per key and resets on double-click", async () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(<Selector />));
	const knob = host.querySelector<HTMLElement>('[role="slider"]');
	if (!knob) throw new Error("no slider");
	expect(knob.getAttribute("aria-valuetext")).toBe("7D");

	const press = (key: string) =>
		act(async () => {
			knob.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
		});
	await press("ArrowUp");
	expect(knob.getAttribute("aria-valuetext")).toBe("30D");
	await press("ArrowUp");
	expect(knob.getAttribute("aria-valuetext")).toBe("30D");
	await press("Home");
	expect(knob.getAttribute("aria-valuetext")).toBe("1H");

	await act(async () => {
		knob.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
	});
	expect(knob.getAttribute("aria-valuetext")).toBe("7D");
	await act(async () => root.unmount());
	host.remove();
});

test("a click on a selector knob moves to the next option and wraps", async () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(<Selector />));
	const knob = host.querySelector<HTMLElement>('[role="slider"]');
	if (!knob) throw new Error("no slider");
	knob.setPointerCapture = () => {};
	const click = () =>
		act(async () => {
			for (const type of ["pointerdown", "pointerup"])
				knob.dispatchEvent(
					new PointerEvent(type, { bubbles: true, button: 0, clientY: 50 }),
				);
		});
	await click();
	expect(knob.getAttribute("aria-valuetext")).toBe("30D");
	await click();
	expect(knob.getAttribute("aria-valuetext")).toBe("1H");
	await act(async () => root.unmount());
	host.remove();
});
