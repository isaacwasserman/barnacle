import { $ } from "bun";

await $`rm -rf dist`;
await $`bunx tsup`;
await $`bunx tsc --project tsconfig.build.json`;
await $`bunx @tailwindcss/cli -i src/styles.css -o dist/styles.css --minify`;
await $`cp src/theme.css dist/theme.css`;
await $`cp src/theme-vars.css dist/theme-vars.css`;
console.log("build complete");
