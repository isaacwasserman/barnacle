import type { Database } from "bun:sqlite";

/**
 * bun:sqlite does not set `stmt.reader`. Kysely's SqliteDialect needs it to
 * tell reads from writes, so this proxy adds it.
 */
export function wrapBunSqlite(inner: Database): Database {
	return new Proxy(inner, {
		get(target, prop) {
			if (prop === "prepare") {
				return (text: string) => {
					const stmt = target.prepare(text);
					const head = text.trimStart().toUpperCase();
					const reader =
						head.startsWith("SELECT") ||
						head.startsWith("WITH") ||
						head.startsWith("PRAGMA") ||
						/\bRETURNING\b/i.test(text);
					return new Proxy(stmt, {
						get(s, p) {
							if (p === "reader") return reader;
							const value = (s as never)[p];
							return typeof value === "function"
								? (value as (...a: unknown[]) => unknown).bind(s)
								: value;
						},
					});
				};
			}
			const value = (target as never)[prop];
			return typeof value === "function"
				? (value as (...a: unknown[]) => unknown).bind(target)
				: value;
		},
	}) as Database;
}
