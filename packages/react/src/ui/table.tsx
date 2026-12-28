import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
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

/**
 * A glass display for a table with a header: the column labels are printed on
 * the panel, and the glass starts under them.
 */
export function TableScreen({
	children,
	className,
	bodyClassName,
}: {
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<div data-slot="table-screen" className={cn("hw-table-screen", className)}>
			<div className={cn("overflow-x-auto", bodyClassName)}>{children}</div>
		</div>
	);
}

/** A table, in a `TableScreen`, or in a `Screen` when it has no header. */
export function Table({ className, ...props }: ComponentProps<"table">) {
	return (
		<table
			data-slot="table"
			className={cn("w-full text-body", className)}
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

/** A column label, printed small on the panel above the glass. */
export function TableHead({ className, ...props }: ComponentProps<"th">) {
	return (
		<th
			data-slot="table-head"
			className={cn("hw-th px-3 py-1.5 text-left", className)}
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
