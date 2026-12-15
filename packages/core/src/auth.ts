import { timingSafeEqual } from "node:crypto";
import { APIError } from "better-call";
import type { BarnacleConfig, SessionRecord, SessionUser } from "./types.js";

function same(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

function basicCredentials(
	headers: Headers,
): { user: string; pass: string } | null {
	const header = headers.get("authorization");
	if (!header) return null;
	const [scheme, encoded] = header.split(" ");
	if (scheme?.toLowerCase() !== "basic" || !encoded) return null;
	const decoded = Buffer.from(encoded, "base64").toString("utf8");
	const split = decoded.indexOf(":");
	if (split < 0) return null;
	return { user: decoded.slice(0, split), pass: decoded.slice(split + 1) };
}

export function hasApiKey(config: BarnacleConfig, headers: Headers): boolean {
	const credentials = basicCredentials(headers);
	return (
		credentials !== null &&
		same(config.apiKey.publicKey, credentials.user) &&
		same(config.apiKey.secretKey, credentials.pass)
	);
}

export const INVALID_KEY =
	"Invalid credentials. Send Authorization: Basic base64(publicKey:secretKey).";

/** Checks the Langfuse key pair in `Authorization: Basic`. Throws 401 when it does not match. */
export function requireApiKey(config: BarnacleConfig, headers: Headers): void {
	if (!hasApiKey(config, headers)) {
		throw new APIError("UNAUTHORIZED", { message: INVALID_KEY });
	}
}

export const NO_ACCESS = "You do not have access to observability data";

export async function canRead(
	config: BarnacleConfig,
	user: SessionUser,
	session: SessionRecord | undefined,
): Promise<boolean> {
	return !config.canAccess || config.canAccess(user, { session });
}

export type Reader =
	| { kind: "apiKey" }
	| { kind: "session"; user: SessionUser };

/**
 * Authorizes a read: the configured key pair, or a better-auth session that
 * `canAccess` accepts. Throws 401 without either, and 403 when `canAccess`
 * refuses the user.
 */
export async function requireReader(
	config: BarnacleConfig,
	headers: Headers,
): Promise<Reader> {
	if (headers.get("authorization")?.toLowerCase().startsWith("basic ")) {
		requireApiKey(config, headers);
		return { kind: "apiKey" };
	}
	const session = await config.auth.api.getSession({ headers });
	if (!session?.user?.id) {
		throw new APIError("UNAUTHORIZED", {
			message:
				"Authentication required. Sign in, or send Authorization: Basic base64(publicKey:secretKey).",
		});
	}
	const { user } = session;
	if (!(await canRead(config, user, session.session))) {
		throw new APIError("FORBIDDEN", { message: NO_ACCESS });
	}
	return { kind: "session", user };
}

export function headersOf(ctx: unknown): Headers {
	const c = ctx as { headers?: Headers; request?: Request };
	return c.headers ?? c.request?.headers ?? new Headers();
}
