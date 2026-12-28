import { useNav } from "../lib/portal-state.js";
import { TIME_RANGES } from "../lib/time-range.js";
import { Knob } from "../ui/knob.js";

const RANGE_OPTIONS = TIME_RANGES.map((r) => ({
	value: r.value,
	label: r.value === "all" ? "ALL" : r.value.toUpperCase(),
}));

/** The time range of the portal's scope, for a view's filter row. */
export function RangeKnob() {
	const { scope, setScope } = useNav();
	return (
		<Knob
			label="Range"
			hideLabel
			size={30}
			options={RANGE_OPTIONS}
			value={scope.range}
			onChange={(range: string) => setScope({ range })}
			defaultValue="7d"
		/>
	);
}
