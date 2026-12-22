import { APIError } from "better-call";
import { sql } from "kysely";
import type { BarnacleConfig, Db, SvcCtx } from "./types.js";

const DEFAULT_READ_CONNECTIONS = 4;
const DEFAULT_STATEMENT_TIMEOUT_MS = 10_000;

/** Runs at most `size` tasks at a time; the others wait in order. */
class Gate {
	private active = 0;
	private waiting: (() => void)[] = [];

	constructor(private size: number) {}

	async run<T>(task: () => Promise<T>): Promise<T> {
		if (this.active < this.size) this.active++;
		else await new Promise<void>((resolve) => this.waiting.push(resolve));
		try {
			return await task();
		} finally {
			// A waiting task takes this slot over, so `active` stays the same.
			const next = this.waiting.shift();
			if (next) next();
			else this.active--;
		}
	}
}

const gates = new WeakMap<Db, Gate>();

function gateOf(db: Db, config: BarnacleConfig): Gate {
	let gate = gates.get(db);
	if (!gate) {
		gate = new Gate(config.reads?.maxConnections ?? DEFAULT_READ_CONNECTIONS);
		gates.set(db, gate);
	}
	return gate;
}

/**
 * Runs read queries with low priority: at most `reads.maxConnections` at a
 * time in this process, so ingestion always finds free connections, and each
 * query stops after `reads.statementTimeoutMs` on Postgres and MySQL.
 */
export function readQuery<T>(
	svc: Pick<SvcCtx, "db" | "dialect" | "config" | "logger">,
	task: (db: Db) => Promise<T>,
): Promise<T> {
	const timeout =
		svc.config.reads?.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS;
	return gateOf(svc.db, svc.config).run(() =>
		inBudget(svc, timeout, task).catch((error: unknown) => {
			const code = (error as { code?: unknown; errno?: unknown }) ?? {};
			// Postgres query_canceled, MySQL ER_QUERY_TIMEOUT.
			if (code.code === "57014" || code.errno === 3024)
				throw new APIError("SERVICE_UNAVAILABLE", {
					message: `The query took longer than ${timeout} ms (reads.statementTimeoutMs)`,
				});
			throw error;
		}),
	);
}

function inBudget<T>(
	svc: Pick<SvcCtx, "db" | "dialect" | "config" | "logger">,
	timeout: number,
	task: (db: Db) => Promise<T>,
): Promise<T> {
	if (svc.dialect === "sqlite") return task(svc.db);
	return svc.db.transaction().execute(async (trx) => {
		if (svc.dialect === "pg") {
			await sql`set local statement_timeout = ${sql.lit(timeout)}`.execute(trx);
			return task(trx);
		}
		// MySQL has no transaction-scoped setting, so the pooled connection
		// gets its old value back before it returns to the pool.
		const { rows } = await sql<{
			old: number;
		}>`select @@session.max_execution_time as old`.execute(trx);
		const old = Number(rows[0]?.old ?? 0);
		await sql`set session max_execution_time = ${sql.lit(timeout)}`.execute(
			trx,
		);
		try {
			return await task(trx);
		} finally {
			// An error here must not hide the error of the task.
			await sql`set session max_execution_time = ${sql.lit(old)}`
				.execute(trx)
				.catch((error) =>
					svc.logger?.warn?.("could not restore max_execution_time", error),
				);
		}
	});
}
