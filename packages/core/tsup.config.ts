import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts", "src/client.ts"],
	format: ["esm"],
	target: "node18",
	outDir: "dist",
	splitting: true,
	sourcemap: true,
	clean: false,
	dts: false,
});
