import { useEffect, useRef, useState } from "react";
import { Logo } from "../components/logo.js";
import { startBrandScreen } from "./gl/brand-screen.js";

/**
 * The brand panel as a small CRT and the button home: the logo and the
 * extruded wordmark turn together as one voxel sign. Without WebGL2 the flat
 * logo and the text show on dark glass.
 */
export function BrandScreen({
	title,
	active,
	onClick,
}: {
	title: string;
	active: boolean;
	onClick: () => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const wordmark = useRef<HTMLSpanElement>(null);
	const [live, setLive] = useState(false);
	useEffect(() => {
		if (!canvas.current || !wordmark.current || !title) return;
		const stop = startBrandScreen(canvas.current, wordmark.current);
		setLive(stop !== null);
		return stop ?? undefined;
	}, [title]);
	return (
		<h1 className="flex max-lg:flex-1">
			<button
				type="button"
				className="hw-crt max-lg:flex-1"
				data-live={live || undefined}
				aria-current={active ? "page" : undefined}
				title="Overview"
				onClick={onClick}
			>
				<span className="hw-crt-glass flex items-center gap-3">
					<canvas ref={canvas} className="hw-crt-screen" />
					<span className="hw-crt-mascot">
						<Logo size={3} />
					</span>
					<span ref={wordmark} className="hw-brand text-title">
						{title}
					</span>
				</span>
			</button>
		</h1>
	);
}
