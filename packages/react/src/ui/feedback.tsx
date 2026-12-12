import { AlertCircle, Inbox, Loader2 } from "lucide-react";
import type * as React from "react";
import { cn } from "../lib/utils.js";
import { Button } from "./button.js";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("animate-pulse rounded-md bg-muted", className)}
			{...props}
		/>
	);
}

export function Spinner({ className }: { className?: string }) {
	return (
		<Loader2
			className={cn("size-4 animate-spin text-muted-foreground", className)}
			aria-label="Loading"
		/>
	);
}

export function EmptyState({
	title,
	children,
}: { title: string; children?: React.ReactNode }) {
	return (
		<div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
			<Inbox className="size-8 text-muted-foreground" />
			<div className="text-sm font-medium">{title}</div>
			{children ? (
				<div className="max-w-md text-sm text-muted-foreground">{children}</div>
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
			className="flex items-center gap-3 rounded-lg border border-border bg-status-error-surface px-4 py-3 text-sm text-status-error"
		>
			<AlertCircle className="size-4 shrink-0" />
			<span className="flex-1">{message}</span>
			{onRetry ? (
				<Button variant="outline" size="sm" onClick={onRetry}>
					Retry
				</Button>
			) : null}
		</div>
	);
}
