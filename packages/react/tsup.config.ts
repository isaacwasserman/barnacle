import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts"],
	format: ["esm"],
	target: "es2022",
	platform: "browser",
	outDir: "dist",
	sourcemap: true,
	clean: false,
	dts: false,
	external: ["react", "react-dom", "react/jsx-runtime", "@barnacle/core"],
	banner: { js: '"use client";' },
});
