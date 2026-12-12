import type * as React from "react";
import { cn } from "../lib/utils.js";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"flex flex-col gap-4 rounded-lg border border-border bg-card py-4 text-card-foreground shadow-xs",
				className,
			)}
			{...props}
		/>
	);
}

export function CardHeader({
	className,
	...props
}: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("flex items-center justify-between gap-2 px-4", className)}
			{...props}
		/>
	);
}

export function CardTitle({
	className,
	...props
}: React.ComponentProps<"div">) {
	return <div className={cn("text-sm font-semibold", className)} {...props} />;
}

export function CardContent({
	className,
	...props
}: React.ComponentProps<"div">) {
	return <div className={cn("px-4", className)} {...props} />;
}
