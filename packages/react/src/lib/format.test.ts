import { expect, test } from "bun:test";
import {
	formatClock,
	formatCost,
	formatDuration,
	formatTick,
} from "./format.js";

test("formatCost uses plain decimals", () => {
	expect(formatCost(0.000051)).toBe("$0.000051");
	expect(formatCost(0.00128)).toBe("$0.00128");
	expect(formatCost(0.25)).toBe("$0.25");
	expect(formatCost(0.123456)).toBe("$0.123");
	expect(formatCost(12.5)).toBe("$12.50");
	expect(formatCost(0)).toBe("$0");
	expect(formatCost(1e-9)).toBe("<$0.000001");
	expect(formatCost(null)).toBe("–");
});

test("formatDuration", () => {
	expect(formatDuration(53)).toBe("53ms");
	expect(formatDuration(2500)).toBe("2.50s");
	expect(formatDuration(125_000)).toBe("2m 5s");
});

test("formatTick drops unneeded digits", () => {
	expect(formatTick(0, 5000)).toBe("0");
	expect(formatTick(5000, 5000)).toBe("5s");
	expect(formatTick(400, 200)).toBe("400ms");
	expect(formatTick(2500, 500)).toBe("2.5s");
	expect(formatTick(7500, 2500)).toBe("7.5s");
	expect(formatTick(120_000, 60_000)).toBe("2m");
});

test("formatClock shows the time of day for today and the date for other days", () => {
	const now = new Date(2026, 11, 22, 15, 0, 0).getTime();
	const today = new Date(2026, 11, 22, 9, 5, 7).toISOString();
	const earlier = new Date(2026, 11, 21, 23, 40, 3).toISOString();
	expect(formatClock(today, now)).toMatch(/09.05.07/);
	expect(formatClock(earlier, now)).toMatch(/21/);
	expect(formatClock(earlier, now)).toMatch(/23.40/);
	expect(formatClock(earlier, now)).not.toMatch(/23.40.03/);
	expect(formatClock(null, now)).toBe("–");
});
