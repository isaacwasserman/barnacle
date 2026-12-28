import type { ReactNode } from "react";
import { Button } from "./button.js";
import { Label } from "./label.js";
import { Lcd } from "./lcd.js";
import { Led } from "./led.js";
import { Strip } from "./strip.js";

/**
 * An empty, loading, or failed state: a status LED and a dot-matrix line. On
 * glass, the text shows on the screen itself, without LCD windows.
 */
export function SignalState({
	state,
	title,
	surface = "panel",
	children,
	onRetry,
}: {
	state: "empty" | "loading" | "error";
	title: string;
	surface?: "panel" | "glass";
	children?: ReactNode;
	onRetry?: () => void;
}) {
	const tint = state === "error" ? "red" : "blue";
	return (
		<div
			data-slot="signal-state"
			role={state === "error" ? "alert" : "status"}
			className="flex flex-col items-center gap-3 py-12 text-center"
		>
			<div className="flex items-center gap-3">
				<Led
					on={state !== "empty"}
					blink={state === "loading"}
					color={state === "error" ? "red" : "amber"}
				/>
				{surface === "glass" ? (
					<Label tone="bright" className="hw-glow-text">
						{title}
					</Label>
				) : (
					<Lcd
						kind="dot"
						value={title.toUpperCase()}
						size={12}
						tint={tint}
						className="px-2 py-0.5"
					/>
				)}
			</div>
			{children ? (
				surface === "glass" ? (
					<p className="max-w-md text-dim text-body">{children}</p>
				) : (
					<Strip tint={tint} layout="block" dot className="max-w-md">
						{children}
					</Strip>
				)
			) : null}
			{onRetry ? <Button onClick={onRetry}>Retry</Button> : null}
		</div>
	);
}
