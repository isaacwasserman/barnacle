/**
 * Sets each published package to `<major>.<minor>.<patch + 1>-canary.<sha>`
 * and pins its `@barnacle/*` dependencies to those exact canary versions.
 */
const PACKAGES = ["core", "drizzle", "react"];
const sha = (process.argv[2] ?? "").slice(0, 7);
if (!sha) throw new Error("usage: bun scripts/canary-version.ts <sha>");

const manifests = await Promise.all(
	PACKAGES.map(async (dir) => {
		const path = `packages/${dir}/package.json`;
		return { path, pkg: await Bun.file(path).json() };
	}),
);

const versions = new Map<string, string>();
for (const { pkg } of manifests) {
	const [major, minor, patch] = pkg.version
		.split("-")[0]
		.split(".")
		.map(Number);
	pkg.version = `${major}.${minor}.${patch + 1}-canary.${sha}`;
	versions.set(pkg.name, pkg.version);
}

for (const { path, pkg } of manifests) {
	for (const name of Object.keys(pkg.dependencies ?? {})) {
		const version = versions.get(name);
		if (version) pkg.dependencies[name] = version;
	}
	await Bun.write(path, `${JSON.stringify(pkg, null, "\t")}\n`);
	console.log(`${pkg.name}@${pkg.version}`);
}
