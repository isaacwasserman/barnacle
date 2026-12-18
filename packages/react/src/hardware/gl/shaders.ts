/** The room around each control where its drop shadow can fall, in CSS px. */
export const MARGIN = 28;

export const VERTEX = `#version 300 es
in vec2 a_corner;
in vec4 a_rect;
in vec4 a_param;
uniform vec2 u_size;
out vec2 v_local;
out vec2 v_world;
flat out vec4 v_rect;
flat out vec4 v_param;
void main() {
	vec2 pos = a_rect.xy - ${MARGIN.toFixed(1)} + a_corner * (a_rect.zw + ${(MARGIN * 2).toFixed(1)});
	v_world = pos;
	v_local = pos - (a_rect.xy + a_rect.zw * 0.5);
	v_rect = a_rect;
	v_param = a_param;
	vec2 clip = pos / u_size * 2.0 - 1.0;
	gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

/*
 * Each control is a height field. The shader finds the normal from the height
 * at four near points, then lights it with one point light and a soft studio
 * environment. Coordinates: x right, y down, z toward the viewer, in CSS px.
 * v_param: x = type; y, z = per type (key: press depth 0..1, cap; knob: angle,
 * look; toggle: flip from 0 down to 1 up). Toggle geometry is drawn for a 22 px
 * wide box and scaled to the real box.
 */
export const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_world;
flat in vec4 v_rect;
flat in vec4 v_param;
uniform vec3 u_light;
uniform vec3 u_face;
uniform vec3 u_faceHi;
uniform vec3 u_steel;
uniform vec3 u_steelHi;
uniform vec3 u_bake;
uniform vec3 u_bakeHi;
uniform vec3 u_glass;
uniform vec3 u_key;
uniform vec3 u_keyHi;
uniform vec3 u_glow;
uniform vec3 u_accent;
uniform vec2 u_finish;
uniform float u_shadow;
out vec4 o;

const float KEY = 0.0;
const float KNOB = 1.0;
const float FADER = 2.0;
const float TOGGLE = 3.0;
const float PI = 3.14159265;

float sdBox(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + r;
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdSeg(vec2 p, vec2 a, vec2 b, float w) {
	vec2 pa = p - a;
	vec2 ba = b - a;
	float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
	return length(pa - ba * h) - w;
}
float sdHex(vec2 p, float r) {
	const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
	p = abs(p);
	p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
	p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
	return length(p) * sign(p.y);
}
vec2 rot(vec2 p, float a) {
	float c = cos(a);
	float s = sin(a);
	return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
/* A rounded shoulder: 0 at the edge, 1 after width px inside. */
float shoulder(float d, float width) {
	float k = clamp(-d / width, 0.0, 1.0);
	return 1.0 - (1.0 - k) * (1.0 - k);
}

float type() { return v_param.x; }
vec2 half_() { return v_rect.zw * 0.5; }
float radius() { return min(v_rect.z, v_rect.w) * 0.5; }
float press() { return clamp(v_param.y, 0.0, 1.0); }
float partScale() { return type() == TOGGLE ? v_rect.z / 22.0 : 1.0; }
/* The knob's pointer direction. 0 points up; the angle turns clockwise. */
vec2 pointer() {
	float a = radians(v_param.y);
	return vec2(sin(a), -cos(a));
}

/* Toggle geometry: s = 1 leans down, -1 leans up. */
float batSide() { return 1.0 - 2.0 * v_param.y; }
vec2 batTip() { return vec2(0.0, batSide() * 13.0 + 1e-3); }
float batTipHeight() { return 25.0 - 5.0 * abs(batSide()); }
/* x: distance to the bat's edge, y: 0..1 along it, z: its radius there. */
vec3 bat(vec2 p) {
	vec2 a = batTip();
	float t = clamp(dot(p, a) / dot(a, a), 0.0, 1.0);
	float r = mix(2.3, 3.9, t * t);
	return vec3(length(p - a * t) - r, t, r);
}

float silhouette(vec2 p) {
	float t = type();
	if (t == KEY) return sdBox(p, half_(), v_param.z > 0.5 ? 4.0 : 3.0);
	if (t == FADER) return sdBox(p, half_(), 2.0);
	if (t == TOGGLE) return min(sdHex(p, 8.6), bat(p).x);
	return length(p) - radius() * (v_param.z == 2.0 ? 0.72 : 1.0);
}

/* The height of the part above the panel, for its shadow. */
float lift() {
	float t = type();
	if (t == KEY) return mix(7.0, 2.0, press());
	if (t == FADER) return 9.0;
	if (t == TOGGLE) return 16.0;
	return 15.0;
}

float keyHeight(vec2 p) {
	bool cap = v_param.z > 0.5;
	float d = silhouette(p);
	float top = mix(6.5, 2.5, press());
	float wall = cap ? 5.0 : 3.2;
	vec2 h = half_() - wall;
	vec2 q = clamp(abs(p) / max(h, vec2(1.0)), 0.0, 1.0);
	float dish = (1.0 - q.x * q.x) * (1.0 - q.y * q.y);
	return top * shoulder(d, wall) - (cap ? -0.6 : 0.5) * dish;
}

float knobHeight(vec2 p) {
	float R = radius();
	float r = length(p);
	float look = v_param.z;
	vec2 rel = rot(p, -radians(v_param.y));
	float theta = atan(rel.x, -rel.y);
	if (look == 2.0) {
		float k = clamp(r / (R * 0.72), 0.0, 1.0);
		return 12.0 * sqrt(1.0 - k * k * k);
	}
	if (look == 1.0) {
		float body = 11.0 * shoulder(r - R, 3.5);
		float band = smoothstep(R * 0.68, R * 0.76, r);
		float flute = 0.5 + 0.5 * cos(theta * 12.0);
		float top = 1.8 * (1.0 - pow(clamp(r / (R * 0.72), 0.0, 1.0), 2.0));
		return body + mix(top, -1.1 * flute, band);
	}
	float rc = R * 0.56;
	float skirt = 9.0 * shoulder(r - R, 3.0);
	float knurl = 0.5 + 0.5 * cos(theta * 48.0);
	skirt -= 1.0 * knurl * smoothstep(R * 0.62, R * 0.7, r);
	float cap = 14.0 + 0.6 * (1.0 - pow(clamp(r / rc, 0.0, 1.0), 2.0));
	float h = mix(skirt, cap, smoothstep(rc, rc - 1.2, r));
	vec2 dir = pointer();
	float groove = sdSeg(p, dir * R * 0.16, dir * R * 0.5, 0.9);
	return h - 0.9 * smoothstep(0.6, -0.4, groove);
}

/* x: nut, y: bushing, z: bat. -1 where a part is absent. */
vec3 toggleParts(vec2 p) {
	float hex = sdHex(p, 8.6);
	float nut = hex < 0.0 ? 4.0 * shoulder(hex, 1.4) : -1.0;
	float rb = length(p);
	float bush = rb < 5.2 ? 5.0 + 2.0 * shoulder(rb - 5.2, 1.6) : -1.0;
	vec3 b = bat(p);
	float batH = -1.0;
	if (b.x < 0.0) {
		float across = clamp(-b.x / b.z, 0.0, 1.0);
		float round_ = b.z * sqrt(1.0 - (1.0 - across) * (1.0 - across));
		batH = mix(8.0, batTipHeight(), b.y) + round_ * 0.9;
	}
	return vec3(nut, bush, batH);
}

float height(vec2 p) {
	float t = type();
	if (t == KNOB) return knobHeight(p);
	if (t == KEY) return keyHeight(p);
	if (t == TOGGLE) {
		vec3 parts = toggleParts(p);
		return max(max(parts.x, parts.y), max(parts.z, 0.0));
	}
	vec2 h = half_();
	float s = h.x > h.y ? p.y : p.x;
	float ridges = 0.5 * (0.5 + 0.5 * cos(s * PI * 0.5)) * step(1.6, abs(s));
	return 9.0 * shoulder(silhouette(p), 2.4) - ridges;
}

struct Mat {
	vec3 albedo;
	float metal;
	float rough;
	vec3 tangent;
	float aniso;
	vec3 emit;
	float coat;
};

Mat material(vec2 p) {
	float t = type();
	Mat m = Mat(u_steel, 1.0, 0.3, vec3(1.0, 0.0, 0.0), 0.0, vec3(0.0), 0.0);
	if (t == KEY) {
		bool cap = v_param.z > 0.5;
		m.albedo = cap ? u_bake : mix(u_key, u_keyHi, 0.55);
		m.metal = cap ? 0.0 : 0.15;
		m.rough = cap ? 0.62 : 0.42;
		m.coat = cap ? 0.15 : 0.22;
		return m;
	}
	if (t == TOGGLE) {
		vec3 parts = toggleParts(p);
		if (parts.z >= max(parts.x, parts.y)) {
			m.rough = 0.1;
			m.tangent = vec3(normalize(batTip()), 0.0);
			m.aniso = 0.55;
			m.albedo = u_steelHi;
		} else if (parts.y >= parts.x) {
			m.rough = 0.22;
			float thread = 0.5 + 0.5 * cos(length(p) * 4.0);
			m.albedo = u_steel * (0.8 + 0.2 * thread);
		} else {
			m.rough = 0.38;
			m.albedo = u_steel * 0.85;
		}
		return m;
	}
	if (t == FADER) {
		vec2 h = half_();
		float s = h.x > h.y ? p.y : p.x;
		m.tangent = h.x > h.y ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
		m.aniso = 0.7;
		if (abs(s) < 1.1) {
			m.albedo = u_accent;
			m.metal = 0.0;
			m.emit = u_accent * 0.3;
		}
		return m;
	}
	float R = radius();
	float r = length(p);
	float look = v_param.z;
	vec2 dir = pointer();
	if (look == 2.0) {
		m.albedo = u_glass;
		m.metal = 0.0;
		m.rough = 0.12;
		m.coat = 1.0;
		float dot_ = length(p - dir * R * 0.5);
		m.emit = u_glow * (smoothstep(3.2, 1.5, dot_) * 1.4 + smoothstep(9.0, 2.0, dot_) * 0.25);
		return m;
	}
	if (look == 1.0) {
		m.albedo = u_bake;
		m.metal = 0.0;
		m.rough = 0.22;
		m.coat = 0.6;
		float line = sdSeg(p, dir * R * 0.12, dir * R * 0.62, 1.3);
		m.albedo = mix(m.albedo, vec3(0.94, 0.89, 0.73), smoothstep(0.5, -0.5, line));
		return m;
	}
	if (r < R * 0.56) {
		m.rough = 0.26;
		m.tangent = normalize(vec3(-p.y, p.x, 0.0) + vec3(1e-4, 0.0, 0.0));
		m.aniso = 0.9;
		float groove = sdSeg(p, dir * R * 0.16, dir * R * 0.5, 0.9);
		m.albedo = mix(m.albedo, u_bake, smoothstep(0.6, -0.4, groove));
		return m;
	}
	m.albedo = u_bake;
	m.metal = 0.0;
	m.rough = 0.35;
	return m;
}

vec3 environment(vec3 R, float rough) {
	float sky = smoothstep(-0.9, 0.9, -R.y * 0.7 - R.x * 0.3);
	vec3 env = mix(vec3(0.03), vec3(0.75), sky);
	float band = smoothstep(0.5 + rough * 0.4, 0.0, abs(R.y + 0.35));
	return env + vec3(0.35) * band * (1.0 - rough);
}

vec3 shade(vec3 N, vec3 P, Mat m) {
	vec3 L = normalize(u_light - P);
	vec3 V = vec3(0.0, 0.0, 1.0);
	vec3 H = normalize(L + V);
	float ndl = max(dot(N, L), 0.0);
	float ndh = max(dot(N, H), 0.0);
	float shin = mix(6.0, 260.0, pow(1.0 - m.rough, 2.0));
	float spec = pow(ndh, shin) * (shin + 8.0) / 64.0;
	if (m.aniso > 0.0) {
		vec3 T = normalize(m.tangent - N * dot(m.tangent, N));
		float th = dot(T, H);
		float aniso = pow(sqrt(max(1.0 - th * th, 0.0)), shin * 0.6) * (shin * 0.6 + 8.0) / 96.0;
		spec = mix(spec, aniso, m.aniso);
	}
	vec3 F0 = mix(vec3(0.04), m.albedo, m.metal);
	float fres = pow(1.0 - max(N.z, 0.0), 5.0);
	vec3 F = F0 + (1.0 - F0) * fres * (1.0 - m.rough);
	vec3 diffuse = m.albedo * (1.0 - m.metal) * (0.2 + 0.95 * ndl);
	vec3 R = reflect(-V, N);
	vec3 col = diffuse + F * (environment(R, m.rough) * 0.55 + spec * ndl * 1.5);
	if (m.coat > 0.0) {
		float c = pow(ndh, 400.0) * 6.0 + pow(1.0 - N.z, 3.0) * 0.08;
		col += m.coat * vec3(c) + m.coat * 0.04 * environment(R, 0.0) * fres;
	}
	/* Side walls face away from the viewer and catch less light. */
	col *= mix(0.55, 1.0, smoothstep(0.35, 0.9, N.z));
	return col + m.emit;
}

void main() {
	float S = partScale();
	vec2 p = v_local / S;
	float d = silhouette(p) * S;
	float cover = clamp(0.5 - d, 0.0, 1.0);

	float h = lift() * S;
	vec2 away = (v_world - u_light.xy) / u_light.z;
	float reach = min(length(away), 1.2);
	vec2 offset = normalize(away + vec2(0.0, 1e-3)) * (0.35 + reach) * h * 0.5;
	float blur = 1.0 + h * 0.5;
	float castShadow = 1.0 - smoothstep(-blur, blur, silhouette((v_local - offset) / S) * S);
	float contact = 1.0 - smoothstep(0.0, 2.5 + h * 0.15, d);
	if (type() == KEY) contact *= 0.6;
	float shadow = castShadow * u_shadow * 0.85 + contact * u_shadow * 0.55;
	if (type() == KEY) {
		/* The gap of the panel hole that the key sits in. */
		shadow += smoothstep(1.3, 0.3, d) * smoothstep(-0.5, 0.6, d) * u_shadow * 0.4;
	}
	shadow = clamp(shadow, 0.0, 0.9) * (1.0 - cover);

	if (cover <= 0.0 && shadow < 0.002) discard;

	vec3 lit = vec3(0.0);
	if (cover > 0.0) {
		float e = 0.75;
		float hx = height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0));
		float hy = height(p + vec2(0.0, e)) - height(p - vec2(0.0, e));
		vec3 N = normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
		vec3 P = vec3(v_world, height(p) * S);
		lit = shade(N, P, material(p));
		lit = pow(lit, vec3(1.0 / 2.2));
	}
	o = vec4(lit * cover, cover + shadow);
}`;
