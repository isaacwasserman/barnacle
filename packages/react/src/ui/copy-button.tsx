import { useState } from "react";
import { Button } from "./button.js";
import { Icon } from "./icon.js";

/**
 * An icon key that copies `value` to the clipboard: strings as they are,
 * other values as JSON.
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
			data-slot="copy-button"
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
			<Icon name={copied ? "check" : "copy"} size={16} />
		</Button>
	);
}
