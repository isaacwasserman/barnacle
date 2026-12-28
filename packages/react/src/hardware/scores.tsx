import type { Score } from "@barnacle/core/client";
import * as Popover from "@radix-ui/react-popover";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Glyph } from "../components/glyph.js";
import { IoView } from "../components/io-view.js";
import { type PortalClient, useAsync, useClient } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import type { PortalTheme } from "../lib/theme.js";
import { cn } from "../lib/utils.js";
import { Screen, tagHue } from "./parts.js";
import { HardwareLayer, HardwareRoot } from "./root.js";

const PAGE_LIMIT = 100;
const MAX_PAGES = 10;

/** Reads up to 1,000 scores, newest first, on the traces or the session. */
export async function loadScores(
	client: PortalClient,
	subject: { traceIds: string[] } | { sessionId: string },
): Promise<Score[]> {
	if ("traceIds" in subject && !subject.traceIds.length) return [];
	const filter =
		"traceIds" in subject
			? { traceId: subject.traceIds.join(",") }
			: { sessionId: subject.sessionId };
	const scores: Score[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const result = await client("/api/public/v3/scores", {
			query: {
				...filter,
				fields: "details,subject",
				limit: String(PAGE_LIMIT),
				cursor,
			},
		});
		scores.push(...result.data);
		cursor = result.meta.cursor;
		if (!cursor) break;
	}
	return scores;
}

/** The scores on a trace and its observations. `version` reads them again. */
export function useTraceScores(traceId: string, version = "") {
	const client = useClient();
	return useAsync(
		() => loadScores(client, { traceIds: [traceId] }),
		`${traceId}@${version}`,
	).data;
}

/** The scores on a session itself, not on its traces. */
export function useSessionScores(sessionId: string, version = "") {
	const client = useClient();
	return useAsync(
		() => loadScores(client, { sessionId }),
		`${sessionId}@${version}`,
	).data;
}

export function formatScoreValue(score: Pick<Score, "value">): string {
	const { value } = score;
	if (typeof value === "boolean") return value ? "True" : "False";
	if (typeof value === "number")
		return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
	return value;
}

export function observationIdOf(score: Score): string | null {
	return score.subject?.kind === "observation" ? score.subject.id : null;
}

/** The trace a score is on, directly or through one of its observations. */
export function traceIdOf(score: Score): string | null {
	const { subject } = score;
	if (subject?.kind === "trace") return subject.id;
	if (subject?.kind === "observation") return subject.traceId ?? null;
	return null;
}

/** A number, True or False, or a chip for a category. */
export function ScoreValue({ score }: { score: Score }) {
	if (typeof score.value === "string")
		return (
			<span
				className="hw-chip"
				style={{ "--chip-hue": tagHue(score.value) } as CSSProperties}
			>
				{score.value}
			</span>
		);
	return <span className="tabular-nums">{formatScoreValue(score)}</span>;
}

/** A button that opens the score's comment, subject, and metadata. */
function ScoreDetail({
	score,
	subjectOf,
	children,
}: {
	score: Score;
	subjectOf?: (score: Score) => ReactNode;
	children: ReactNode;
}) {
	const [theme, setTheme] = useState<PortalTheme>("dark");
	return (
		<Popover.Root>
			<Popover.Trigger asChild>
				<button
					type="button"
					data-score={score.name}
					className="inline-flex flex-none items-center gap-1.5 whitespace-nowrap"
					onPointerDown={(event) =>
						setTheme(
							event.currentTarget
								.closest(".barnacle-hw")
								?.getAttribute("data-theme") === "light"
								? "light"
								: "dark",
						)
					}
				>
					{children}
				</button>
			</Popover.Trigger>
			<Popover.Portal>
				<HardwareLayer>
					<Popover.Content
						className="hw-popover z-50 w-[min(26rem,calc(100vw-16px))]"
						align="start"
						sideOffset={6}
						collisionPadding={8}
					>
						{/* The popover is outside the portal's root, so it needs its own. */}
						<HardwareRoot theme={theme} className="hw-preview">
							<Screen bodyClassName="px-3">
								<ScoreList scores={[score]} subjectOf={subjectOf} />
							</Screen>
						</HardwareRoot>
					</Popover.Content>
				</HardwareLayer>
			</Popover.Portal>
		</Popover.Root>
	);
}

const PANEL_KEEP = 8;

function hasMetadata(score: Score): boolean {
	return Boolean(score.metadata && Object.keys(score.metadata).length);
}

/** The comment, clamped to two lines; a click shows all of it and the metadata. */
function ScoreComment({ score }: { score: Score }) {
	const [open, setOpen] = useState(false);
	if (!score.comment && !hasMetadata(score)) return <span />;
	return (
		<span className="flex min-w-0 flex-col gap-1">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
				className="flex min-w-0 items-baseline gap-2 text-left hover:text-ink"
			>
				<Glyph
					name="right"
					size={1.5}
					className={cn("w-2.5 flex-none text-dim", open && "rotate-90")}
				/>
				<span
					className={cn(
						"min-w-0 break-words whitespace-pre-wrap",
						!open && "line-clamp-2",
						!score.comment && "text-dim",
					)}
				>
					{score.comment ?? "Metadata"}
				</span>
			</button>
			{open ? (
				<span className="flex flex-col gap-1 pl-4.5">
					<span className="text-xs text-dim">
						{formatDateTime(score.timestamp)} · {score.source}
					</span>
					{hasMetadata(score) ? (
						<span className="flex flex-col text-xs">
							{Object.entries(score.metadata ?? {}).map(([key, value]) => (
								<span key={key} className="break-words">
									<span className="text-dim">{key}: </span>
									<span className="font-mono">{JSON.stringify(value)}</span>
								</span>
							))}
						</span>
					) : null}
				</span>
			) : null}
		</span>
	);
}

/**
 * The scores in a screen, one line for each, in order of name. A name that
 * shows more than once on one subject shows each score's time. `subjectOf`
 * names the observation a score is on.
 */
export function ScoresPanel({
	scores,
	subjectOf,
	className,
}: {
	scores: Score[];
	subjectOf?: (score: Score) => ReactNode;
	className?: string;
}) {
	const [showAll, setShowAll] = useState(false);
	if (!scores.length) return null;
	const keyOf = (score: Score) =>
		JSON.stringify([score.name, observationIdOf(score)]);
	const counts = new Map<string, number>();
	for (const score of scores)
		counts.set(keyOf(score), (counts.get(keyOf(score)) ?? 0) + 1);
	const sorted = [...scores].sort(
		(a, b) =>
			a.name.localeCompare(b.name) || b.timestamp.localeCompare(a.timestamp),
	);
	const hidden =
		!showAll && sorted.length > PANEL_KEEP + 1 ? sorted.length - PANEL_KEEP : 0;
	return (
		<Screen title="Scores" className={className}>
			<ul
				aria-label="Scores"
				className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 text-sm sm:grid-cols-[fit-content(16rem)_fit-content(10rem)_minmax(0,1fr)_auto]"
			>
				{(hidden ? sorted.slice(0, PANEL_KEEP) : sorted).map((score) => (
					<li
						key={score.id}
						data-score={score.name}
						className="hw-glass-line col-span-full grid grid-cols-subgrid items-baseline gap-y-1 border-b px-3 py-1.5 last:border-b-0"
					>
						<span className="truncate" title={score.name}>
							{score.name}
						</span>
						<ScoreValue score={score} />
						<span className="col-span-full min-w-0 sm:col-span-1">
							<ScoreComment score={score} />
						</span>
						<span className="col-span-full flex gap-3 text-xs whitespace-nowrap sm:col-span-1 sm:justify-end">
							{subjectOf?.(score)}
							{(counts.get(keyOf(score)) ?? 0) > 1 ? (
								<span className="text-dim">
									{formatDateTime(score.timestamp)}
								</span>
							) : null}
						</span>
					</li>
				))}
			</ul>
			{hidden ? (
				<button
					type="button"
					onClick={() => setShowAll(true)}
					className="hw-glass-line flex w-full items-center gap-2 border-t px-3 py-2 text-left text-[13px] text-dim hover:text-ink"
				>
					<Glyph name="right" size={1.5} className="w-2.5" />
					{hidden} more scores
				</button>
			) : null}
		</Screen>
	);
}

/**
 * The scores in one line of small text, each as its name and its value. With
 * `detailed`, a click on a score opens its details.
 */
export function ScoreReadings({
	scores,
	detailed,
	subjectOf,
	className,
}: {
	scores: Score[];
	detailed?: boolean;
	subjectOf?: (score: Score) => ReactNode;
	className?: string;
}) {
	if (!scores.length) return null;
	return (
		<span
			className={cn(
				"inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs",
				className,
			)}
		>
			{scores.map((score) =>
				detailed ? (
					<ScoreDetail key={score.id} score={score} subjectOf={subjectOf}>
						<span className="hw-glass-dim">{score.name}</span>
						<ScoreValue score={score} />
					</ScoreDetail>
				) : (
					<span
						key={score.id}
						data-score={score.name}
						className="inline-flex items-center gap-1.5 whitespace-nowrap"
						title={score.comment ?? undefined}
					>
						<span className="hw-glass-dim">{score.name}</span>
						<ScoreValue score={score} />
					</span>
				),
			)}
		</span>
	);
}

/**
 * The scores with their comments and metadata. `subjectOf` names the
 * observation a score is on, as a button that selects it.
 */
export function ScoreList({
	scores,
	subjectOf,
}: {
	scores: Score[];
	subjectOf?: (score: Score) => ReactNode;
}) {
	return (
		<ul className="flex flex-col">
			{scores.map((score) => {
				const metadata =
					score.metadata && Object.keys(score.metadata).length
						? score.metadata
						: null;
				const subject = subjectOf?.(score);
				return (
					<li
						key={score.id}
						data-score={score.name}
						className="hw-glass-line flex flex-col gap-1 border-b py-2 last:border-b-0"
					>
						<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
							<span className="font-medium break-all">{score.name}</span>
							<span className="hw-glow-text">{formatScoreValue(score)}</span>
							{subject}
							<span className="hw-glass-dim ml-auto text-xs whitespace-nowrap">
								{formatDateTime(score.timestamp)}
							</span>
						</div>
						{score.comment ? (
							<p className="m-0 text-sm break-words whitespace-pre-wrap">
								{score.comment}
							</p>
						) : null}
						{metadata ? <IoView label="Metadata" value={metadata} /> : null}
					</li>
				);
			})}
		</ul>
	);
}

/** The scores as a section of an inspector, or nothing when there are none. */
export function ScoreSection({
	scores,
	subjectOf,
	className,
}: {
	scores: Score[];
	subjectOf?: (score: Score) => ReactNode;
	className?: string;
}) {
	if (!scores.length) return null;
	return (
		<section className={cn("flex flex-col gap-1 py-3.5", className)}>
			<h4 className="m-0 text-[13px] text-dim">Scores</h4>
			<ScoreList scores={scores} subjectOf={subjectOf} />
		</section>
	);
}
