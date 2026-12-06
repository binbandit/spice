// Publishes every package to npm from the tarball `bun run release:verify` packed and checked, so npm gets exactly
// those files. A version npm already has is skipped, so a release that failed halfway can be run again. The
// release workflow runs it after `bun run release:check`, signed in to npm by trusted publishing (no token):
// `bun run release:publish`.
/* oxlint-disable no-await-in-loop, no-console */
import path from "node:path";

import { $ } from "bun";

import { findWorkspaces, tarballOf } from "./workspace";
import type { Manifest } from "./workspace";

const isPublished = async ({ name, version }: Manifest) => {
  // Prints nothing for a version npm does not have, and fails for a package it does not have.
  const { stdout } = await $`npm view ${`${name}@${version}`} version`
    .nothrow()
    .quiet();
  return stdout.toString().trim() === version;
};

for (const { stagedDir } of await findWorkspaces()) {
  const manifest: Manifest = await Bun.file(
    path.join(stagedDir, "package.json")
  ).json();
  const published = `${manifest.name}@${manifest.version}`;
  if (await isPublished(manifest)) {
    console.log(`skip   ${published}: already on npm`);
    continue;
  }
  // A prerelease (1.2.0-beta.1) goes to `next`, so a plain install keeps getting the latest stable version.
  const tag = manifest.version.includes("-") ? "next" : "latest";
  await $`npm publish ${tarballOf(manifest)} --access public --tag ${tag}`;
  console.log(`published ${published} (${tag})`);
}
