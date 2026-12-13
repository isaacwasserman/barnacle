import type * as React from "react";
import { cn } from "../lib/utils.js";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
	return (
		<div className="relative w-full overflow-x-auto">
			<table className={cn("w-full text-sm", className)} {...props} />
		</div>
	);
}

export function TableHeader({
	className,
	...props
}: React.ComponentProps<"thead">) {
	return (
		<thead
			className={cn("[&_tr]:border-b-2 [&_tr]:border-line", className)}
			{...props}
		/>
	);
}

export function TableBody(props: React.ComponentProps<"tbody">) {
	return <tbody {...props} />;
}

export function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
	return (
		<tr
			className={cn(
				"border-b border-line transition-colors hover:bg-raise",
				className,
			)}
			{...props}
		/>
	);
}

export function TableHead({ className, ...props }: React.ComponentProps<"th">) {
	return (
		<th
			className={cn(
				"h-9 px-3 pb-1.5 text-left align-bottom text-xs font-normal whitespace-nowrap text-dim first:pl-4 last:pr-4",
				className,
			)}
			{...props}
		/>
	);
}

export function TableCell({ className, ...props }: React.ComponentProps<"td">) {
	return (
		<td
			className={cn(
				"h-11 px-3 py-2 align-middle first:pl-4 last:pr-4",
				className,
			)}
			{...props}
		/>
	);
}
