import { LatencyLog } from "./stats.ts";

/**
 * Live timeline viewers: `BENCH_VIEWERS` is `poll:<n>` or `sse:<n>`. With
 * `BENCH_DISTINCT=1`, each viewer has its own filter, so no two share a read.
 * Like the portal, a viewer sends back the rows its snapshot picked. It
 * runs until SIGTERM, then prints one JSON line of stats.
 */
const base = `${process.env.BENCH_HOST_URL}/api/observability/api/public/v2/live`;
const [mode = "poll", countText = "1"] = (
	process.env.BENCH_VIEWERS ?? "poll:1"
).split(":");
const count = Number(countText);
const distinct = process.env.BENCH_DISTINCT === "1";
const AUTH = `Basic ${Buffer.from("pk-bench:sk-bench").toString("base64")}`;

const latency = new LatencyLog();
let requests = 0;
let events = 0;
let bytes = 0;
let traces = 0;
let truncated = 0;
let errors = 0;
let running = true;
const controllers: AbortController[] = [];
const cpuStart = process.cpuUsage();

const filterOf = (i: number) =>
	distinct ? `?q=${encodeURIComponent(`-name:viewer-${i}`)}` : "";

async function poll(i: number) {
	let since: string | undefined;
	let keys: string[] = [];
	let intervalMs = 2000;
	while (running) {
		const started = performance.now();
		const params = new URLSearchParams(filterOf(i).slice(1));
		if (since) params.set("since", since);
		for (const key of keys) params.append("keys", key);
		const url = `${base}?${params}`;
		try {
			const res = await fetch(url, { headers: { authorization: AUTH } });
			const text = await res.text();
			latency.add(performance.now() - started, res.status);
			requests++;
			bytes += text.length;
			if (res.ok) {
				const body = JSON.parse(text);
				since = body.cursor;
				keys = body.keys;
				intervalMs = body.settings.intervalMs;
				traces += body.traces.length;
				if (body.truncated) truncated++;
			} else errors++;
		} catch {
			errors++;
		}
		await Bun.sleep(Math.max(0, intervalMs - (performance.now() - started)));
	}
}

async function sse(i: number) {
	const controller = new AbortController();
	controllers.push(controller);
	const started = performance.now();
	try {
		const res = await fetch(`${base}/stream${filterOf(i)}`, {
			headers: { authorization: AUTH },
			signal: controller.signal,
		});
		requests++;
		if (!res.ok || !res.body) {
			errors++;
			return;
		}
		const decoder = new TextDecoder();
		let buffer = "";
		let first = true;
		const reader = res.body.getReader();
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			const text = decoder.decode(value, { stream: true });
			bytes += text.length;
			buffer += text;
			let end = buffer.indexOf("\n\n");
			while (end >= 0) {
				const block = buffer.slice(0, end);
				buffer = buffer.slice(end + 2);
				const data = block
					.split("\n")
					.find((l) => l.startsWith("data: "))
					?.slice(6);
				if (data) {
					if (first) {
						latency.add(performance.now() - started);
						first = false;
					}
					events++;
					const body = JSON.parse(data);
					traces += body.traces?.length ?? 0;
					if (body.truncated) truncated++;
				}
				end = buffer.indexOf("\n\n");
			}
		}
	} catch {
		if (running) errors++;
	}
}

const viewers = Array.from({ length: count }, (_, i) =>
	mode === "sse" ? sse(i) : poll(i),
);
console.log(JSON.stringify({ ready: true }));

process.on("SIGTERM", async () => {
	running = false;
	for (const c of controllers) c.abort();
	await Promise.race([Promise.all(viewers), Bun.sleep(3000)]);
	const cpu = process.cpuUsage(cpuStart);
	console.log(
		JSON.stringify({
			mode,
			viewers: count,
			distinct,
			requests,
			events,
			traces,
			truncated,
			errors,
			kb: Math.round(bytes / 1024),
			latency: latency.summary(),
			cpuMs: Math.round((cpu.user + cpu.system) / 1000),
		}),
	);
	process.exit(0);
});
