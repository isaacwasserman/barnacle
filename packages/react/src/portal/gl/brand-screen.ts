import { LOGO } from "../../components/logo.js";
import { parseColor } from "../../ui/gl/rig.js";

const MAX_DPR = 2;
/** Device pixels per low-res row: enough for a clean scanline and phosphor mask. */
const ROW_PX = 2;
/** Voxel rows in the wordmark's capital height. */
const TEXT_ROWS = 7;
const TEXT_DEPTH = 3;
/** Voxels between the mascot and the wordmark. */
const GAP = 5;
const FOV = 0.22;

const TOKENS = {
	R: ["--hw-logo-body", [1, 0.42, 0.34]],
	F: ["--hw-logo-feather", [1, 0.61, 0.52]],
	W: ["--hw-logo-eye", [1, 1, 1]],
	K: ["--hw-logo-pupil", [0.1, 0.1, 0.1]],
	S: ["--hw-logo-shell", [0.93, 0.88, 0.78]],
	s: ["--hw-logo-shell-shade", [0.73, 0.64, 0.49]],
	x: ["--hw-logo-shell-shade", [0.73, 0.64, 0.49]],
	B: ["--hw-logo-span", [0.5, 0.83, 0.93]],
	Y: ["--hw-logo-span-alt", [1, 0.82, 0.37]],
} as const;
type Pixel = keyof typeof TOKENS;
type Vec3 = readonly [number, number, number];

/** Depth in voxels per pixel kind. */
const DEPTH: Record<Pixel, number> = {
	S: 4,
	s: 4,
	x: 4,
	R: 3,
	W: 3,
	K: 3,
	F: 1,
	B: 1,
	Y: 1,
};
/** Animation group: 0 still, 1 cirri sway, 2 trace bars float. */
const GROUP: Partial<Record<Pixel, number>> = { F: 1, B: 2, Y: 2 };

const SCENE_VS = `#version 300 es
in vec3 a_pos; in vec3 a_norm;
in vec3 i_pos; in vec3 i_col; in vec2 i_meta;
uniform mat4 u_proj; uniform float u_time; uniform float u_dist; uniform vec2 u_pull;
out vec3 v_col; out vec3 v_norm; out float v_depth;
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
void main() {
	vec3 p = i_pos;
	float g = i_meta.x, row = i_meta.y;
	if (g == 1.) p.x += sin(u_time * 2.4 + row * 1.3) * (4. - row) * 0.14;
	if (g == 2.) {
		p.y += sin(u_time * 1.5 + row) * 0.2;
		p.x += mod(u_time * 2.5 + row * 3., 14.) > 13. ? 0.5 : 0.;
	}
	p.y += sin(u_time * 1.3) * 0.3;
	// The mascot and the wordmark turn as one rigid sign about its center.
	mat3 r = rotY(sin(u_time * 0.45) * 0.16 + u_pull.x) * rotX(-0.14 + sin(u_time * 1.3 + 0.8) * 0.03 + u_pull.y);
	vec3 w = r * (p + a_pos);
	w.z -= u_dist;
	v_norm = r * a_norm;
	v_col = i_col;
	v_depth = -w.z - u_dist;
	gl_Position = u_proj * vec4(w, 1.);
}`;

const SCENE_FS = `#version 300 es
precision highp float;
in vec3 v_col; in vec3 v_norm; in float v_depth;
out vec4 o;
void main() {
	vec3 L = normalize(vec3(-0.45, 0.7, 0.75));
	float d = max(dot(normalize(v_norm), L), 0.);
	// Three stepped shades per color, as an old renderer gives.
	float shade = d > 0.7 ? 1.0 : d > 0.35 ? 0.72 : 0.48;
	vec3 c = v_col * shade;
	o = vec4(mix(c, c * 0.65, smoothstep(-4., 10., v_depth)), 1.);
}`;

const CRT_VS = `#version 300 es
in vec2 a_pos; out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0., 1.); }`;

const CRT_FS = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_scene; uniform vec2 u_low; uniform float u_time;
vec2 curve(vec2 uv) {
	uv = uv * 2. - 1.;
	// The panel is wide, so it bows less across its width than its height.
	uv *= 1. + vec2(uv.y * uv.y * 0.012, uv.x * uv.x * 0.07);
	return uv * 0.5 + 0.5;
}
vec3 tap(vec2 uv) { return texture(u_scene, uv).rgb; }
void main() {
	vec2 uv = curve(v_uv);
	if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) { o = vec4(0., 0., 0., 1.); return; }
	float glitch = step(0.985, fract(sin(floor(u_time * 8.) * 91.7) * 4375.5));
	uv.x += glitch * sin(uv.y * 80. + u_time * 30.) * 0.002;
	float fringe = 0.9 / u_low.x;
	vec3 col = vec3(tap(uv + vec2(fringe, 0.)).r, tap(uv).g, tap(uv - vec2(fringe, 0.)).b);
	vec3 glow = vec3(0.);
	for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++)
		glow += tap(uv + vec2(i, j) * 1.5 / u_low);
	col += glow / 25. * 0.45;
	float line = sin(uv.y * u_low.y * 3.14159 * 2.) * 0.5 + 0.5;
	col *= mix(0.55, 1.15, line);
	int m = int(mod(gl_FragCoord.x, 3.));
	vec3 mask = m == 0 ? vec3(1., 0.7, 0.7) : m == 1 ? vec3(0.7, 1., 0.7) : vec3(0.7, 0.7, 1.);
	col *= mask * 1.2;
	vec2 v = uv * (1. - uv);
	col *= pow(v.x * v.y * 16., 0.2);
	col *= 0.97 + 0.03 * sin(u_time * 60.);
	col += vec3(0.02, 0.03, 0.025) * (1. - line);
	o = vec4(col, 1.);
}`;

const FACES: [number[], number[][]][] = [
	[
		[1, 0, 0],
		[
			[0.5, -0.5, -0.5],
			[0.5, 0.5, -0.5],
			[0.5, 0.5, 0.5],
			[0.5, -0.5, 0.5],
		],
	],
	[
		[-1, 0, 0],
		[
			[-0.5, -0.5, 0.5],
			[-0.5, 0.5, 0.5],
			[-0.5, 0.5, -0.5],
			[-0.5, -0.5, -0.5],
		],
	],
	[
		[0, 1, 0],
		[
			[-0.5, 0.5, -0.5],
			[-0.5, 0.5, 0.5],
			[0.5, 0.5, 0.5],
			[0.5, 0.5, -0.5],
		],
	],
	[
		[0, -1, 0],
		[
			[-0.5, -0.5, 0.5],
			[-0.5, -0.5, -0.5],
			[0.5, -0.5, -0.5],
			[0.5, -0.5, 0.5],
		],
	],
	[
		[0, 0, 1],
		[
			[-0.5, -0.5, 0.5],
			[0.5, -0.5, 0.5],
			[0.5, 0.5, 0.5],
			[-0.5, 0.5, 0.5],
		],
	],
	[
		[0, 0, -1],
		[
			[0.5, -0.5, -0.5],
			[-0.5, -0.5, -0.5],
			[-0.5, 0.5, -0.5],
			[0.5, 0.5, -0.5],
		],
	],
];
const CUBE = FACES.flatMap(([normal, quad]) =>
	[0, 1, 2, 0, 2, 3].flatMap((i) => [...(quad[i] ?? []), ...normal]),
);

/**
 * The wordmark as a voxel bitmap: the text is drawn large, then each cell of a
 * grid `TEXT_ROWS` high across the capitals is on when it is mostly ink.
 */
function rasterize(wordmark: HTMLElement): boolean[][] {
	const text = wordmark.textContent ?? "";
	const style = getComputedStyle(wordmark);
	const ink = document.createElement("canvas").getContext("2d", {
		willReadFrequently: true,
	});
	if (!ink || !text) return [];
	const size = 96;
	const font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
	ink.font = font;
	ink.canvas.width = Math.ceil(ink.measureText(text).width) + 16;
	ink.canvas.height = size * 2;
	ink.font = font;
	ink.textBaseline = "alphabetic";
	ink.fillText(text, 8, size * 1.4);
	const { data, width, height } = ink.getImageData(
		0,
		0,
		ink.canvas.width,
		ink.canvas.height,
	);
	const alpha = (x: number, y: number) =>
		(data[(y * width + x) * 4 + 3] ?? 0) / 255;

	let top = height;
	let bottom = 0;
	let left = width;
	let right = 0;
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			if (alpha(x, y) > 0.5) {
				top = Math.min(top, y);
				bottom = Math.max(bottom, y);
				left = Math.min(left, x);
				right = Math.max(right, x);
			}
	if (bottom < top) return [];
	const cell = (bottom - top + 1) / TEXT_ROWS;
	const cols = Math.round((right - left + 1) / cell);
	return Array.from({ length: TEXT_ROWS }, (_, row) =>
		Array.from({ length: cols }, (_, col) => {
			let sum = 0;
			let n = 0;
			for (
				let y = Math.floor(top + row * cell);
				y < top + (row + 1) * cell;
				y++
			)
				for (
					let x = Math.floor(left + col * cell);
					x < left + (col + 1) * cell;
					x++
				) {
					sum += alpha(x, y);
					n++;
				}
			return n > 0 && sum / n > 0.4;
		}),
	);
}

/** The mascot and the wordmark side by side, centered on the origin. */
function buildSign(element: HTMLElement, wordmark: HTMLElement) {
	const probe = document.createElement("canvas").getContext("2d");
	const style = getComputedStyle(element);
	const color = (value: string, fallback: Vec3): Vec3 =>
		(probe && parseColor(probe, value)) ?? fallback;
	const textColor = color(getComputedStyle(wordmark).color, [0.91, 0.95, 0.94]);
	const letters = rasterize(wordmark);
	const textWidth = letters[0]?.length ?? 0;
	const width = 13 + (textWidth ? GAP + textWidth : 0);
	const left = -width / 2 + 0.5;

	const out: number[] = [];
	LOGO.forEach((row, y) => {
		[...row].forEach((char, x) => {
			if (!(char in TOKENS)) return;
			const pixel = char as Pixel;
			const depth = DEPTH[pixel];
			for (let z = 0; z < depth; z++) {
				// Eyes and pupils sit only on the front face; the head behind them is body.
				const face =
					(pixel === "W" || pixel === "K") && z < depth - 1 ? "R" : pixel;
				const [token, fallback] = TOKENS[face];
				out.push(
					left + x,
					7 - y,
					z - (depth - 1) / 2,
					...color(style.getPropertyValue(token), fallback),
					GROUP[pixel] ?? 0,
					y,
				);
			}
		});
	});
	letters.forEach((row, y) => {
		row.forEach((on, x) => {
			if (!on) return;
			for (let z = 0; z < TEXT_DEPTH; z++)
				out.push(
					left + 13 + GAP + x,
					(TEXT_ROWS - 1) / 2 - y,
					z - (TEXT_DEPTH - 1) / 2,
					...textColor,
					0,
					0,
				);
		});
	});
	return { voxels: out, width, height: 15 };
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string) {
	const program = gl.createProgram();
	for (const [kind, source] of [
		[gl.VERTEX_SHADER, vs],
		[gl.FRAGMENT_SHADER, fs],
	] as const) {
		const shader = gl.createShader(kind);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			console.warn(
				"barnacle: brand screen shader failed",
				gl.getShaderInfoLog(shader),
			);
			return null;
		}
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

function perspective(fov: number, aspect: number, near: number, far: number) {
	const f = 1 / Math.tan(fov / 2);
	const nf = 1 / (near - far);
	return [
		f / aspect,
		0,
		0,
		0,
		0,
		f,
		0,
		0,
		0,
		0,
		(far + near) * nf,
		-1,
		0,
		0,
		2 * far * near * nf,
		0,
	];
}

/**
 * Draws the brand panel as one CRT showing a voxel sign: the logo and the
 * extruded text of `wordmark`, which turn together. It returns a stop
 * function, or null when WebGL2 is not available.
 */
export function startBrandScreen(
	canvas: HTMLCanvasElement,
	wordmark: HTMLElement,
): (() => void) | null {
	const gl = canvas.getContext("webgl2", { antialias: false });
	if (!gl) return null;
	const scene = link(gl, SCENE_VS, SCENE_FS);
	const crt = link(gl, CRT_VS, CRT_FS);
	if (!scene || !crt) return null;

	const sceneVao = gl.createVertexArray();
	gl.bindVertexArray(sceneVao);
	const bind = (layout: [string, number][], divisor: number) => {
		const buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		const stride = layout.reduce((sum, [, n]) => sum + n, 0) * 4;
		let offset = 0;
		for (const [name, n] of layout) {
			const loc = gl.getAttribLocation(scene, name);
			gl.enableVertexAttribArray(loc);
			gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, offset);
			gl.vertexAttribDivisor(loc, divisor);
			offset += n * 4;
		}
		return buffer;
	};
	bind(
		[
			["a_pos", 3],
			["a_norm", 3],
		],
		0,
	);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(CUBE), gl.STATIC_DRAW);
	const instances = bind(
		[
			["i_pos", 3],
			["i_col", 3],
			["i_meta", 2],
		],
		1,
	);

	const quadVao = gl.createVertexArray();
	gl.bindVertexArray(quadVao);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
		gl.STATIC_DRAW,
	);
	const aPos = gl.getAttribLocation(crt, "a_pos");
	gl.enableVertexAttribArray(aPos);
	gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
	gl.bindVertexArray(null);

	const sceneTex = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, sceneTex);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	const depth = gl.createRenderbuffer();
	const fbo = gl.createFramebuffer();
	const u = (program: WebGLProgram, name: string) =>
		gl.getUniformLocation(program, name);
	const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
	const start = performance.now();
	let low: [number, number] = [1, 1];
	let sign = { width: 13, height: 15 };
	let count = 0;
	let dist = 30;
	let proj: number[] = [];
	let frame = 0;
	let last = start;
	const pull = new Spring();
	const unbindPointer = still ? () => {} : bindPointer(canvas, pull);

	const layout = () => {
		const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
		canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
		canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
		const lowH = Math.max(16, Math.round(canvas.height / ROW_PX));
		low = [Math.round((lowH * canvas.width) / canvas.height), lowH];
		gl.bindTexture(gl.TEXTURE_2D, sceneTex);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			low[0],
			low[1],
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
		gl.renderbufferStorage(
			gl.RENDERBUFFER,
			gl.DEPTH_COMPONENT16,
			low[0],
			low[1],
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			sceneTex,
			0,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			depth,
		);

		const built = buildSign(canvas, wordmark);
		sign = built;
		count = built.voxels.length / 8;
		gl.bindBuffer(gl.ARRAY_BUFFER, instances);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array(built.voxels),
			gl.STATIC_DRAW,
		);

		// Back the camera off until the sign, with a margin, fills the screen.
		const aspect = low[0] / low[1];
		const half = Math.tan(FOV / 2);
		dist = Math.max(
			(sign.width * 1.22) / (2 * half * aspect),
			(sign.height * 1.25) / (2 * half),
		);
		proj = perspective(FOV, aspect, 1, dist * 3);
	};

	const draw = (now: number) => {
		const t = still ? 2 : (now - start) / 1000;
		pull.step(Math.min((now - last) / 1000, 1 / 30));
		last = now;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.viewport(0, 0, low[0], low[1]);
		gl.clearColor(0.02, 0.035, 0.05, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.enable(gl.DEPTH_TEST);
		gl.enable(gl.CULL_FACE);
		gl.useProgram(scene);
		gl.uniformMatrix4fv(u(scene, "u_proj"), false, proj);
		gl.uniform1f(u(scene, "u_time"), t);
		gl.uniform1f(u(scene, "u_dist"), dist);
		gl.uniform2f(u(scene, "u_pull"), pull.x, pull.y);
		gl.bindVertexArray(sceneVao);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.disable(gl.DEPTH_TEST);
		gl.useProgram(crt);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, sceneTex);
		gl.uniform1i(u(crt, "u_scene"), 0);
		gl.uniform2f(u(crt, "u_low"), low[0], low[1]);
		gl.uniform1f(u(crt, "u_time"), t);
		gl.bindVertexArray(quadVao);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		if (!still) frame = requestAnimationFrame(draw);
	};

	const redraw = () => {
		layout();
		if (still) draw(0);
	};
	layout();
	const resize = new ResizeObserver(redraw);
	resize.observe(canvas);
	let live = true;
	document.fonts?.ready.then(() => live && redraw());
	frame = requestAnimationFrame(draw);
	return () => {
		live = false;
		resize.disconnect();
		unbindPointer();
		cancelAnimationFrame(frame);
	};
}

/** An underdamped spring for the yaw and pitch that the pointer adds. */
class Spring {
	x = 0;
	y = 0;
	target = { x: 0, y: 0 };
	private vx = 0;
	private vy = 0;
	step(dt: number) {
		const stiffness = 140;
		const damping = 9;
		this.vx += ((this.target.x - this.x) * stiffness - this.vx * damping) * dt;
		this.vy += ((this.target.y - this.y) * stiffness - this.vy * damping) * dt;
		this.x += this.vx * dt;
		this.y += this.vy * dt;
	}
}

const HOVER_YAW = 0.3;
const HOVER_PITCH = 0.22;
const DRAG_YAW = 0.85;
const DRAG_PITCH = 0.5;
/** Pointer travel, in px, after which a press is a drag and not a click. */
const DRAG_SLOP = 4;

/** Soft limit: grows with the input, then flattens out near the limit. */
const stretch = (value: number, limit: number) =>
	limit * Math.tanh(value / limit);

/**
 * The sign turns toward a hovering pointer and follows a drag with rubber-band
 * limits. On leave or release the spring pulls it back with some overshoot.
 */
function bindPointer(canvas: HTMLCanvasElement, spring: Spring) {
	const target: HTMLElement = canvas.closest("button") ?? canvas;
	let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
	let swallowClick = false;

	const aim = (event: PointerEvent) => {
		const box = target.getBoundingClientRect();
		const nx = ((event.clientX - box.left) / box.width) * 2 - 1;
		const ny = ((event.clientY - box.top) / box.height) * 2 - 1;
		if (!drag) {
			if (event.pointerType !== "mouse") return;
			spring.target = { x: nx * HOVER_YAW, y: ny * HOVER_PITCH };
			return;
		}
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		if (Math.hypot(dx, dy) > DRAG_SLOP) drag.moved = true;
		spring.target = {
			x: stretch((dx / box.width) * 3, DRAG_YAW),
			y: stretch((dy / box.height) * 1.5, DRAG_PITCH),
		};
	};
	const down = (event: PointerEvent) => {
		if (event.button !== 0) return;
		drag = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			moved: false,
		};
		target.setPointerCapture(event.pointerId);
	};
	const up = (event: PointerEvent) => {
		if (!drag || drag.id !== event.pointerId) return;
		swallowClick = drag.moved;
		drag = null;
		const box = target.getBoundingClientRect();
		const inside =
			event.pointerType === "mouse" &&
			event.clientX >= box.left &&
			event.clientX <= box.right &&
			event.clientY >= box.top &&
			event.clientY <= box.bottom;
		if (inside) aim(event);
		else spring.target = { x: 0, y: 0 };
	};
	const leave = () => {
		if (!drag) spring.target = { x: 0, y: 0 };
	};
	// A drag must not also act as a press of the button.
	const click = (event: MouseEvent) => {
		if (!swallowClick) return;
		swallowClick = false;
		event.preventDefault();
		event.stopPropagation();
	};

	target.addEventListener("pointermove", aim);
	target.addEventListener("pointerdown", down);
	target.addEventListener("pointerup", up);
	target.addEventListener("pointercancel", up);
	target.addEventListener("pointerleave", leave);
	target.addEventListener("click", click, true);
	return () => {
		target.removeEventListener("pointermove", aim);
		target.removeEventListener("pointerdown", down);
		target.removeEventListener("pointerup", up);
		target.removeEventListener("pointercancel", up);
		target.removeEventListener("pointerleave", leave);
		target.removeEventListener("click", click, true);
	};
}
