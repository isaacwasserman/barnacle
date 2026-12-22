import type { Level } from "@barnacle/core/client";
import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";
import { LevelLed } from "./led.js";

/** A channel name display: the name of the open item, with its level. */
export function NamePlate({
	children,
	level,
	className,
}: {
	children: ReactNode;
	level?: Level;
	className?: string;
}) {
	return (
		<div
			data-slot="name-plate"
			className={cn("hw-nameplate flex min-w-0 items-center gap-3", className)}
		>
			<span className="min-w-0 truncate">{children}</span>
			{level ? <LevelLed level={level} /> : null}
		</div>
	);
}
