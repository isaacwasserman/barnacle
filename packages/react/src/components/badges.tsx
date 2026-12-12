import type { Level, ObservationType } from "@barnacle/core/client";
import {
	AlertTriangle,
	Binary,
	Bot,
	Bug,
	CircleAlert,
	Gauge,
	Layers,
	Link2,
	type LucideIcon,
	Search,
	Shield,
	Sparkles,
	Wrench,
	Zap,
} from "lucide-react";
import { cn } from "../lib/utils.js";
import { Badge } from "../ui/badge.js";

const TYPE_STYLE: Record<
	ObservationType,
	{ icon: LucideIcon; tone: string; bar: string }
> = {
	SPAN: { icon: Layers, tone: "text-type-span", bar: "bg-type-span" },
	GENERATION: {
		icon: Sparkles,
		tone: "text-type-generation",
		bar: "bg-type-generation",
	},
	EVENT: { icon: Zap, tone: "text-type-event", bar: "bg-type-event" },
	AGENT: { icon: Bot, tone: "text-type-agent", bar: "bg-type-agent" },
	TOOL: { icon: Wrench, tone: "text-type-tool", bar: "bg-type-tool" },
	CHAIN: { icon: Link2, tone: "text-type-other", bar: "bg-type-other" },
	RETRIEVER: { icon: Search, tone: "text-type-other", bar: "bg-type-other" },
	EVALUATOR: { icon: Gauge, tone: "text-type-other", bar: "bg-type-other" },
	EMBEDDING: { icon: Binary, tone: "text-type-other", bar: "bg-type-other" },
	GUARDRAIL: { icon: Shield, tone: "text-type-other", bar: "bg-type-other" },
};

export function typeStyle(type: ObservationType) {
	return TYPE_STYLE[type] ?? TYPE_STYLE.SPAN;
}

export function TypeIcon({
	type,
	className,
}: { type: ObservationType; className?: string }) {
	const { icon: Icon, tone } = typeStyle(type);
	return (
		<Icon className={cn("size-3.5 shrink-0", tone, className)} aria-hidden />
	);
}

export function TypeBadge({ type }: { type: ObservationType }) {
	return (
		<Badge variant="outline" className="gap-1 font-normal">
			<TypeIcon type={type} />
			{type.toLowerCase()}
		</Badge>
	);
}

export function LevelBadge({
	level,
	hideDefault = true,
}: { level: Level; hideDefault?: boolean }) {
	if (level === "ERROR")
		return (
			<Badge variant="error">
				<CircleAlert aria-hidden />
				error
			</Badge>
		);
	if (level === "WARNING")
		return (
			<Badge variant="warning">
				<AlertTriangle aria-hidden />
				warning
			</Badge>
		);
	if (level === "DEBUG")
		return (
			<Badge variant="outline">
				<Bug aria-hidden />
				debug
			</Badge>
		);
	return hideDefault ? null : <Badge variant="outline">default</Badge>;
}

export function Tags({
	tags,
	onSelect,
}: { tags: string[]; onSelect?: (tag: string) => void }) {
	if (!tags.length) return null;
	return (
		<span className="inline-flex flex-wrap gap-1">
			{tags.map((tag) =>
				onSelect ? (
					<button
						key={tag}
						type="button"
						onClick={(e) => {
							e.stopPropagation();
							onSelect(tag);
						}}
					>
						<Badge variant="secondary" className="hover:bg-accent">
							{tag}
						</Badge>
					</button>
				) : (
					<Badge key={tag} variant="secondary">
						{tag}
					</Badge>
				),
			)}
		</span>
	);
}
