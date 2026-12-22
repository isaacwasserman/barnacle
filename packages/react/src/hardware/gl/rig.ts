import { FRAGMENT, MARGIN, VERTEX } from "./shaders.js";

const TYPES: Record<string, number> = {
	key: 0,
	knob: 1,
	"fader-cap": 2,
	toggle: 3,
};
const LOOKS: Record<string, number> = { alu: 0, bakelite: 1, glass: 2 };
const FLOATS = 8;
const OVERSCAN = 400;
const MAX_DPR = 2;
/**
 * The light is far up and to the left, so it acts as a directional light: every
 * part is lit from the top left and casts its shadow down and to the right,
 * wherever it is on the page. LIGHT_DIR matches the CSS shadows (3:4).
 */
const LIGHT_DISTANCE = 20_000;
const LIGHT_DIR = { x: 0.6, y: 0.8 };
/** Time constants, in ms, of the eased motion: knob turn, toggle flip, key travel. */
const TURN_LAG = 55;
const FLIP_LAG = 40;
const PRESS_LAG = 28;

const COLORS = {
	u_face: ["--hw-face", [0.11, 0.12, 0.13]],
	u_faceHi: ["--hw-face-hi", [0.17, 0.18, 0.19]],
	u_steel: ["--hw-steel", [0.72, 0.73, 0.75]],
	u_steelHi: ["--hw-steel-hi", [0.96, 0.96, 0.97]],
	u_bake: ["--hw-bakelite", [0.08, 0.08, 0.08]],
	u_bakeHi: ["--hw-bakelite-hi", [0.24, 0.24, 0.24]],
	u_glass: ["--hw-glass", [0.04, 0.05, 0.07]],
	u_key: ["--hw-key-lo", [0.11, 0.12, 0.14]],
	u_keyHi: ["--hw-key-hi", [0.28, 0.29, 0.32]],
	u_glow: ["--hw-glow", [0.37, 0.85, 1]],
	u_accent: ["--hw-silk-accent", [1, 0.54, 0.24]],
} as const;

type Vec3 = readonly [number, number, number];

export function parseColor(
	probe: CanvasRenderingContext2D,
	value: string,
): Vec3 | null {
	if (!value.trim()) return null;
	probe.fillStyle = "#000";
	probe.fillStyle = value.trim();
	const s = String(probe.fillStyle);
	if (s.startsWith("#") && s.length === 7)
		return [1, 3, 5].map(
			(i) => Number.parseInt(s.slice(i, i + 2), 16) / 255,
		) as unknown as Vec3;
	const m = s.match(/rgba?\(([^)]+)\)/);
	if (!m?.[1]) return null;
	const [r = 0, g = 0, b = 0] = m[1]
		.split(",")
		.map((n) => Number.parseFloat(n) / 255);
	return [r, g, b];
}

const linear = (c: Vec3): Vec3 => [c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2];

function compile(gl: WebGL2RenderingContext, kind: number, source: string) {
	const shader = gl.createShader(kind);
	if (!shader) return null;
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		console.warn(
			"barnacle: light rig shader failed",
			gl.getShaderInfoLog(shader),
		);
		return null;
	}
	return shader;
}

function createProgram(gl: WebGL2RenderingContext) {
	const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
	const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
	const program = gl.createProgram();
	if (!vs || !fs || !program) return null;
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		console.warn(
			"barnacle: light rig link failed",
			gl.getProgramInfoLog(program),
		);
		return null;
	}
	return program;
}

/**
 * Draws every `[data-gl]` control inside `root`, except the keys on a glass
 * screen, as a lit 3D shape on `canvas`.
 * It returns a stop function, or null when WebGL2 is not available; the CSS
 * paint then stays.
 */
export function startLightRig(
	root: HTMLElement,
	canvas: HTMLCanvasElement,
): (() => void) | null {
	const gl = canvas.getContext("webgl2", {
		alpha: true,
		premultipliedAlpha: true,
		antialias: false,
	});
	const probe = document.createElement("canvas").getContext("2d");
	if (!gl || !probe) return null;
	const program = createProgram(gl);
	if (!program) return null;

	const uniform = (name: string) => gl.getUniformLocation(program, name);
	const vao = gl.createVertexArray();
	gl.bindVertexArray(vao);
	const corners = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, corners);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
		gl.STATIC_DRAW,
	);
	const aCorner = gl.getAttribLocation(program, "a_corner");
	gl.enableVertexAttribArray(aCorner);
	gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);

	const instances = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, instances);
	const stride = FLOATS * 4;
	for (const [name, offset] of [
		["a_rect", 0],
		["a_param", 16],
	] as const) {
		const loc = gl.getAttribLocation(program, name);
		gl.enableVertexAttribArray(loc);
		gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, stride, offset);
		gl.vertexAttribDivisor(loc, 1);
	}
	gl.bindVertexArray(null);

	let data = new Float32Array(FLOATS * 64);
	let surfaces: Element[] = [];
	let colorsDirty = true;
	let frame = 0;
	let burstUntil = 0;
	let lost = false;
	const eased = new WeakMap<Element, number>();
	let last = 0;
	const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");

	const scan = () => {
		surfaces = Array.from(root.querySelectorAll("[data-gl]")).filter(
			(el) => !el.closest(".hw-glass"),
		);
	};

	const readColors = () => {
		const style = getComputedStyle(root);
		gl.useProgram(program);
		for (const [name, [prop, fallback]] of Object.entries(COLORS)) {
			const c = parseColor(probe, style.getPropertyValue(prop)) ?? fallback;
			gl.uniform3fv(uniform(name), linear(c));
		}
		const isLight = root.getAttribute("data-theme") === "light";
		const num = (prop: string, fallback: number) => {
			const v = Number.parseFloat(style.getPropertyValue(prop));
			return Number.isFinite(v) ? v : fallback;
		};
		gl.uniform2f(
			uniform("u_finish"),
			num("--hw-gl-rough", isLight ? 0.4 : 0.45),
			num("--hw-gl-metal", isLight ? 0.7 : 0.55),
		);
		gl.uniform1f(uniform("u_shadow"), isLight ? 0.42 : 0.7);
		colorsDirty = false;
	};

	const render = (now: number) => {
		frame = 0;
		if (lost) return;
		if (colorsDirty) readColors();
		const box = root.getBoundingClientRect();
		const vh = window.innerHeight;
		// A root can scroll its own content: the canvas then lies in that content
		// and scrolls with it, so a scroll needs no redraw.
		const scroll = root.scrollTop;
		const content = Math.max(
			box.height,
			(canvas.nextElementSibling as HTMLElement | null)?.offsetHeight ?? 0,
		);
		const height = Math.max(1, Math.min(content, vh + OVERSCAN * 2));
		const top = Math.min(
			Math.max(0, Math.max(0, -box.top) + scroll - OVERSCAN),
			Math.max(0, content - height),
		);
		const width = Math.max(1, box.width);
		const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
		const pw = Math.round(width * dpr);
		const ph = Math.round(height * dpr);
		if (canvas.width !== pw || canvas.height !== ph) {
			canvas.width = pw;
			canvas.height = ph;
			canvas.style.width = `${width}px`;
			canvas.style.height = `${height}px`;
		}
		canvas.style.transform = `translateY(${top}px)`;
		const ox = box.left;
		const oy = box.top - scroll + top;

		const dt = last ? Math.min(64, now - last) : 16;
		last = now;
		const ease = (lag: number) => 1 - Math.exp(-dt / lag);
		let animating = false;
		/** Moves an element's shown value toward its target; jumps when still or dragged. */
		const approach = (
			el: Element,
			target: number,
			lag: number,
			snap = 0.01,
		) => {
			const from = eased.get(el) ?? target;
			const value =
				still?.matches ||
				el.hasAttribute("data-gl-dragging") ||
				Math.abs(target - from) < snap
					? target
					: from + (target - from) * ease(lag);
			eased.set(el, value);
			if (value !== target) animating = true;
			return value;
		};

		const light = {
			x: window.innerWidth / 2 - LIGHT_DISTANCE * LIGHT_DIR.x,
			y: vh / 2 - LIGHT_DISTANCE * LIGHT_DIR.y,
		};

		let count = 0;
		for (const el of surfaces) {
			const kind = TYPES[el.getAttribute("data-gl") ?? ""];
			if (kind === undefined) continue;
			const r = el.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) continue;
			const clip = el.closest("[data-gl-clip]")?.getBoundingClientRect();
			if (clip && (r.top < clip.top - 0.5 || r.bottom > clip.bottom + 0.5))
				continue;
			const x = r.left - ox;
			const y = r.top - oy;
			if (y + r.height < -MARGIN || y > height + MARGIN) continue;
			if ((count + 1) * FLOATS > data.length) {
				const next = new Float32Array(data.length * 2);
				next.set(data);
				data = next;
			}
			let p1 = 0;
			let p2 = 0;
			if (kind === TYPES.knob) {
				p1 = approach(
					el,
					Number(el.getAttribute("data-gl-angle") ?? 0),
					TURN_LAG,
					0.05,
				);
				p2 = LOOKS[el.getAttribute("data-gl-look") ?? "alu"] ?? 0;
			} else if (kind === TYPES.toggle) {
				const flip = el.getAttribute("data-gl-flip");
				const target = flip
					? Number(flip)
					: el.hasAttribute("data-gl-checked")
						? 1
						: 0;
				p1 = approach(el, target, FLIP_LAG, 0.002);
			} else if (kind === TYPES.key) {
				const down =
					el.hasAttribute("data-gl-pressed") || el.matches(":active") ? 1 : 0;
				p1 = approach(el, down, PRESS_LAG);
				p2 = el.hasAttribute("data-gl-cap") ? 1 : 0;
			}
			data.set([x, y, r.width, r.height, kind, p1, p2, 0], count * FLOATS);
			count++;
		}

		gl.viewport(0, 0, pw, ph);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		if (count > 0) {
			gl.useProgram(program);
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			gl.uniform2f(uniform("u_size"), width, height);
			gl.uniform3f(
				uniform("u_light"),
				light.x - ox,
				light.y - oy,
				LIGHT_DISTANCE,
			);
			gl.bindBuffer(gl.ARRAY_BUFFER, instances);
			gl.bufferData(
				gl.ARRAY_BUFFER,
				data.subarray(0, count * FLOATS),
				gl.DYNAMIC_DRAW,
			);
			gl.bindVertexArray(vao);
			gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
			gl.bindVertexArray(null);
		}
		if (animating || now < burstUntil) request();
		else last = 0;
	};

	const request = () => {
		if (!frame) frame = requestAnimationFrame(render);
	};
	const burst = (ms: number) => {
		burstUntil = performance.now() + ms;
		request();
	};

	const onPress = () => burst(160);
	/* Controls can ride on CSS motion, so follow them until it ends. */
	const onMotion = () => burst(700);
	const mutations = new MutationObserver((records) => {
		if (
			records.every(
				(r) =>
					r.target === canvas ||
					(r.target === root && r.attributeName === "style"),
			)
		)
			return;
		if (
			records.some(
				(r) => r.target === root && r.attributeName?.startsWith("data-"),
			)
		) {
			colorsDirty = true;
		}
		if (records.some((r) => r.type === "childList")) scan();
		burst(120);
	});
	const resizes = new ResizeObserver(() => request());

	const onLost = (event: Event) => {
		event.preventDefault();
		lost = true;
		root.removeAttribute("data-gl");
	};
	const onRestored = () => {
		stop();
		const next = startLightRig(root, canvas);
		if (next) cleanup = next;
	};

	scan();
	mutations.observe(root, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: [
			"data-gl",
			"data-gl-angle",
			"data-gl-pressed",
			"data-gl-checked",
			"data-gl-flip",
			"data-gl-dragging",
			"data-gl-look",
			"data-theme",
			"style",
			"class",
		],
	});
	resizes.observe(root);
	window.addEventListener("scroll", request, { capture: true, passive: true });
	window.addEventListener("resize", request);
	root.addEventListener("pointerdown", onPress);
	root.addEventListener("pointerup", onPress);
	root.addEventListener("animationstart", onMotion);
	root.addEventListener("transitionrun", onMotion);
	canvas.addEventListener("webglcontextlost", onLost);
	canvas.addEventListener("webglcontextrestored", onRestored);
	document.fonts?.ready.then(() => request());
	root.setAttribute("data-gl", "");
	request();

	const stop = () => {
		cancelAnimationFrame(frame);
		mutations.disconnect();
		resizes.disconnect();
		window.removeEventListener("scroll", request, { capture: true });
		window.removeEventListener("resize", request);
		root.removeEventListener("pointerdown", onPress);
		root.removeEventListener("pointerup", onPress);
		root.removeEventListener("animationstart", onMotion);
		root.removeEventListener("transitionrun", onMotion);
		canvas.removeEventListener("webglcontextlost", onLost);
		canvas.removeEventListener("webglcontextrestored", onRestored);
		root.removeAttribute("data-gl");
	};
	let cleanup = stop;
	return () => cleanup();
}
