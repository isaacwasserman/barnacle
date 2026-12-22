import type { LiveGroupBy, LiveSnapshot } from "@barnacle/core/client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	type LiveState,
	type RowChoice,
	applyEvent,
	chooseRows,
	emptyLive,
	historyState,
	parseSse,
	prune,
} from "./live.js";
import type { PortalProps } from "./portal-state.js";

export type LiveFilter = {
	env: string;
	q: string;
	groupBy: LiveGroupBy;
	errorsFirst: boolean;
};

export type LiveStatus =
	| "connecting"
	| "streaming"
	| "polling"
	| "paused"
	| "error";

class HttpError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

function filterParams(filter: LiveFilter, keys: string[], expand: string[]) {
	const search = new URLSearchParams({ groupBy: filter.groupBy });
	if (filter.env) search.set("environment", filter.env);
	if (filter.q) search.set("q", filter.q);
	if (filter.errorsFirst) search.set("errorsFirst", "1");
	for (const k of keys) search.append("keys", k);
	for (const k of expand) search.append("expand", k);
	return search;
}

async function fetchLive(
	{ baseUrl, requestInit }: PortalProps,
	path: string,
	search: URLSearchParams,
	signal: AbortSignal,
	headers: Record<string, string> = {},
) {
	const res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}?${search}`, {
		credentials: requestInit?.credentials ?? "include",
		headers: {
			...(requestInit?.headers as Record<string, string> | undefined),
			...headers,
		},
		signal,
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as {
			message?: string;
		} | null;
		throw new HttpError(
			res.status,
			body?.message ?? `Request failed (${res.status})`,
		);
	}
	return res;
}

const wait = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		const done = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal.addEventListener("abort", done, { once: true });
	});

/** The rows a stream holds; a change needs a new stream. */
const streamRows = (s: LiveState, expanded: string[]) =>
	JSON.stringify([s.keys, expanded.filter((k) => s.keys.includes(k))]);

function usePageVisible() {
	const [visible, setVisible] = useState(
		() =>
			typeof document === "undefined" || document.visibilityState !== "hidden",
	);
	useEffect(() => {
		const onChange = () => setVisible(document.visibilityState !== "hidden");
		document.addEventListener("visibilitychange", onChange);
		return () => document.removeEventListener("visibilitychange", onChange);
	}, []);
	return visible;
}

/**
 * Keeps a live timeline state up to date: a snapshot, then deltas over SSE or
 * polls, as the server's `transport` setting says. A hidden page or `paused`
 * stops all requests; it goes on from its cursor when it shows again.
 */
export function useLive(
	connection: PortalProps,
	filter: LiveFilter,
	choice: RowChoice,
	expanded: string[],
	paused: boolean,
) {
	const visible = usePageVisible();
	const [state, setState] = useState<LiveState>(() =>
		emptyLive(filter.groupBy),
	);
	const [status, setStatus] = useState<LiveStatus>("connecting");
	const [error, setError] = useState<string | null>(null);
	const stateRef = useRef(state);
	const choiceRef = useRef(choice);
	const expandedRef = useRef(expanded);
	const streamRef = useRef<{
		controller: AbortController;
		want: string;
	} | null>(null);
	choiceRef.current = choice;
	expandedRef.current = expanded;

	const update = useCallback((next: (s: LiveState) => LiveState) => {
		stateRef.current = next(stateRef.current);
		setState(stateRef.current);
	}, []);

	const filterKey = JSON.stringify(filter);
	const { baseUrl } = connection;
	const initKey = JSON.stringify(connection.requestInit ?? {});

	// biome-ignore lint/correctness/useExhaustiveDependencies: filterKey and initKey capture filter and connection
	useEffect(() => {
		update(() => emptyLive(filter.groupBy));
		setError(null);
		setStatus("connecting");
	}, [filterKey, update]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: filterKey and initKey capture filter and connection
	useEffect(() => {
		if (paused || !visible) {
			setStatus("paused");
			return;
		}
		const run = new AbortController();
		const connection = {
			baseUrl,
			requestInit: JSON.parse(initKey) as PortalProps["requestInit"],
		};

		const params = (since: string | null) => {
			const s = stateRef.current;
			const keys = s.keys.length ? s.keys : choiceRef.current.pins;
			const search = filterParams(
				filter,
				keys,
				expandedRef.current.filter((k) => keys.includes(k)),
			);
			if (since) search.set("since", since);
			if (since) for (const k of s.pending) search.append("add", k);
			return search;
		};

		const apply = (event: LiveSnapshot, added: string[] = []) =>
			update((s) => applyEvent(s, event, choiceRef.current, Date.now(), added));

		const snapshot = async () => {
			const res = await fetchLive(
				connection,
				"/api/public/v2/live",
				params(null),
				run.signal,
			);
			apply((await res.json()) as LiveSnapshot);
		};

		/** Reads one stream until it closes. Returns false when the view ended. */
		const stream = async (): Promise<boolean> => {
			const controller = new AbortController();
			const abort = () => controller.abort();
			run.signal.addEventListener("abort", abort, { once: true });
			const search = params(null);
			let added = [...stateRef.current.pending];
			for (const k of added) search.append("add", k);
			streamRef.current = {
				controller,
				want: streamRows(stateRef.current, expandedRef.current),
			};
			let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
			const decoder = new TextDecoder();
			let buffer = "";
			try {
				const res = await fetchLive(
					connection,
					"/api/public/v2/live/stream",
					search,
					controller.signal,
					{
						"last-event-id": stateRef.current.cursor ?? "",
						accept: "text/event-stream",
					},
				);
				setStatus("streaming");
				setError(null);
				reader = (res.body as ReadableStream<Uint8Array>).getReader();
				for (;;) {
					const { done, value } = await reader.read();
					if (done) return true;
					const parsed = parseSse(
						buffer + decoder.decode(value, { stream: true }),
					);
					buffer = parsed.rest;
					for (const e of parsed.events) {
						if (e.event === "end") return false;
						if (e.event === "error")
							throw new Error(
								(JSON.parse(e.data) as { message: string }).message,
							);
						if (e.event === "snapshot" || e.event === "delta") {
							apply(JSON.parse(e.data) as LiveSnapshot, added);
							added = [];
						}
					}
				}
			} catch (err) {
				if (controller.signal.aborted && !run.signal.aborted) return true;
				throw err;
			} finally {
				streamRef.current = null;
				run.signal.removeEventListener("abort", abort);
				reader?.cancel().catch(() => {});
			}
		};

		const poll = async (): Promise<boolean> => {
			const s = stateRef.current;
			await wait(s.settings?.intervalMs ?? 2000, run.signal);
			if (run.signal.aborted) return true;
			try {
				const added = [...stateRef.current.pending];
				const res = await fetchLive(
					connection,
					"/api/public/v2/live",
					params(stateRef.current.cursor),
					run.signal,
				);
				apply((await res.json()) as LiveSnapshot, added);
				setStatus("polling");
				setError(null);
				return true;
			} catch (err) {
				if (err instanceof HttpError && err.status === 410) return false;
				throw err;
			}
		};

		(async () => {
			let failures = 0;
			while (!run.signal.aborted) {
				try {
					if (!stateRef.current.cursor) await snapshot();
					const sse = stateRef.current.settings?.transport === "sse";
					const goesOn = sse ? await stream() : await poll();
					if (!goesOn) update((s) => ({ ...s, cursor: null }));
					failures = 0;
				} catch (err) {
					if (run.signal.aborted) return;
					failures++;
					setStatus("error");
					setError(err instanceof Error ? err.message : String(err));
					if (
						err instanceof HttpError &&
						(err.status === 401 || err.status === 403 || err.status === 404)
					)
						return;
					const interval = stateRef.current.settings?.intervalMs ?? 2000;
					await wait(Math.min(30_000, interval * 2 ** failures), run.signal);
				}
			}
		})();
		return () => run.abort();
	}, [filterKey, initKey, baseUrl, paused, visible, update]);

	const want = streamRows(state, expanded);
	// A stream holds its rows from the start: reopen it when the rows change.
	// biome-ignore lint/correctness/useExhaustiveDependencies: want captures the rows
	useEffect(() => {
		const timer = setTimeout(() => {
			const open = streamRef.current;
			if (!open) return;
			if (open.want !== streamRows(stateRef.current, expandedRef.current))
				open.controller.abort();
		}, 400);
		return () => clearTimeout(timer);
	}, [want]);

	// A delta has only the observations that changed, so a row that unfolds
	// asks for its whole window again.
	const opened = useRef<string[]>([]);
	const expandedKey = JSON.stringify(expanded);
	// biome-ignore lint/correctness/useExhaustiveDependencies: expandedKey captures expanded
	useEffect(() => {
		const fresh = expanded.filter((k) => !opened.current.includes(k));
		opened.current = expanded;
		if (fresh.length)
			update((s) => ({
				...s,
				pending: [
					...new Set([
						...s.pending,
						...fresh.filter((k) => s.keys.includes(k)),
					]),
				],
			}));
	}, [expandedKey, update]);

	const choiceKey = JSON.stringify(choice);
	// Rows age out of the window and go idle without events, so look again each second.
	// biome-ignore lint/correctness/useExhaustiveDependencies: choiceKey captures choice
	useEffect(() => {
		const tick = () =>
			update((s) => {
				const now = Date.now() + s.clockOffset;
				return chooseRows(prune(s, now), choiceRef.current, now);
			});
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [choiceKey, update]);

	return { state, status, error };
}

export type TimeRange = { from: number; to: number };

export type HistoryStatus = "loading" | "ready" | "error";

/**
 * Reads a time range in the past, once for each range, filter and set of
 * rows. A new request stops the one before it.
 */
export function useHistory(
	connection: PortalProps,
	filter: LiveFilter,
	pins: string[],
	expanded: string[],
	range: TimeRange | null,
) {
	const [state, setState] = useState<LiveState | null>(null);
	const [status, setStatus] = useState<HistoryStatus>("loading");
	const [error, setError] = useState<string | null>(null);
	const { baseUrl } = connection;
	const initKey = JSON.stringify(connection.requestInit ?? {});
	const key = range
		? JSON.stringify([filter, pins, expanded, range.from, range.to])
		: null;

	// biome-ignore lint/correctness/useExhaustiveDependencies: key captures filter, pins, expanded and range
	useEffect(() => {
		if (!range) return;
		const run = new AbortController();
		const search = filterParams(filter, pins, expanded);
		search.set("from", new Date(range.from).toISOString());
		search.set("to", new Date(range.to).toISOString());
		setStatus("loading");
		// A short wait lets a pan or a zoom settle before the read.
		const timer = setTimeout(async () => {
			try {
				const res = await fetchLive(
					{
						baseUrl,
						requestInit: JSON.parse(initKey) as PortalProps["requestInit"],
					},
					"/api/public/v2/live",
					search,
					run.signal,
				);
				setState(historyState((await res.json()) as LiveSnapshot));
				setStatus("ready");
				setError(null);
			} catch (e) {
				if (run.signal.aborted) return;
				setStatus("error");
				setError(e instanceof Error ? e.message : String(e));
			}
		}, 250);
		return () => {
			clearTimeout(timer);
			run.abort();
		};
	}, [key, baseUrl, initKey]);

	return { state, status, error };
}
