// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Saves in IndexedDB, falling back to localStorage where IndexedDB is not
// available (some private modes). Writes are bundled with a short delay
// and flushed at once when the page is hidden or closed, so leaving the
// app never loses progress.

const DB_NAME = "oathdelve";
const STORE = "save";
const DELAY_MS = 400;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"));
  });
}

/** One saved record (e.g. "progress" or "settings"). */
export class Storage {
  private readonly key: string;
  private readonly localKey: string;
  private db: IDBDatabase | undefined;
  private pending: string | undefined;
  private timer = 0;

  constructor(key: string) {
    this.key = key;
    this.localKey = `oathdelve.${key}`;
  }

  /** Loads the saved JSON, or undefined if there is none or it cannot be read. */
  async load(): Promise<unknown> {
    try {
      this.db = await openDb();
      const text = await new Promise<unknown>((resolve, reject) => {
        const request = this.db?.transaction(STORE, "readonly").objectStore(STORE).get(this.key);
        if (!request) return resolve(undefined);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("read failed"));
      });
      if (typeof text === "string") return JSON.parse(text) as unknown;
    } catch {
      this.db = undefined;
    }
    try {
      const text = localStorage.getItem(this.localKey);
      return text === null ? undefined : (JSON.parse(text) as unknown);
    } catch {
      return undefined;
    }
  }

  /** Saves `data` soon. */
  save(data: unknown): void {
    this.pending = JSON.stringify(data);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), DELAY_MS);
  }

  /** Writes any pending save now. */
  flush(): void {
    clearTimeout(this.timer);
    const text = this.pending;
    if (text === undefined) return;
    this.pending = undefined;
    // localStorage too: synchronous, so it survives a closing page.
    try {
      localStorage.setItem(this.localKey, text);
    } catch {
      // Full or unavailable: IndexedDB may still work.
    }
    try {
      this.db?.transaction(STORE, "readwrite").objectStore(STORE).put(text, this.key);
    } catch {
      // The localStorage copy above stands in.
    }
  }

  /** Flushes when the page is hidden or closed. */
  flushOnHide(): void {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.flush();
    });
    window.addEventListener("pagehide", () => this.flush());
  }
}
