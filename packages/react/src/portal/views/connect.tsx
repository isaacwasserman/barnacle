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
			<Screen
				title="Endpoint"
				meta={<CopyButton value={url} label="Copy URL" />}
				className="max-w-3xl"
				bodyClassName="px-3 py-2"
			>
				<pre className="hw-glow-text font-mono text-sm leading-relaxed break-all whitespace-pre-wrap">
					{url}
				</pre>
				<div className="border-line text-dim mt-2 border-t pt-2 text-sm">
					Connect an AI agent to read the data in this portal. The first time
					the agent connects, it opens a sign-in page. After you sign in, the
					agent reads the data as you.
				</div>
			</Screen>
		</Module>
	);
}
