// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A small driver for headless Chromium over the DevTools Protocol, built on
// Node built-ins only: screenshots, taps and drags in logical (game) pixels,
// script evaluation, and console errors.
//
//   node tools/browser.ts shot <url> <out.png> [--size 390x844] [--dpr 3] [--wait 1000]
//   node tools/browser.ts eval <url> <expression> [--wait 1000]

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";

export interface LaunchOptions {
  /** Viewport in CSS pixels (default 390x844, a portrait phone). */
  readonly width?: number;
  readonly height?: number;
  /** Device pixel ratio (default 3). */
  readonly dpr?: number;
  /** Chromium binary (default $CHROMIUM or "chromium"). */
  readonly binary?: string;
  /** Use the GPU instead of software rendering. */
  readonly gpu?: boolean;
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class Browser {
  /** Console errors and uncaught exceptions seen so far. */
  readonly errors: string[] = [];
  /** All console messages seen so far, as "type: text". */
  readonly console: string[] = [];
  private readonly ws: WebSocket;
  private readonly kill: () => Promise<void>;
  private nextId = 0;
  private readonly pending = new Map<number, (message: CdpMessage) => void>();
  private readonly waiters: { method: string; resolve: () => void }[] = [];

  private constructor(ws: WebSocket, kill: () => Promise<void>) {
    this.ws = ws;
    this.kill = kill;
    ws.onmessage = (event: MessageEvent) => this.receive(JSON.parse(String(event.data)) as CdpMessage);
  }

  static async launch(options: LaunchOptions = {}): Promise<Browser> {
    const width = options.width ?? 390;
    const height = options.height ?? 844;
    const dpr = options.dpr ?? 3;
    const port = 9300 + Math.floor(Math.random() * 600);
    const profile = mkdtempSync("/tmp/oathdelve-chromium-");
    const args = [
      "--headless",
      "--no-sandbox",
      "--no-first-run",
      "--mute-audio",
      "--hide-scrollbars",
      "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      ...(options.gpu ? [] : ["--disable-gpu"]),
      "about:blank",
    ];
    const child = spawn(options.binary ?? process.env["CHROMIUM"] ?? "chromium", args, { stdio: "ignore" });
    const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
    const kill = async (): Promise<void> => {
      child.kill();
      await Promise.race([exited, sleep(5000)]);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    };
    let url: string | undefined;
    for (let i = 0; i < 100 && url === undefined; i++) {
      try {
        const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as {
          type: string;
          webSocketDebuggerUrl: string;
        }[];
        url = targets.find((t) => t.type === "page")?.webSocketDebuggerUrl;
      } catch {
        await sleep(100);
      }
    }
    if (url === undefined) {
      await kill();
      throw new Error("Chromium did not start");
    }
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error("Could not connect to Chromium"));
    });
    const browser = new Browser(ws, kill);
    await browser.send("Runtime.enable");
    await browser.send("Page.enable");
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile: true,
    });
    await browser.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    return browser;
  }

  /** Sends a raw DevTools Protocol command. */
  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, (message) => {
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result ?? {});
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Opens url and waits for the load event. */
  async goto(url: string): Promise<void> {
    const loaded = this.waitFor("Page.loadEventFired");
    await this.send("Page.navigate", { url });
    await loaded;
  }

  /** Evaluates a JS expression in the page (awaiting promises) and returns its value. */
  async evaluate<T = unknown>(expression: string): Promise<T> {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    const details = result["exceptionDetails"] as { text: string; exception?: { description?: string } } | undefined;
    if (details) throw new Error(details.exception?.description ?? details.text);
    return (result["result"] as { value: T }).value;
  }

  /** Waits real time (the page keeps running). */
  wait(ms: number): Promise<void> {
    return sleep(ms);
  }

  /** Saves a PNG of the viewport at device resolution. */
  async screenshot(path: string): Promise<void> {
    const result = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path, decodeBase64(String(result["data"])));
  }

  /** Converts logical (canvas) pixels to CSS pixels of the page. */
  async toCss(x: number, y: number): Promise<{ x: number; y: number }> {
    return this.evaluate(`(() => {
      const c = document.querySelector("canvas");
      const r = c.getBoundingClientRect();
      return { x: r.left + (${x} + 0.5) * r.width / c.width, y: r.top + (${y} + 0.5) * r.height / c.height };
    })()`);
  }

  /** Taps at logical pixel (x, y). */
  async tap(x: number, y: number): Promise<void> {
    const p = await this.toCss(x, y);
    await this.touch("touchStart", [p]);
    await this.touch("touchEnd", []);
  }

  /** Drags one finger from (x0, y0) to (x1, y1) in logical pixels. */
  async drag(x0: number, y0: number, x1: number, y1: number, steps = 10): Promise<void> {
    const a = await this.toCss(x0, y0);
    const b = await this.toCss(x1, y1);
    await this.touch("touchStart", [a]);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.touch("touchMove", [{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }]);
    }
    await this.touch("touchEnd", []);
  }

  async close(): Promise<void> {
    this.ws.close();
    await this.kill();
  }

  private touch(type: string, points: { x: number; y: number }[]): Promise<Record<string, unknown>> {
    return this.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  }

  private waitFor(method: string): Promise<void> {
    return new Promise((resolve) => this.waiters.push({ method, resolve }));
  }

  private receive(message: CdpMessage): void {
    if (message.id !== undefined) {
      this.pending.get(message.id)?.(message);
      this.pending.delete(message.id);
      return;
    }
    const params = message.params ?? {};
    if (message.method === "Runtime.consoleAPICalled") {
      const args = (params["args"] as { value?: unknown; description?: string }[] | undefined) ?? [];
      const text = args.map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? ""))).join(" ");
      const type = String(params["type"]);
      this.console.push(`${type}: ${text}`);
      if (type === "error" || type === "assert") this.errors.push(text);
    } else if (message.method === "Runtime.exceptionThrown") {
      const details = params["exceptionDetails"] as { text: string; exception?: { description?: string } };
      this.errors.push(details.exception?.description ?? details.text);
    }
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const waiter = this.waiters[i];
      if (waiter && waiter.method === message.method) {
        this.waiters.splice(i, 1);
        waiter.resolve();
      }
    }
  }
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Parses "--name value" options after the positional arguments. */
export function parseOptions(args: readonly string[]): { positional: string[]; options: Map<string, string> } {
  const positional: string[] = [];
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg.startsWith("--")) {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        options.set(arg.slice(2), next);
        i++;
      } else {
        options.set(arg.slice(2), "");
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

/** Reads --size WxH, --dpr and --gpu into launch options. */
export function launchOptions(options: Map<string, string>): LaunchOptions {
  const [width, height] = (options.get("size") ?? "390x844").split("x").map(Number);
  return {
    width: width ?? 390,
    height: height ?? 844,
    dpr: Number(options.get("dpr") ?? 3),
    gpu: options.has("gpu"),
  };
}

if (import.meta.main) {
  const { positional, options } = parseOptions(process.argv.slice(2));
  const [command, url, arg] = positional;
  if ((command !== "shot" && command !== "eval") || url === undefined || arg === undefined) {
    process.stderr.write("usage: node tools/browser.ts shot <url> <out.png> | eval <url> <expression>\n");
    process.exitCode = 2;
  } else {
    const browser = await Browser.launch(launchOptions(options));
    try {
      await browser.goto(url);
      await browser.wait(Number(options.get("wait") ?? 1000));
      if (command === "shot") await browser.screenshot(arg);
      else process.stdout.write(JSON.stringify(await browser.evaluate(arg), null, 2) + "\n");
      for (const error of browser.errors) process.stderr.write(`console error: ${error}\n`);
      if (browser.errors.length > 0) process.exitCode = 1;
    } finally {
      await browser.close();
    }
  }
}
