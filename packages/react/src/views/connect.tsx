import { CopyButton } from "../components/copy-button.js";
import { SectionTitle } from "../ui/card.js";

/** Tells the user how to connect an MCP client to the MCP server at `url`. */
export function ConnectView({ url }: { url: string }) {
	return (
		<section className="flex max-w-2xl flex-col gap-2">
			<SectionTitle>MCP server</SectionTitle>
			<p className="text-sm text-ink-soft">
				Connect an AI agent to read the data in this portal. The first time the
				agent connects, it opens a sign-in page. After you sign in, the agent
				reads the data as you.
			</p>
			<div className="flex items-start gap-2 bg-sunk px-3 py-2">
				<pre className="min-w-0 flex-1 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap">
					{url}
				</pre>
				<CopyButton value={url} label="Copy URL" />
			</div>
		</section>
	);
}
