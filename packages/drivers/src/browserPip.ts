import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import type {
  PipControlState,
  PipFrameEvent,
  PipUserInput,
  PrunedDomNode,
  PrunedDomSnapshot,
} from "@mingor/shared";
import { wrapUntrustedData } from "@mingor/security-guard";

const CANDIDATE_BROWSER_PATHS: readonly string[] = [
  // macOS Chrome / Edge / Chromium
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  // Windows Chrome / Edge
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  // Linux fallback
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

/**
 * Probes system-installed Chrome/Edge binaries so Mingor avoids bundling
 * a ~180MB Chromium binary while staying < 70MB total installer size.
 */
export function locateSystemBrowserExecutable(): string | null {
  const envOverride = process.env["MINGOR_BROWSER_EXECUTABLE"]?.trim();
  if (envOverride && fs.existsSync(envOverride)) {
    return envOverride;
  }
  for (const candidate of CANDIDATE_BROWSER_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Persistent isolated profile dedicated exclusively to Mingor's virtual browser.
 * NEVER accesses or reads the user's primary Chrome/Edge encrypted cookie database.
 */
export function getPersistentAgentProfileDir(): string {
  const dir = path.join(os.homedir(), ".mingor", "browser-profile");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

interface PendingCdpCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Lightweight native WebSocket Chrome DevTools Protocol (CDP) client (zero npm deps on Node 24+).
 */
export class CdpWebSocketClient {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCdpCall>();
  private readonly listeners = new Map<
    string,
    Set<(params: Record<string, unknown>) => void>
  >();

  async connect(wsUrl: string, timeoutMs = 10_000): Promise<void> {
    if (this.ws) return;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timed out connecting to CDP endpoint: ${wsUrl}`));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve();
      });

      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection failed for CDP: ${wsUrl}`));
      });

      ws.addEventListener("message", (evt) => {
        this.handleRawMessage(String(evt.data));
      });

      ws.addEventListener("close", () => {
        this.ws = null;
        for (const [id, call] of this.pending.entries()) {
          clearTimeout(call.timer);
          this.pending.delete(id);
          call.reject(new Error("CDP WebSocket closed"));
        }
      });
    });
  }

  onEvent(
    method: string,
    handler: (params: Record<string, unknown>) => void,
  ): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 15_000,
  ): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP not connected (method=${method})`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`CDP call "${method}" timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws?.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private handleRawMessage(raw: string): void {
    let msg: {
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      result?: Record<string, unknown>;
      error?: { message?: string };
    };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return;
    }

    if (typeof msg.id === "number") {
      const call = this.pending.get(msg.id);
      if (!call) return;
      clearTimeout(call.timer);
      this.pending.delete(msg.id);
      if (msg.error) {
        call.reject(new Error(msg.error.message ?? "CDP error"));
      } else {
        call.resolve(msg.result ?? {});
      }
      return;
    }

    if (msg.method) {
      const handlers = this.listeners.get(msg.method);
      if (handlers) {
        for (const h of handlers) {
          h(msg.params ?? {});
        }
      }
    }
  }
}

/**
 * In-page DOM pruning script returning at most 255 visible interactive nodes
 * with normalized viewport coordinates (0..1) so LLM & DecisionPlane consume < 1,200 tokens.
 */
const DOM_PRUNE_SCRIPT = `(() => {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const selectorList = 'a,button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"]';
  const els = Array.from(document.querySelectorAll(selectorList));
  const nodes = [];
  for (const el of els) {
    if (nodes.length >= 255) break;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag);
    const label = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    if (!label && tag === 'a' && !el.getAttribute('href')) continue;
    let cssSelector = tag;
    if (el.id) cssSelector = '#' + CSS.escape(el.id);
    else if (el.getAttribute('name')) cssSelector = tag + '[name="' + el.getAttribute('name').replace(/"/g, '') + '"]';
    else if (el.getAttribute('aria-label')) cssSelector = tag + '[aria-label="' + el.getAttribute('aria-label').replace(/"/g, '') + '"]';
    else if (tag === 'a' && el.getAttribute('href')) cssSelector = 'a[href="' + el.getAttribute('href').replace(/"/g, '') + '"]';
    nodes.push({
      id: nodes.length + 1,
      role,
      label,
      selector: cssSelector,
      nx: Math.max(0, Math.min(1, (rect.left + rect.width / 2) / vw)),
      ny: Math.max(0, Math.min(1, (rect.top + rect.height / 2) / vh)),
      interactive: true
    });
  }
  const rawBodyText = (document.body && (document.body.innerText || document.body.textContent)) || '';
  const pageText = rawBodyText.replace(/\\s+/g, ' ').trim().slice(0, 1200);
  return { url: location.href, title: document.title || '', pageText, nodes };
})()`;

export function formatPrunedDomSnapshot(raw: {
  url: string;
  title: string;
  pageText?: string;
  nodes: PrunedDomNode[];
}): PrunedDomSnapshot {
  const capped = raw.nodes.slice(0, 255);
  const lines = capped.map(
    (n) =>
      `[${n.id}] ${n.role} "${n.label}" sel=${n.selector} (${n.nx.toFixed(2)},${n.ny.toFixed(2)})`,
  );
  const textSection = raw.pageText?.trim()
    ? `\nPage Text Excerpt:\n${raw.pageText.trim().slice(0, 1200)}\n`
    : "\n";
  const body = `URL: ${raw.url}\nTitle: ${raw.title}${textSection}Interactive Elements (${capped.length}):\n${lines.join("\n")}`;
  const compactPromptText = wrapUntrustedData(`browser:${raw.url}`, body);
  return {
    url: raw.url,
    title: raw.title,
    nodes: capped,
    compactPromptText,
    estimatedTokens: Math.ceil(compactPromptText.length / 3.5),
    capturedAt: Date.now(),
  };
}

export class BrowserPipDriver {
  private proc: ChildProcess | null = null;
  private cdp = new CdpWebSocketClient();
  private state: PipControlState = "closed";
  private currentUrl = "about:blank";
  private currentTitle = "Mingor Virtual Browser";
  private viewportWidth = 1280;
  private viewportHeight = 800;
  private latestFrame: PipFrameEvent | null = null;
  private readonly subscribers = new Set<(evt: PipFrameEvent) => void>();

  getState(): PipControlState {
    return this.state;
  }

  getLatestFrame(): PipFrameEvent | null {
    return this.latestFrame;
  }

  subscribe(cb: (evt: PipFrameEvent) => void): () => void {
    this.subscribers.add(cb);
    if (this.latestFrame) cb(this.latestFrame);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private broadcast(evt: PipFrameEvent): void {
    this.latestFrame = evt;
    for (const cb of this.subscribers) {
      cb(evt);
    }
  }

  async attachToCdpUrl(wsUrl: string, initialUrl?: string): Promise<void> {
    await this.cdp.connect(wsUrl);
    await this.cdp.send("Page.enable");
    await this.cdp.send("Runtime.enable");

    this.cdp.onEvent("Page.screencastFrame", (params) => {
      const sessionId = params["sessionId"];
      const data = typeof params["data"] === "string" ? params["data"] : "";
      if (typeof sessionId === "number") {
        void this.cdp
          .send("Page.screencastFrameAck", { sessionId })
          .catch(() => {});
      }
      if (data) {
        this.broadcast({
          type: "frame",
          state: this.state,
          url: this.currentUrl,
          title: this.currentTitle,
          jpegBase64: data,
          viewportWidth: this.viewportWidth,
          viewportHeight: this.viewportHeight,
          timestamp: Date.now(),
        });
      }
    });

    this.state = "agent_running";
    await this.cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 65,
      maxWidth: 960,
      maxHeight: 600,
      everyNthFrame: 2,
    });

    if (initialUrl) {
      await this.navigate(initialUrl);
    } else {
      this.broadcast({
        type: "status",
        state: this.state,
        url: this.currentUrl,
        title: this.currentTitle,
        timestamp: Date.now(),
      });
    }
  }

  async start(options: { initialUrl?: string } = {}): Promise<void> {
    if (this.state !== "closed") {
      if (options.initialUrl) {
        await this.navigate(options.initialUrl);
      }
      return;
    }

    const exe = locateSystemBrowserExecutable();
    if (!exe) {
      throw new Error(
        "未检测到系统 Chrome 或 Edge 浏览器。请安装 Google Chrome / Microsoft Edge 或设置 MINGOR_BROWSER_EXECUTABLE。",
      );
    }

    const profileDir = getPersistentAgentProfileDir();
    const child = spawn(
      exe,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        "--remote-debugging-address=127.0.0.1",
        `--user-data-dir=${profileDir}`,
        `--window-size=${this.viewportWidth},${this.viewportHeight}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu-sandbox",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    this.proc = child;

    const debugPort = await new Promise<number>((resolve, reject) => {
      let stderrAcc = "";
      const timer = setTimeout(() => {
        reject(new Error("Timed out waiting for Chrome DevTools debugging port"));
      }, 12_000);

      child.stderr?.setEncoding("utf-8");
      child.stderr?.on("data", (chunk: string) => {
        stderrAcc += chunk;
        const match = stderrAcc.match(
          /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//,
        );
        if (match?.[1]) {
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });

      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited prematurely (code=${code})`));
      });
    });

    const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = (await listRes.json()) as Array<{
      type?: string;
      webSocketDebuggerUrl?: string;
    }>;
    const pageTarget =
      targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl) ??
      targets.find((t) => t.webSocketDebuggerUrl);

    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No debuggable page target returned by browser CDP");
    }

    await this.attachToCdpUrl(
      pageTarget.webSocketDebuggerUrl,
      options.initialUrl ?? "https://example.com",
    );
  }

  async navigate(url: string): Promise<void> {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const loadWait = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve();
      }, 4000);
      const off = this.cdp.onEvent("Page.loadEventFired", () => {
        clearTimeout(timer);
        off();
        resolve();
      });
    });

    await this.cdp.send("Page.navigate", { url: normalized });
    this.currentUrl = normalized;
    await loadWait;
    // Allow brief layout/paint settle before capturing initial preview frame
    await new Promise((r) => setTimeout(r, 180));

    let shotData = this.latestFrame?.jpegBase64;
    try {
      const shot = await this.cdp.send(
        "Page.captureScreenshot",
        { format: "jpeg", quality: 65 },
        5000,
      );
      if (typeof shot["data"] === "string" && shot["data"].length > 0) {
        shotData = shot["data"];
      }
    } catch {
      // Keep screencast fallback if direct screenshot is unsupported (e.g. mock CDP)
    }

    this.broadcast({
      type: shotData ? "frame" : "status",
      state: this.state,
      url: this.currentUrl,
      title: this.currentTitle,
      jpegBase64: shotData,
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
      timestamp: Date.now(),
    });
  }

  setTakeover(enabled: boolean): PipControlState {
    if (this.state === "closed") return "closed";
    this.state = enabled ? "user_takeover" : "agent_running";
    this.broadcast({
      type: "status",
      state: this.state,
      url: this.currentUrl,
      title: this.currentTitle,
      jpegBase64: this.latestFrame?.jpegBase64,
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
      timestamp: Date.now(),
    });
    return this.state;
  }

  async capturePrunedDomSnapshot(): Promise<PrunedDomSnapshot> {
    const evalRes = await this.cdp.send("Runtime.evaluate", {
      expression: DOM_PRUNE_SCRIPT,
      returnByValue: true,
    });
    const resultObj = evalRes["result"] as
      | {
          value?: {
            url?: string;
            title?: string;
            pageText?: string;
            nodes?: PrunedDomNode[];
          };
        }
      | undefined;
    const val = resultObj?.value ?? {};
    this.currentUrl = val.url ?? this.currentUrl;
    this.currentTitle = val.title ?? this.currentTitle;

    return formatPrunedDomSnapshot({
      url: this.currentUrl,
      title: this.currentTitle,
      pageText: val.pageText,
      nodes: Array.isArray(val.nodes) ? val.nodes : [],
    });
  }

  async clickSelector(selector: string): Promise<boolean> {
    const escaped = JSON.stringify(selector);
    const evalRes = await this.cdp.send("Runtime.evaluate", {
      expression: `(() => { const el = document.querySelector(${escaped}); if (!el) return false; el.click(); return true; })()`,
      returnByValue: true,
    });
    const res = evalRes["result"] as { value?: boolean } | undefined;
    return Boolean(res?.value);
  }

  async typeSelector(
    selector: string,
    text: string,
    pressEnter = false,
  ): Promise<boolean> {
    const escapedSel = JSON.stringify(selector);
    const escapedVal = JSON.stringify(text);
    const evalRes = await this.cdp.send("Runtime.evaluate", {
      expression: `(() => { const el = document.querySelector(${escapedSel}); if (!el) return false; el.focus(); el.value = ${escapedVal}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
      returnByValue: true,
    });
    const ok = Boolean((evalRes["result"] as { value?: boolean } | undefined)?.value);
    if (ok && pressEnter) {
      await this.dispatchUserInput({ kind: "key", key: "Enter", code: "Enter" });
    }
    return ok;
  }

  async scrollPage(deltaY: number, deltaX = 0): Promise<void> {
    await this.dispatchUserInput({
      kind: "wheel",
      nx: 0.5,
      ny: 0.5,
      deltaX,
      deltaY,
    });
  }

  async pressKey(key: string): Promise<void> {
    await this.dispatchUserInput({
      kind: "key",
      key,
      code: key,
    });
  }

  async dispatchUserInput(input: PipUserInput): Promise<void> {
    if (input.kind === "click") {
      const x = Math.round(input.nx * this.viewportWidth);
      const y = Math.round(input.ny * this.viewportHeight);
      await this.cdp.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x,
        y,
      });
      await this.cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: input.button,
        clickCount: input.clickCount,
      });
      await this.cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button: input.button,
        clickCount: input.clickCount,
      });
      return;
    }

    if (input.kind === "wheel") {
      const x = Math.round(input.nx * this.viewportWidth);
      const y = Math.round(input.ny * this.viewportHeight);
      await this.cdp.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: input.deltaX,
        deltaY: input.deltaY,
      });
      return;
    }

    if (input.kind === "type_text") {
      await this.cdp.send("Input.insertText", { text: input.text });
      return;
    }

    if (input.kind === "key") {
      await this.cdp.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: input.key,
        code: input.code ?? input.key,
      });
      await this.cdp.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: input.key,
        code: input.code ?? input.key,
      });
    }
  }

  async stop(): Promise<void> {
    if (this.state !== "closed") {
      await this.cdp.send("Page.stopScreencast").catch(() => {});
    }
    this.cdp.close();
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
    this.state = "closed";
    this.broadcast({
      type: "status",
      state: "closed",
      url: "about:blank",
      title: "Mingor Virtual Browser",
      timestamp: Date.now(),
    });
  }
}
