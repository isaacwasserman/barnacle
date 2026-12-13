import { expect, test } from "bun:test";
import { parseBlocks } from "./markdown.js";

test("parseBlocks finds code fences, lists, headings, and paragraphs", () => {
	const text = [
		"## Fix",
		"The run **failed**.",
		"",
		"1. Retry",
		"2. Check `limits`",
		"   with care",
		"- one",
		"```json",
		'{ "a": 1 }',
		"```",
		"Done.",
	].join("\n");
	expect(parseBlocks(text)).toEqual([
		{ kind: "heading", text: "Fix" },
		{ kind: "paragraph", text: "The run **failed**." },
		{
			kind: "list",
			ordered: true,
			items: ["Retry", "Check `limits` with care"],
		},
		{ kind: "list", ordered: false, items: ["one"] },
		{ kind: "code", text: '{ "a": 1 }' },
		{ kind: "paragraph", text: "Done." },
	]);
});
