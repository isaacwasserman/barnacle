import { defineConfig } from "tsup";

export default defineConfig({
	entry: [
		"src/index.ts",
		"src/client.ts",
		"src/otel.ts",
		"src/identity.ts",
		"src/oidc.ts",
	],
	format: ["esm"],
	target: "node18",
	outDir: "dist",
	splitting: true,
	sourcemap: true,
	clean: false,
	dts: false,
});
