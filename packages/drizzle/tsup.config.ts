import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts"],
	format: ["esm"],
	target: "node18",
	outDir: "dist",
	sourcemap: true,
	clean: false,
	dts: false,
	external: ["@barnacle/core", "futonic"],
});
