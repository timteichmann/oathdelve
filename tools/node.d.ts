// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The few Node built-ins our tools and config use. Declared here instead of
// adding @types/node, so the only packages stay vite, typescript and vitest.

declare module "node:child_process" {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { encoding: "utf8"; stdio?: readonly ("ignore" | "pipe" | "inherit")[]; cwd?: string },
  ): string;
}

declare module "node:fs" {
  export function readFileSync(path: string | URL, encoding: "utf8"): string;
}

declare var process: {
  readonly argv: readonly string[];
  readonly env: Record<string, string | undefined>;
  exitCode: number | undefined;
  readonly stdout: { write(text: string): boolean };
  readonly stderr: { write(text: string): boolean };
};

interface ImportMeta {
  /** True when this module is the entry point run by Node. */
  readonly main?: boolean;
}
