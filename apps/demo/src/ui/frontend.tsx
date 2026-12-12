import { ObservabilityPortal } from "@barnacle/react";
import { createAuthClient } from "better-auth/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const authClient = createAuthClient({ baseURL: window.location.origin });

function SignIn() {
	const [mode, setMode] = useState<"in" | "up">("up");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);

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
	const [dark, setDark] = useState(() =>
		document.documentElement.classList.contains("dark"),
	);
	const toggleDark = () => {
		document.documentElement.classList.toggle("dark", !dark);
		setDark(!dark);
	};

	if (session.isPending) return null;
	if (!session.data) return <SignIn />;
	return (
		<div className="demo-shell">
			<div className="demo-bar">
				<strong>Demo host app</strong>
				<span className="demo-muted">{session.data.user.email}</span>
				<span>
					<button type="button" onClick={toggleDark}>
						{dark ? "Light" : "Dark"} mode
					</button>{" "}
					<button type="button" onClick={() => authClient.signOut()}>
						Sign out
					</button>
				</span>
			</div>
			<ObservabilityPortal baseUrl="/api/observability" />
		</div>
	);
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
