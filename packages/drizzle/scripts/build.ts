import { $ } from "bun";

await $`rm -rf dist`;
await $`bunx tsup`;
await $`bunx tsc --project tsconfig.build.json`;
console.log("build complete");
