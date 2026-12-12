export function percentile(sorted: number[], p: number): number {
	if (!sorted.length) return 0;
	const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
	return sorted[Math.max(0, index)] ?? 0;
}

export function summarize(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	const total = sorted.reduce((sum, v) => sum + v, 0);
	return {
		count: sorted.length,
		mean: sorted.length ? total / sorted.length : 0,
		p50: percentile(sorted, 0.5),
		p95: percentile(sorted, 0.95),
		p99: percentile(sorted, 0.99),
		max: sorted.at(-1) ?? 0,
	};
}

export class LatencyLog {
	private values: number[] = [];
	private failures = 0;

	add(ms: number, status = 200) {
		this.values.push(ms);
		if (status >= 300) this.failures++;
	}

	reset() {
		this.values = [];
		this.failures = 0;
	}

	summary() {
		return { ...summarize(this.values), failures: this.failures };
	}
}

/** Samples RSS and heap every 50 ms and keeps the peak and the baseline. */
export class MemorySampler {
	private baseline = process.memoryUsage();
	private peakRss = 0;
	private peakHeap = 0;
	private timer: ReturnType<typeof setInterval>;

	constructor() {
		this.timer = setInterval(() => this.sample(), 50);
		this.timer.unref();
		this.reset();
	}

	private sample() {
		const now = process.memoryUsage();
		this.peakRss = Math.max(this.peakRss, now.rss);
		this.peakHeap = Math.max(this.peakHeap, now.heapUsed);
	}

	reset() {
		Bun.gc(true);
		this.baseline = process.memoryUsage();
		this.peakRss = this.baseline.rss;
		this.peakHeap = this.baseline.heapUsed;
	}

	summary() {
		this.sample();
		const mb = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10;
		return {
			baselineRssMb: mb(this.baseline.rss),
			peakRssMb: mb(this.peakRss),
			addedRssMb: mb(this.peakRss - this.baseline.rss),
			peakHeapMb: mb(this.peakHeap),
			addedHeapMb: mb(this.peakHeap - this.baseline.heapUsed),
		};
	}

	stop() {
		clearInterval(this.timer);
	}
}
