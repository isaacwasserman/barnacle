import type { Score } from "@barnacle/core/client";
import { useAsync, useClient } from "../../lib/api.js";
import { shortId } from "../../lib/format.js";
import { useNav } from "../../lib/portal-state.js";
import { SearchField } from "../../ui/search-field.js";
import { RangeKnob } from "../range-knob.js";
import { ScoreValue } from "../scores.js";
import {
	type ListColumn,
	ListFilters,
	ListPanel,
	MainCell,
	timeColumn,
} from "./list.js";

const PAGE_SIZE = 50;

/** The view a score is on: its trace (at its observation) or its session. */
function targetOf(score: Score): { path: string[]; obs?: string } {
	const subject = score.subject;
	if (subject?.kind === "session") return { path: ["sessions", subject.id] };
	if (subject?.kind === "observation")
		return { path: ["traces", subject.traceId ?? ""], obs: subject.id };
	return { path: ["traces", subject?.id ?? ""] };
}

function subjectLabel(score: Score): string {
	const subject = score.subject;
	if (!subject) return "–";
	if (subject.kind === "session") return `Session ${subject.id}`;
	if (subject.kind === "observation")
		return `Observation ${shortId(subject.id)}`;
	return `Trace ${shortId(subject.id)}`;
}

/** Every score, newest first: user feedback and other evaluations. */
export function HwScoresView() {
	const client = useClient();
	const { route, scope, go } = useNav();
	const name = route.params.get("name") ?? "";
	const cursor = route.params.get("cursor") ?? undefined;
	const query = {
		name: name || undefined,
		fromTimestamp: scope.from,
		environment: scope.env || undefined,
		fields: "details,subject",
		limit: String(PAGE_SIZE),
		cursor,
	};
	const state = useAsync(
		() => client("/api/public/v3/scores", { query }),
		JSON.stringify(query),
	);
	const rows = state.data?.data ?? [];
	const next = state.data?.meta.cursor;
	const columns: ListColumn<Score>[] = [
		{
			key: "score",
			label: "Score",
			cell: (score) => (
				<MainCell
					name={
						<button
							type="button"
							className="block max-w-full truncate text-left hover:underline"
							title={`Show only ${score.name}`}
							onClick={(e) => {
								e.stopPropagation();
								go(["scores"], { name: score.name });
							}}
						>
							{score.name}
						</button>
					}
					detail={score.comment || null}
					detailTitle={score.comment ?? undefined}
				/>
			),
		},
		{
			key: "value",
			label: "Value",
			width: 128,
			cell: (score) => <ScoreValue score={score} />,
		},
		{
			key: "on",
			label: "On",
			width: 208,
			wide: true,
			className: () => "text-dim truncate font-mono text-xs",
			cell: subjectLabel,
		},
		timeColumn({ key: "time", label: "Time" }, (score) => score.timestamp),
	];

	return (
		<div className="flex flex-col gap-2">
			<ListFilters>
				<SearchField
					value={name}
					onSubmit={(value) => go(["scores"], { name: value || null })}
					placeholder="Score name"
				/>
				<RangeKnob />
			</ListFilters>
			<ListPanel
				id="score"
				columns={columns}
				rows={rows}
				rowKey={(score) => score.id}
				rowData={(score) => ({ "data-score-row": score.name })}
				onOpen={(score) => {
					const target = targetOf(score);
					go(target.path, target.obs ? { obs: target.obs } : {});
				}}
				loading={state.loading}
				loaded={!!state.data}
				error={state.error}
				onRetry={state.reload}
				empty={{
					title: "No scores",
					message:
						"Send user feedback with POST /api/public/scores to see it here.",
				}}
				cursor={{
					onNewest: cursor
						? () => go(["scores"], { name: name || null })
						: undefined,
					onOlder: next
						? () => go(["scores"], { name: name || null, cursor: next })
						: undefined,
				}}
			/>
		</div>
	);
}
