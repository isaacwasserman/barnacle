import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react";

export type SliderRange = {
	value: number;
	min: number;
	max: number;
	step: number;
	onChange: (value: number) => void;
};

export function clampStep(
	raw: number,
	{ min, max, step }: Omit<SliderRange, "value" | "onChange">,
) {
	const snapped = Math.round((raw - min) / step) * step + min;
	return Math.min(max, Math.max(min, Number(snapped.toFixed(10))));
}

/** Keyboard and wheel input for any `role="slider"` control. */
export function useSliderKeys(
	ref: RefObject<HTMLElement | null>,
	range: SliderRange,
) {
	const latest = useRef(range);
	latest.current = range;

	const set = (raw: number) => {
		const r = latest.current;
		const next = clampStep(raw, r);
		if (next !== r.value) r.onChange(next);
	};

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		// React's onWheel is passive, so it cannot stop the page from scrolling.
		const onWheel = (event: WheelEvent) => {
			if (document.activeElement !== el && !el.matches(":hover")) return;
			event.preventDefault();
			const r = latest.current;
			const direction = event.deltaY < 0 || event.deltaX > 0 ? 1 : -1;
			const next = clampStep(r.value + direction * r.step, r);
			if (next !== r.value) r.onChange(next);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [ref]);

	const onKeyDown = (event: KeyboardEvent) => {
		const { value, min, max, step } = latest.current;
		const big = Math.max(step, (max - min) / 10);
		const moves: Record<string, number> = {
			ArrowUp: value + step,
			ArrowRight: value + step,
			ArrowDown: value - step,
			ArrowLeft: value - step,
			PageUp: value + big,
			PageDown: value - big,
			Home: min,
			End: max,
		};
		const next = moves[event.key];
		if (next === undefined) return;
		event.preventDefault();
		set(next);
	};

	return { set, onKeyDown };
}
