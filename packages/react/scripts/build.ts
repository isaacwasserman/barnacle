import { $ } from "bun";

const FONTS = [
	"sixtyfour/files/sixtyfour-latin-400-normal.woff2",
	"atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2",
	"atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-500-normal.woff2",
	"atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-600-normal.woff2",
	"red-hat-mono/files/red-hat-mono-latin-400-normal.woff2",
	"red-hat-mono/files/red-hat-mono-latin-500-normal.woff2",
];
const fontPath = (file: string) => Bun.resolveSync(`@fontsource/${file}`, ".");

await $`rm -rf dist`;
await $`bunx tsup`;
await $`bunx tsc --project tsconfig.build.json`;
await $`bunx @tailwindcss/cli -i src/styles.css -o dist/styles.css --minify`;
await $`mkdir -p dist/fonts`;
for (const file of FONTS) await $`cp ${fontPath(file)} dist/fonts/`;
await $`cp ${fontPath("sixtyfour/LICENSE")} dist/fonts/LICENSE-sixtyfour`;
await $`cp ${fontPath("atkinson-hyperlegible-next/LICENSE")} dist/fonts/LICENSE-atkinson-hyperlegible-next`;
await $`cp ${fontPath("red-hat-mono/LICENSE")} dist/fonts/LICENSE-red-hat-mono`;
console.log("build complete");
