import {
	type Rule,
	type Selector,
	type SelectorComponent,
	transform,
} from "lightningcss";

/**
 * Keeps the precompiled stylesheet inside the portal. Every selector's subject
 * gets `:where(.barnacle-hw, .barnacle-hw *)`, so a rule matches only a portal
 * root or an element in one, and its specificity does not change. A host that
 * loads the sheet keeps its own `.hidden`, `.flex`, and so on.
 */

const ROOT_CLASS = "barnacle-hw";

const rootClass: SelectorComponent = { type: "class", name: ROOT_CLASS };
const inRoot: SelectorComponent = {
	type: "pseudo-class",
	kind: "where",
	selectors: [
		[rootClass],
		[
			rootClass,
			{ type: "combinator", value: "descendant" },
			{ type: "universal" },
		],
	],
};
const rootOnly: Selector = [
	{ type: "pseudo-class", kind: "where", selectors: [[rootClass]] },
];

/** Rules that match no element. Their names (fonts, `hw-*` keyframes, `--tw-*` properties) stay global. */
const GLOBAL_RULES = new Set(["font-face", "keyframes", "property"]);
const GROUP_RULES = new Set([
	"media",
	"supports",
	"container",
	"layer-block",
	"layer-statement",
]);

function isCombinator(c: SelectorComponent) {
	return c.type === "combinator";
}

/** True if the compound is a portal root, or a portal root or one of its elements. */
function compoundInScope(compound: SelectorComponent[]): boolean {
	return compound.some(
		(c) =>
			(c.type === "class" && c.name === ROOT_CLASS) ||
			(c.type === "pseudo-class" &&
				(c.kind === "where" || c.kind === "is") &&
				c.selectors.every(isScoped)),
	);
}

/** True if every element the selector matches is a portal root or in one. */
export function isScoped(selector: Selector): boolean {
	let end = selector.length;
	for (let i = selector.length - 1; i >= -1; i--) {
		const c = selector[i];
		if (c && !isCombinator(c)) continue;
		if (compoundInScope(selector.slice(i + 1, end))) return true;
		if (!c || c.type !== "combinator") return false;
		if (c.value !== "descendant" && c.value !== "child") return false;
		end = i;
	}
	return false;
}

function isDocumentRoot(selector: Selector) {
	return (
		selector.length > 0 &&
		selector.every(
			(c) =>
				c.type === "pseudo-class" && (c.kind === "root" || c.kind === "host"),
		)
	);
}

function scopeSelector(selector: Selector): Selector {
	if (isDocumentRoot(selector)) return rootOnly;
	if (isScoped(selector)) return selector;
	const subject = selector.findLastIndex(isCombinator) + 1;
	const pseudoElement = selector.findIndex(
		(c, i) => i >= subject && c.type === "pseudo-element",
	);
	const at = pseudoElement === -1 ? selector.length : pseudoElement;
	return [...selector.slice(0, at), inRoot, ...selector.slice(at)];
}

/** Scopes every style rule in the compiled stylesheet to the portal root. */
export function scopeCss(css: string): string {
	const { code } = transform({
		filename: "styles.css",
		code: Buffer.from(css),
		minify: true,
		// Only selectors: a whole rule does not survive the round trip through lightningcss.
		visitor: { Selector: scopeSelector },
	});
	return code.toString();
}

/** Lists each rule that can style an element outside a portal root. */
export function unscopedRules(css: string): string[] {
	const found: string[] = [];
	const check = (rule: Rule) => {
		if (rule.type === "style") {
			for (const selector of rule.value.selectors)
				if (!isScoped(selector)) found.push(JSON.stringify(selector));
		} else if (!GLOBAL_RULES.has(rule.type) && !GROUP_RULES.has(rule.type)) {
			found.push(`@${rule.type}`);
		}
	};
	transform({
		filename: "styles.css",
		code: Buffer.from(css),
		visitor: { Rule: check },
	});
	return found;
}
