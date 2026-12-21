import { ObservabilityPortal } from "@barnacle/react";
import { createAuthClient } from "better-auth/react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const authClient = createAuthClient({ baseURL: window.location.origin });

const search = new URLSearchParams(window.location.search);
/** Barnacle's `/signin` sends the browser here with the page to go back to. */
const returnTo = search.get("returnTo");
/** A demo link can fill the sign-in form: `?email=...&password=...`. */
const prefill = {
	email: search.get("email"),
	password: search.get("password"),
};

/**
 * Local dev only: `?email=…&password=…` signs in (or signs up) on load, so a
 * link can open a signed-in portal. The params leave the address bar at once.
 */
function takeLinkCredentials() {
	if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname))
		return null;
	const url = new URL(window.location.href);
	const email = url.searchParams.get("email");
	const password = url.searchParams.get("password");
	if (!email || !password) return null;
	url.searchParams.delete("email");
	url.searchParams.delete("password");
	window.history.replaceState(window.history.state, "", url);
	return { email, password };
}
const linkCredentials = takeLinkCredentials();

function SignIn() {
	const [mode, setMode] = useState<"in" | "up">(prefill.email ? "in" : "up");
	const [email, setEmail] = useState(prefill.email ?? "");
	const [password, setPassword] = useState(prefill.password ?? "");
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!linkCredentials) return;
		const { email, password } = linkCredentials;
		authClient.signIn.email({ email, password }).then(async (signIn) => {
			if (!signIn.error) return;
			const signUp = await authClient.signUp.email({
				email,
				password,
				name: email.split("@")[0] ?? email,
			});
			if (signUp.error) setError(signIn.error.message ?? "Failed");
		});
	}, []);

	async function submit(event: React.FormEvent) {
		event.preventDefault();
		setError(null);
		const result =
			mode === "up"
				? await authClient.signUp.email({
						email,
						password,
						name: email.split("@")[0] ?? email,
					})
				: await authClient.signIn.email({ email, password });
		if (result.error) setError(result.error.message ?? "Failed");
		else if (prefill.email)
			window.history.replaceState(
				null,
				"",
				window.location.pathname + window.location.hash,
			);
	}

	return (
		<form className="demo-auth" onSubmit={submit}>
			<h2>{mode === "up" ? "Create an account" : "Sign in"}</h2>
			<input
				type="email"
				placeholder="Email"
				value={email}
				onChange={(e) => setEmail(e.target.value)}
				required
			/>
			<input
				type="password"
				placeholder="Password (8+ characters)"
				value={password}
				onChange={(e) => setPassword(e.target.value)}
				required
				minLength={8}
			/>
			{error ? <div className="error">{error}</div> : null}
			<button type="submit">{mode === "up" ? "Sign up" : "Sign in"}</button>
			<button
				type="button"
				onClick={() => setMode(mode === "up" ? "in" : "up")}
			>
				{mode === "up" ? "I have an account" : "Create an account"}
			</button>
		</form>
	);
}

function App() {
	const session = authClient.useSession();
	if (session.isPending) return null;
	if (!session.data) return <SignIn />;
	if (
		returnTo &&
		new URL(returnTo, window.location.href).origin === window.location.origin
	) {
		window.location.replace(returnTo);
		return null;
	}
	return (
		<ObservabilityPortal baseUrl="/api/observability" className="demo-portal" />
	);
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
