import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Lcd } from "./lcd.js";

test("a segment display pads the value with empty boxes, not characters", () => {
	const html = renderToStaticMarkup(<Lcd value="1.39" cells={6} />);
	expect(html).toContain(
		'<span class="inline-block" style="width:2.448em"></span>1.39</span>',
	);
	expect(html).toContain(">8888.88</span>");
	expect(html).not.toContain("!");
});

test("a segment display keeps a space in the value one digit wide", () => {
	const html = renderToStaticMarkup(<Lcd value="1 2" />);
	expect(html).toContain(
		'1<span class="inline-block" style="width:0.816em"></span>2</span>',
	);
});
