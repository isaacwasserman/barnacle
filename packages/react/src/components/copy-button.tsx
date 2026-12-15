import { useState } from "react";
import { Button } from "../ui/button.js";
import { Glyph } from "./glyph.js";

/**
 * An icon button that copies `value` to the clipboard: strings as they are,
 * other values as JSON. `label` names the button and gives it a frame.
 */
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
			size="icon"
			className="size-6"
			aria-label={copied ? "Copied" : (label ?? "Copy")}
			title={label ?? "Copy"}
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
		</Button>
	);
}
