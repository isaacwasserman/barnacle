import { expect, test } from "bun:test";
import { unscopedRules } from "./scope-css.ts";

test("every rule in dist/styles.css stays inside .barnacle-hw", async () => {
	const styles = Bun.file(new URL("../dist/styles.css", import.meta.url));
	expect(await styles.exists()).toBe(true);
	const css = await styles.text();
	expect(css).toContain(".flex:where(.barnacle-hw,.barnacle-hw *)");
	expect(unscopedRules(css)).toEqual([]);
});
