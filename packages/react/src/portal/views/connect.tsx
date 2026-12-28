import { CopyButton } from "../../ui/copy-button.js";
import { Label } from "../../ui/label.js";
import { Led } from "../../ui/led.js";
import { Module } from "../../ui/module.js";
import { Screen } from "../../ui/screen.js";

/** Tells the user how to connect an MCP client to the MCP server at `url`. */
export function HwConnectView({ url }: { url: string }) {
	return (
		<Module
			title="MCP server"
			ears
			meta={
				<>
					<Label>Online</Label>
					<Led on />
				</>
			}
		>
			<div className="flex max-w-3xl items-center gap-3">
				<Screen className="flex-1" bodyClassName="px-3 py-2">
					<pre className="hw-glow-text font-mono text-body break-all whitespace-pre-wrap">
						{url}
					</pre>
				</Screen>
				<CopyButton value={url} label="Copy URL" />
			</div>
			<p className="text-silk-dim text-body mt-3 max-w-3xl">
				Connect an AI agent to read the data in this portal. The first time the
				agent connects, it opens a sign-in page. After you sign in, the agent
				reads the data as you.
			</p>
		</Module>
	);
}
