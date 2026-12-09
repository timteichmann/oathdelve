// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Speed budgets for tests. Timing depends on the machine, so a slow run only
// prints a warning (a ::warning annotation on GitHub Actions) and never
// fails a test.

/** The warning line for a run over budget, or undefined if within it. */
export function slowMessage(
  label: string,
  elapsedMs: number,
  budgetMs: number,
  githubActions: boolean,
): string | undefined {
  if (elapsedMs <= budgetMs) return undefined;
  const text = `${label} took ${elapsedMs.toFixed(1)} ms (budget ${budgetMs} ms)`;
  return githubActions ? `::warning title=Slow: ${label}::${text}` : `warning: ${text}`;
}

/** Warns when elapsedMs exceeds budgetMs. Never throws. */
export function warnIfSlow(label: string, elapsedMs: number, budgetMs: number): void {
  const message = slowMessage(label, elapsedMs, budgetMs, process.env["GITHUB_ACTIONS"] === "true");
  if (message !== undefined) process.stdout.write(message + "\n");
}

/** Runs fn, warns if it took longer than budgetMs, and returns its result. */
export function timed<T>(label: string, budgetMs: number, fn: () => T): T {
  const start = performance.now();
  const result = fn();
  warnIfSlow(label, performance.now() - start, budgetMs);
  return result;
}
