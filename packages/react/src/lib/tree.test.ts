import { expect, test } from "bun:test";
import type { Observation } from "@barnacle/core/client";
import { buildTree, flattenTree } from "./tree.js";

const obs = (id: string, parent: string | null, start: string) =>
	({
		id,
		parentObservationId: parent,
		startTime: `2026-01-01T00:00:0${start}.000Z`,
	}) as Observation;

test("builds a sorted tree and treats orphans as roots", () => {
	const roots = buildTree([
		obs("c", "a", "3"),
		obs("a", null, "0"),
		obs("b", "a", "1"),
		obs("x", "missing", "2"),
	]);
	expect(roots.map((r) => r.observation.id)).toEqual(["a", "x"]);
	expect(
		flattenTree(roots, new Set()).map((n) => [n.observation.id, n.depth]),
	).toEqual([
		["a", 0],
		["b", 1],
		["c", 1],
		["x", 0],
	]);
	expect(
		flattenTree(roots, new Set(["a"])).map((n) => n.observation.id),
	).toEqual(["a", "x"]);
});
