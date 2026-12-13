import type * as React from "react";
import { Glyph } from "../components/glyph.js";
import { cn } from "../lib/utils.js";
import { Button } from "./button.js";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("bg-raise motion-safe:animate-pulse", className)}
			{...props}
		/>
	);
}

/** Three blocks that light in turn. */
export function Spinner({ className }: { className?: string }) {
	return (
		<output
			aria-label="Loading"
			className={cn("inline-flex gap-0.5", className)}
		>
			{[0, 150, 300].map((delay) => (
				<i
					key={delay}
					className="size-1.5 bg-ink-soft motion-safe:animate-pulse"
					style={{ animationDelay: `${delay}ms` }}
				/>
			))}
		</output>
	);
}

export function EmptyState({
	title,
	children,
}: { title: string; children?: React.ReactNode }) {
	return (
		<div className="flex flex-col items-center gap-1.5 px-4 py-14 text-center">
			<div className="font-pixel text-base">{title}</div>
			{children ? (
				<div className="max-w-md text-sm text-dim">{children}</div>
			) : null}
		</div>
	);
}

export function ErrorState({
	message,
	onRetry,
}: { message: string; onRetry?: () => void }) {
	return (
		<div
			role="alert"
			className="flex items-center gap-3 border-y-2 border-line py-3 text-sm text-error"
		>
			<Glyph name="error" />
			<span className="flex-1">{message}</span>
			{onRetry ? (
				<Button size="sm" onClick={onRetry}>
					Retry
				</Button>
			) : null}
		</div>
	);
}
