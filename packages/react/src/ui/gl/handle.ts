/**
 * Chrome rack handles: a bent round bar on each rack ear, drawn in 3D. One
 * WebGL context draws every handle and copies the result into the 2D canvas
 * of each ear, so a page with many handles still uses a single context.
 */

type Vec3 = [number, number, number];
type Mesh = { pos: number[]; nor: number[]; idx: number[] };

/** Toward the light: top left, mostly in front of the rack. */
const LIGHT = normalize([-0.42, 0.24, 0.87]);
const TUBE = 4.2;
const DEPTH = 28;
const BEND = TUBE * 2.2;
const SHADOW_POINTS = 48;
/** The viewer is this far above the middle of the ear, in px. */
const VIEWER_HEIGHT = 80;
const VIEWER_DISTANCE = 520;

function normalize(v: number[]): Vec3 {
	const l = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
	return [(v[0] ?? 0) / l, (v[1] ?? 0) / l, (v[2] ?? 0) / l];
}

/**
 * The bar's center line in the y-z plane: straight out of the ear, a bend,
 * the grip, a bend, and straight back in.
 */
function centerLine(half: number, depth: number, bend: number): Vec3[] {
	const pts: Vec3[] = [];
	const line = (y0: number, z0: number, y1: number, z1: number, n: number) => {
		for (let i = 0; i < n; i++)
			pts.push([0, y0 + ((y1 - y0) * i) / n, z0 + ((z1 - z0) * i) / n]);
	};
	const arc = (cy: number, cz: number, down: boolean, n: number) => {
		for (let i = 0; i < n; i++) {
			const a = (Math.PI / 2) * (down ? 1 - i / n : i / n);
			pts.push([
				0,
				cy + (down ? 1 : -1) * bend * Math.sin(a),
				cz + bend * Math.cos(a),
			]);
		}
	};
	line(half, -1, half, depth - bend, 8);
	arc(half - bend, depth - bend, true, 16);
	line(half - bend, depth, -half + bend, depth, 16);
	arc(-half + bend, depth - bend, false, 16);
	line(-half, depth - bend, -half, -1, 8);
	pts.push([0, -half, -1]);
	return pts;
}

/** A tube around a center line in the y-z plane. */
function tube(line: Vec3[], radius: number, sides = 28): Mesh {
	const mesh: Mesh = { pos: [], nor: [], idx: [] };
	line.forEach((p, i) => {
		const a = line[Math.max(i - 1, 0)] as Vec3;
		const b = line[Math.min(i + 1, line.length - 1)] as Vec3;
		const t = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
		// The line is in the y-z plane, so x is always across it.
		const v = normalize([0, -t[2], t[1]]);
		for (let s = 0; s <= sides; s++) {
			const angle = (s / sides) * Math.PI * 2;
			const n: Vec3 = [
				Math.cos(angle),
				v[1] * Math.sin(angle),
				v[2] * Math.sin(angle),
			];
			mesh.pos.push(
				p[0] + n[0] * radius,
				p[1] + n[1] * radius,
				p[2] + n[2] * radius,
			);
			mesh.nor.push(...n);
		}
	});
	ring(mesh, line.length, sides);
	return mesh;
}

/** A mounting boss: a short wall and a low dome, turned about the z axis. */
function boss(y: number, radius: number, height: number): Mesh {
	const mesh: Mesh = { pos: [], nor: [], idx: [] };
	const sides = 36;
	const wall = height * 0.35;
	const dome = height - wall;
	const profile: [number, number, number, number][] = [];
	for (let i = 0; i <= 2; i++) profile.push([radius, (wall * i) / 2, 1, 0]);
	for (let i = 1; i <= 14; i++) {
		const a = (Math.PI / 2) * (i / 14);
		const nr = dome * Math.cos(a);
		const nz = radius * Math.sin(a);
		const l = Math.hypot(nr, nz);
		profile.push([
			radius * Math.cos(a),
			wall + dome * Math.sin(a),
			nr / l,
			nz / l,
		]);
	}
	for (const [r, z, nr, nz] of profile)
		for (let s = 0; s <= sides; s++) {
			const a = (s / sides) * Math.PI * 2;
			mesh.pos.push(r * Math.cos(a), y + r * Math.sin(a), z);
			mesh.nor.push(nr * Math.cos(a), nr * Math.sin(a), nz);
		}
	ring(mesh, profile.length, sides);
	return mesh;
}

/** Joins rows of `sides + 1` vertices into triangles. */
function ring(mesh: Mesh, rows: number, sides: number) {
	for (let i = 0; i < rows - 1; i++)
		for (let s = 0; s < sides; s++) {
			const a = i * (sides + 1) + s;
			const b = a + sides + 1;
			mesh.idx.push(a, b, a + 1, a + 1, b, b + 1);
		}
}

function merge(parts: Mesh[]): Mesh {
	const out: Mesh = { pos: [], nor: [], idx: [] };
	for (const part of parts) {
		const base = out.pos.length / 3;
		out.pos.push(...part.pos);
		out.nor.push(...part.nor);
		for (const i of part.idx) out.idx.push(i + base);
	}
	return out;
}

const CHROME_VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uProj; uniform vec3 uCam;
varying vec3 vPos; varying vec3 vNor;
void main() { vPos = aPos; vNor = aNor; gl_Position = uProj * vec4(aPos - uCam, 1.0); }`;

// Chrome reflects a studio: a pale wall over a darker desk, a tall softbox
// at the top left, a strip light at the right, a window and a black flag, and
// the black rack behind. It has no horizontal lines: the grip and its bends
// reflect them at different heights, which shows as a seam.
const CHROME_FS = `
precision highp float;
varying vec3 vPos; varying vec3 vNor;
uniform vec3 uCam; uniform vec3 uLight;
vec3 env(vec3 r) {
	float c = 0.24 + 0.16 * smoothstep(-0.6, 0.8, r.y);
	vec3 d = r - uLight;
	c += 4.2 * exp(-pow(d.x / 0.16, 4.0)) * exp(-pow(d.y / 0.42, 4.0)) * step(0.0, r.z);
	c += 1.8 * exp(-pow((r.x - 0.85) / 0.12, 2.0)) * exp(-pow((r.y - 0.12) / 0.25, 2.0));
	c += 2.6 * exp(-pow((r.x + 0.55) / 0.11, 2.0)) * smoothstep(-0.35, 0.15, r.y);
	c *= 1.0 - 0.8 * exp(-pow((r.x - 0.22) / 0.13, 2.0)) * (1.0 - smoothstep(0.5, 0.9, r.y));
	float rack = smoothstep(-0.2, -0.7, r.z) * (1.0 - smoothstep(0.25, 0.75, r.y));
	return vec3(mix(c, 0.03, rack)) * vec3(0.94, 0.97, 1.03);
}
void main() {
	vec3 n = normalize(vNor);
	vec3 v = normalize(uCam - vPos);
	if (dot(n, v) < 0.0) n = -n;
	vec3 r = reflect(-v, n);
	float fresnel = 0.7 + 0.3 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
	vec3 c = env(r) * fresnel * vec3(0.96, 0.97, 1.0);
	// Less light reaches the bar where it goes into the ear.
	c *= mix(0.62, 1.0, smoothstep(-1.0, 3.0, vPos.z));
	c = c / (1.0 + c);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

const SHADOW_VS = `
attribute vec2 aXY; uniform mat4 uProj; uniform vec3 uCam; varying vec3 vPos;
void main() { vPos = vec3(aXY, 0.0); gl_Position = uProj * vec4(vPos - uCam, 1.0); }`;

// A soft shadow on the ear: the distance from the light ray to the bar's
// center line, with a penumbra that grows with that distance.
const SHADOW_FS = `
precision highp float;
varying vec3 vPos;
uniform vec3 uLight; uniform vec3 uLine[${SHADOW_POINTS}]; uniform float uRadius; uniform vec2 uEar;
void main() {
	if (vPos.x < uEar.x || vPos.x > uEar.y) discard;
	float shade = 0.0;
	for (int i = 0; i < ${SHADOW_POINTS - 1}; i++) {
		vec3 a = uLine[i], b = uLine[i + 1];
		vec3 d2 = b - a, w = vPos - a;
		float bb = dot(uLight, d2), cc = dot(d2, d2), dd = dot(uLight, w), ee = dot(d2, w);
		float den = cc - bb * bb;
		float s = den > 1e-5 ? max((bb * ee - cc * dd) / den, 0.0) : 0.0;
		float t = clamp((bb * s + ee) / cc, 0.0, 1.0);
		s = max(dot(a + d2 * t - vPos, uLight), 0.0);
		float dist = length(vPos + uLight * s - (a + d2 * t));
		float pen = 0.6 + 0.22 * s;
		shade = max(shade, 1.0 - smoothstep(uRadius - pen, uRadius + pen, dist));
	}
	gl_FragColor = vec4(0.0, 0.0, 0.0, shade * 0.62);
}`;

type Renderer = {
	gl: WebGLRenderingContext;
	canvas: HTMLCanvasElement;
	chrome: WebGLProgram;
	shadow: WebGLProgram;
	pos: WebGLBuffer;
	nor: WebGLBuffer;
	idx: WebGLBuffer;
	quad: WebGLBuffer;
};

/** undefined: not tried yet; null: no WebGL here. */
let shared: Renderer | null | undefined;

function compile(gl: WebGLRenderingContext, vs: string, fs: string) {
	const program = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vs],
		[gl.FRAGMENT_SHADER, fs],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

function renderer(): Renderer | null {
	if (shared !== undefined) return shared;
	shared = null;
	const canvas = document.createElement("canvas");
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: true,
		premultipliedAlpha: false,
		preserveDrawingBuffer: true,
	});
	if (!gl?.getExtension("OES_element_index_uint")) return null;
	const chrome = compile(gl, CHROME_VS, CHROME_FS);
	const shadow = compile(gl, SHADOW_VS, SHADOW_FS);
	if (!chrome || !shadow) return null;
	const buffer = () => gl.createBuffer() as WebGLBuffer;
	const quad = buffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-600, -600, 600, -600, -600, 600, 600, 600]),
		gl.STATIC_DRAW,
	);
	canvas.addEventListener("webglcontextlost", () => {
		shared = undefined;
	});
	shared = {
		gl,
		canvas,
		chrome,
		shadow,
		pos: buffer(),
		nor: buffer(),
		idx: buffer(),
		quad,
	};
	return shared;
}

/** An off-axis frustum, so that the plane z = 0 maps onto the canvas pixel for pixel. */
function frustum(
	l: number,
	r: number,
	b: number,
	t: number,
	n: number,
	f: number,
) {
	return [
		(2 * n) / (r - l),
		0,
		0,
		0,
		0,
		(2 * n) / (t - b),
		0,
		0,
		(r + l) / (r - l),
		(t + b) / (t - b),
		-(f + n) / (f - n),
		-1,
		0,
		0,
		(-2 * f * n) / (f - n),
		0,
	];
}

/**
 * Draws the handle of `ear` into `target`, a canvas over the ear. The viewer
 * stands in front of the middle of `rack`, so each handle leans away from it.
 * `reach` is how far, in px, the handle may lean out past the ear.
 * Returns false when this browser has no WebGL.
 */
export function paintHandle(
	target: HTMLCanvasElement,
	ear: HTMLElement,
	rack: HTMLElement,
	reach: number,
): boolean {
	const r = renderer();
	if (!r) return false;
	const { gl } = r;
	const out = target.getContext("2d");
	if (!out) return false;
	const dpr = window.devicePixelRatio || 1;
	const width = target.clientWidth;
	const height = target.clientHeight;
	if (!width || !height) return true;
	const px = (n: number) => Math.round(n * dpr);
	r.canvas.width = target.width = px(width);
	r.canvas.height = target.height = px(height);

	// Handle space: px, origin at the middle of the ear, y up, z toward the viewer.
	const earBox = ear.getBoundingClientRect();
	const rackBox = rack.getBoundingClientRect();
	const box = target.getBoundingClientRect();
	const earX = earBox.left + earBox.width / 2;
	const toCenter = rackBox.left + rackBox.width / 2 - earX;
	// Far enough back that the grip leans out at most `reach` px.
	const distance = Math.max(
		VIEWER_DISTANCE,
		(Math.abs(toCenter) * DEPTH) / Math.max(1, reach - TUBE) + DEPTH,
	);
	const cam: Vec3 = [toCenter, VIEWER_HEIGHT, distance];
	const left = box.left - earX;
	const k = 1 / distance;
	const proj = frustum(
		(left - cam[0]) * k,
		(left + width - cam[0]) * k,
		(-height / 2 - cam[1]) * k,
		(height / 2 - cam[1]) * k,
		1,
		distance * 2,
	);
	// A rack handle has a fixed length; a tall panel does not stretch it.
	const half = Math.min(height / 2 - 18, 70);
	const line = centerLine(half, DEPTH, BEND);
	const mesh = merge([
		tube(line, TUBE),
		boss(half, TUBE * 1.5, 2.4),
		boss(-half, TUBE * 1.5, 2.4),
	]);

	gl.viewport(0, 0, r.canvas.width, r.canvas.height);
	gl.clearColor(0, 0, 0, 0);
	gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

	// The shadow on the ear first, then the chrome over it.
	gl.disable(gl.DEPTH_TEST);
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	gl.useProgram(r.shadow);
	const samples: number[] = [];
	for (let i = 0; i < SHADOW_POINTS; i++)
		samples.push(
			...(line[
				Math.round((i * (line.length - 1)) / (SHADOW_POINTS - 1))
			] as Vec3),
		);
	gl.uniformMatrix4fv(gl.getUniformLocation(r.shadow, "uProj"), false, proj);
	gl.uniform3fv(gl.getUniformLocation(r.shadow, "uCam"), cam);
	gl.uniform3fv(gl.getUniformLocation(r.shadow, "uLight"), LIGHT);
	gl.uniform3fv(gl.getUniformLocation(r.shadow, "uLine"), samples);
	gl.uniform1f(gl.getUniformLocation(r.shadow, "uRadius"), TUBE);
	gl.uniform2f(
		gl.getUniformLocation(r.shadow, "uEar"),
		-earBox.width / 2,
		earBox.width / 2,
	);
	const xy = gl.getAttribLocation(r.shadow, "aXY");
	gl.bindBuffer(gl.ARRAY_BUFFER, r.quad);
	gl.enableVertexAttribArray(xy);
	gl.vertexAttribPointer(xy, 2, gl.FLOAT, false, 0, 0);
	gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	gl.disableVertexAttribArray(xy);

	gl.disable(gl.BLEND);
	gl.enable(gl.DEPTH_TEST);
	gl.useProgram(r.chrome);
	gl.uniformMatrix4fv(gl.getUniformLocation(r.chrome, "uProj"), false, proj);
	gl.uniform3fv(gl.getUniformLocation(r.chrome, "uCam"), cam);
	gl.uniform3fv(gl.getUniformLocation(r.chrome, "uLight"), LIGHT);
	const attributes = [] as number[];
	for (const [name, buffer, data] of [
		["aPos", r.pos, mesh.pos],
		["aNor", r.nor, mesh.nor],
	] as const) {
		const at = gl.getAttribLocation(r.chrome, name);
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
		gl.enableVertexAttribArray(at);
		gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
		attributes.push(at);
	}
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.idx);
	gl.bufferData(
		gl.ELEMENT_ARRAY_BUFFER,
		new Uint32Array(mesh.idx),
		gl.DYNAMIC_DRAW,
	);
	gl.drawElements(gl.TRIANGLES, mesh.idx.length, gl.UNSIGNED_INT, 0);
	for (const at of attributes) gl.disableVertexAttribArray(at);

	out.clearRect(0, 0, target.width, target.height);
	out.drawImage(r.canvas, 0, 0);
	return true;
}
