// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Prints the version of the next release: package.json holds only
// major.minor (x.y.0) and the patch counts up from the existing vx.y.* tags.
// Run with `node tools/version.ts`.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** The next x.y.z: one more than the highest vx.y.* tag, or x.y.0 if none. */
export function nextVersion(packageVersion: string, tags: readonly string[]): string {
  const match = /^(\d+)\.(\d+)\.\d+$/.exec(packageVersion);
  if (!match) throw new Error(`package.json version is not x.y.z: ${packageVersion}`);
  const [, major, minor] = match;
  const pattern = new RegExp(`^v${major}\\.${minor}\\.(\\d+)$`);
  let highest = -1;
  for (const tag of tags) {
    const patch = pattern.exec(tag.trim());
    if (patch) highest = Math.max(highest, Number(patch[1]));
  }
  return `${major}.${minor}.${highest + 1}`;
}

if (import.meta.main) {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string;
  };
  const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" }).split("\n");
  process.stdout.write(nextVersion(pkg.version, tags) + "\n");
}
