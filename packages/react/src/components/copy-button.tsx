import { useState } from "react";
import { Button } from "../ui/button.js";
import { Glyph } from "./glyph.js";

/** Copies `value` to the clipboard: strings as they are, other values as JSON. */
export function CopyButton({
	value,
	label,
}: {
	value: unknown;
	label?: string;
}) {
	const [copied, setCopied] = useState(false);
	return (
		<Button
			variant={label ? "outline" : "ghost"}
			size={label ? "xs" : "icon"}
			className={label ? undefined : "size-6"}
			aria-label={label ? undefined : copied ? "Copied" : "Copy"}
			onClick={() => {
				const text =
					typeof value === "string" ? value : JSON.stringify(value, null, 2);
				navigator.clipboard?.writeText(text).then(() => {
					setCopied(true);
					setTimeout(() => setCopied(false), 1200);
				});
			}}
		>
			<Glyph name={copied ? "check" : "copy"} />
			{label ? (copied ? "Copied" : label) : null}
		</Button>
	);
}
