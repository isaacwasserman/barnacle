import {
	type BarnacleClient,
	createBarnacleClient,
} from "@barnacle/core/client";
import type { MetricsQuery, MetricsRow } from "@barnacle/core/client";
import { createContext, useContext, useEffect, useState } from "react";

type PortalClientOptions = {
	baseURL: string;
	credentials: RequestCredentials;
	headers: Record<string, string> | undefined;
	throw: true;
};

export type PortalClient = BarnacleClient<PortalClientOptions>;
export type { BarnacleClient };

export function createPortalClient(
	baseUrl: string,
	init?: Pick<RequestInit, "credentials" | "headers">,
): PortalClient {
	return createBarnacleClient<PortalClientOptions>({
		baseURL: baseUrl.replace(/\/$/, ""),
		credentials: init?.credentials ?? "include",
		headers: init?.headers as Record<string, string> | undefined,
		throw: true,
	});
}

export const ClientContext = createContext<PortalClient | null>(null);

export function useClient(): PortalClient {
	const client = useContext(ClientContext);
	if (!client)
		throw new Error(
			"Barnacle components must render inside <ObservabilityPortal>",
		);
	return client;
}

export type AsyncState<T> = {
	data: T | undefined;
	error: Error | null;
	loading: boolean;
	reload: () => void;
};

/** Runs `load` when `key` changes and keeps the last result while it reloads. */
export function useAsync<T>(
	load: () => Promise<T>,
	key: string,
): AsyncState<T> {
	const [state, setState] = useState<{
		data?: T;
		error: Error | null;
		loading: boolean;
	}>({
		error: null,
		loading: true,
	});
	const [nonce, setNonce] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: key captures the inputs of load
	useEffect(() => {
		let cancelled = false;
		setState((s) => ({ ...s, loading: true, error: null }));
		load().then(
			(data) => !cancelled && setState({ data, error: null, loading: false }),
			(error: unknown) =>
				!cancelled &&
				setState((s) => ({
					...s,
					error:
						error instanceof Error ? error : new Error(errorMessage(error)),
					loading: false,
				})),
		);
		return () => {
			cancelled = true;
		};
	}, [key, nonce]);
	return { ...state, data: state.data, reload: () => setNonce((n) => n + 1) };
}

export function errorMessage(error: unknown): string {
	if (error && typeof error === "object") {
		const e = error as {
			message?: unknown;
			status?: unknown;
			error?: { message?: unknown };
		};
		if (typeof e.error?.message === "string") return e.error.message;
		if (typeof e.message === "string" && e.message) return e.message;
		if (typeof e.status === "number") return `Request failed (${e.status})`;
	}
	return String(error);
}

export function statusOf(error: unknown): number | null {
	const e = error as { status?: unknown } | null;
	return e && typeof e.status === "number" ? e.status : null;
}

/** Runs a `/api/public/v2/metrics` query. */
export async function queryMetrics(
	client: PortalClient,
	query: MetricsQuery,
): Promise<MetricsRow[]> {
	const result = await client("/api/public/v2/metrics", {
		query: { query: JSON.stringify(query) },
	});
	return result.data;
}
