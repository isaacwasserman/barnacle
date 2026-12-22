import type { ComponentProps, KeyboardEvent } from "react";
import { cn } from "../lib/utils.js";

/** Props that make an element open something by click, Enter, or Space. */
export function rowAction(open: () => void) {
	return {
		tabIndex: 0,
		onClick: open,
		onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
			if (event.target !== event.currentTarget) return;
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			open();
		},
	};
}

/** A table on a glass display. Put it in a `Screen`. */
export function Table({ className, ...props }: ComponentProps<"table">) {
	return (
		<table
			data-slot="table"
			className={cn("w-full text-sm", className)}
			{...props}
		/>
	);
}

export function TableHeader(props: ComponentProps<"thead">) {
	return <thead data-slot="table-header" {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
	return (
		<tbody
			data-slot="table-body"
			className={cn("[&>tr:last-child]:border-b-0", className)}
			{...props}
		/>
	);
}

/** A row. With `onOpen`, a click, Enter, or Space on it opens something. */
export function TableRow({
	className,
	onOpen,
	...props
}: ComponentProps<"tr"> & { onOpen?: () => void }) {
	return (
		<tr
			data-slot="table-row"
			className={cn("border-line border-b", onOpen && "hw-row", className)}
			{...(onOpen ? rowAction(onOpen) : {})}
			{...props}
		/>
	);
}

/** A column label, printed small on the glass. */
export function TableHead({ className, ...props }: ComponentProps<"th">) {
	return (
		<th
			data-slot="table-head"
			className={cn("hw-th px-3 py-1.5", className)}
			{...props}
		/>
	);
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
	return (
		<td
			data-slot="table-cell"
			className={cn("px-3 py-1.5", className)}
			{...props}
		/>
	);
}
