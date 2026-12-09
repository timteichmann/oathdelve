// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The few Node built-ins our tools and config use. Declared here instead of
// adding @types/node, so the only packages stay vite, typescript and vitest.

declare module "node:child_process" {
  export interface ChildProcess {
    kill(signal?: string): boolean;
    readonly exitCode: number | null;
    on(event: "exit", listener: (code: number | null) => void): this;
  }
  export function spawn(
    command: string,
    args: readonly string[],
    options?: { stdio?: "ignore" | "inherit" | "pipe" | readonly ("ignore" | "pipe" | "inherit")[]; cwd?: string },
  ): ChildProcess;
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { encoding: "utf8"; stdio?: readonly ("ignore" | "pipe" | "inherit")[]; cwd?: string },
  ): string;
}

declare module "node:fs" {
  export function readFileSync(path: string | URL, encoding: "utf8"): string;
  export function writeFileSync(path: string | URL, data: string | Uint8Array): void;
  export function mkdtempSync(prefix: string): string;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean; maxRetries?: number }): void;
}

declare module "node:zlib" {
  export function deflateSync(data: Uint8Array, options?: { level?: number }): Uint8Array;
  export function inflateSync(data: Uint8Array): Uint8Array;
}

declare module "node:crypto" {
  export interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: "sha256"): Hash;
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
