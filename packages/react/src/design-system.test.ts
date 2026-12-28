import { expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory()
			? walk(path)
			: /\.tsx$/.test(name)
				? [path]
				: [];
	});
}

const RULES: [string, RegExp][] = [
	[
		"raw palette class",
		/\b(text|bg|border|ring|fill|stroke|from|to|via)-(red|green|blue|amber|yellow|orange|purple|violet|emerald|teal|rose|indigo|sky|slate|gray|zinc|neutral|stone|cyan|lime|fuchsia|pink|white|black)(-\d{2,3})?\b/,
	],
	["dark: variant", /\bdark:/],
	["hex color", /#[0-9a-fA-F]{3,8}\b/],
	[
		"shadcn token",
		/\b(bg|text|border|ring|divide)-(background|foreground|muted|card|popover|primary|secondary|accent|destructive|input|border)(-foreground)?\b/,
	],
	["rounded corner", /\brounded(-[a-z0-9]+)?\b/],
	["Tailwind shadow", /\bshadow-(xs|sm|md|lg|xl|2xl|inner)\b/],
	["all-caps label", /\buppercase\b/],
	["letter spacing", /\btracking-/],
	["icon library", /from "lucide-react"/],
	[
		"text size outside the type scale (text-title, body, data, meta, tick)",
		/(^|[\s"'`:])text-(xs|sm|base|lg|[2-9]?xl|\[[^\]]+\])(?=[\s"'`]|$)/,
	],
];

/**
 * Classes that belong to a component in src/ui. Outside src/ui, use the
 * component, so each part has one implementation.
 */
const UI_ONLY: [string, RegExp][] = [
	[
		"skin class of a ui component",
		/\bhw-(button|silk|chip|lcd|led|strip|nameplate|popover|drawer|col-resize|panel-resize|input|segment|icon-key|fold-key|ghost|counter-group|transport|select-overlay|knob|fader|toggle|vu)\b/,
	],
	["Radix primitive", /from "@radix-ui\//],
	["color utility on silkscreen print", /hw-silk[^"]*\btext-(dim|ink|glow)\b/],
];

test("components use Barnacle tokens and hardware classes only", () => {
	const found: string[] = [];
	for (const file of walk(import.meta.dir)) {
		readFileSync(file, "utf8")
			.split("\n")
			.forEach((line, index) => {
				for (const [rule, pattern] of RULES) {
					if (pattern.test(line))
						found.push(
							`${rule}: ${file.slice(import.meta.dir.length + 1)}:${index + 1}`,
						);
				}
			});
	}
	expect(found).toEqual([]);
});

test("views build on src/ui components, not on their skin classes", () => {
	const ui = join(import.meta.dir, "ui");
	const found: string[] = [];
	for (const file of walk(import.meta.dir)) {
		if (file.startsWith(ui)) continue;
		readFileSync(file, "utf8")
			.split("\n")
			.forEach((line, index) => {
				for (const [rule, pattern] of UI_ONLY) {
					if (pattern.test(line))
						found.push(
							`${rule}: ${file.slice(import.meta.dir.length + 1)}:${index + 1}`,
						);
				}
			});
	}
	expect(found).toEqual([]);
});

test("the skin sets every --hw-* token that theme.css maps", () => {
	const theme = readFileSync(join(import.meta.dir, "theme.css"), "utf8");
	const skin = readFileSync(join(import.meta.dir, "ui/hardware.css"), "utf8");
	const tokens = [
		...new Set([...theme.matchAll(/var\(--hw-([a-z-]+)\)/g)].map((m) => m[1])),
	];
	const missing = tokens.filter((t) => !skin.includes(`--hw-${t}:`));
	expect(missing).toEqual([]);
});

test("each src/ui component marks its root with data-slot", () => {
	const ui = join(import.meta.dir, "ui");
	const missing = readdirSync(ui)
		.filter((name) => /\.tsx$/.test(name) && !/(test|catalog)\.tsx$/.test(name))
		.filter(
			(name) => !readFileSync(join(ui, name), "utf8").includes("data-slot"),
		);
	expect(missing).toEqual([]);
});
