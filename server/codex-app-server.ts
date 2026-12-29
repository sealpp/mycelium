import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type CodexThread = {
  id: string;
  sessionId?: string;
  forkedFromId?: string | null;
  preview?: string;
  name?: string | null;
  cwd?: string;
  model?: string | null;
  modelProvider?: string;
  createdAt?: number;
  updatedAt?: number;
  source?: string;
  status?: string | Record<string, JsonValue>;
  turns?: JsonValue[];
};

export type CodexAppServerEvent = {
  method: string;
  params?: JsonValue;
};

export type CodexAppServerRequest = {
  id: string | number;
  method: string;
  params?: JsonValue;
};

export type CodexUserInput = {
  type: "text" | "image" | "localImage" | "audio" | "localAudio";
  text?: string;
  url?: string;
  path?: string;
  detail?: "low" | "high" | null;
};

export type CodexClientOptions = {
  codexBinary?: string;
  cwd?: string;
  timeoutMs?: number;
};

type JsonRpcResponse = {
  id?: string | number;
  result?: JsonValue;
  error?: { code?: number; message?: string; data?: JsonValue };
};

type PendingRequest = {
  resolve: (value: JsonValue) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * Small, dependency-free JSON-RPC client for Codex app-server.
 *
 * The bridge deliberately exposes a narrow set of operations. It does not
 * inspect rollout files or create its own model calls. Codex remains the
 * owner of threads, tools, workspace mutations and approvals.
 */
export class CodexAppServerClient {
  private readonly options: Required<CodexClientOptions>;
  private process: ChildProcessWithoutNullStreams | null = null;
  private requestId = 0;
  private readonly pending = new Map<string | number, PendingRequest>();
  private readonly listeners = new Set<(event: CodexAppServerEvent) => void>();
  private readonly requestListeners = new Set<(request: CodexAppServerRequest) => void>();
  private started = false;

  constructor(options: CodexClientOptions = {}) {
    this.options = {
      codexBinary:
        options.codexBinary ??
        (process.platform === "win32" ? "codex.exe" : "codex"),
      cwd: options.cwd ?? process.cwd(),
      timeoutMs: options.timeoutMs ?? 30_000,
    };
  }

  async start(): Promise<void> {
    if (this.process) return;

    this.process = spawn(this.options.codexBinary, ["app-server", "--stdio"], {
      cwd: this.options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    const process = this.process;
    const lines = createInterface({ input: process.stdout });
    lines.on("line", (line) => this.handleLine(line));
    process.on("error", (error) => this.failPending(error));
    process.on("exit", (code, signal) => {
      const reason = new Error(
        "Codex app-server exited" +
          (code === null ? "" : " with code " + code) +
          (signal ? " (" + signal + ")" : ""),
      );
      this.failPending(reason);
      this.process = null;
      this.started = false;
    });

    // Keep stderr available for diagnostics, but never forward it to the UI or
    // include it in graph data. Callers can attach their own process-level log.
    process.stderr.resume();

    await this.request("initialize", {
      clientInfo: { name: "mycelium", title: "Mycelium", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    });
    this.notify("initialized", {});
    this.started = true;
  }

  async stop(): Promise<void> {
    const process = this.process;
    this.process = null;
    this.started = false;
    if (!process) return;
    process.kill();
    this.failPending(new Error("Codex app-server stopped"));
  }

  onEvent(listener: (event: CodexAppServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onRequest(listener: (request: CodexAppServerRequest) => void): () => void {
    this.requestListeners.add(listener);
    return () => this.requestListeners.delete(listener);
  }

  respond(id: string | number, result: JsonValue): void {
    if (!this.process) throw new Error("Codex app-server is not running");
    this.process.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
  }

  isRunning(): boolean {
    return Boolean(this.process && this.started);
  }

  async startThread(
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/start", params);
  }

  async resumeThread(
    threadId: string,
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/resume", {
      threadId,
      excludeTurns: true,
      ...params,
    });
  }

  async forkThread(
    threadId: string,
    lastTurnId?: string,
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/fork", {
      threadId,
      excludeTurns: true,
      ...(lastTurnId ? { lastTurnId } : {}),
      ...params,
    });
  }

  async listThreads(
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/list", params);
  }

  async listTurns(
    threadId: string,
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/turns/list", { threadId, ...params });
  }

  async listItems(
    threadId: string,
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("thread/items/list", { threadId, ...params });
  }

  async startTurn(
    threadId: string,
    input: CodexUserInput[],
    params: Record<string, JsonValue> = {},
  ): Promise<JsonValue> {
    return this.request("turn/start", { threadId, input, ...params });
  }

  async interruptTurn(threadId: string, turnId?: string): Promise<JsonValue> {
    return this.request("turn/interrupt", {
      threadId,
      ...(turnId ? { turnId } : {}),
    });
  }

  async request(method: string, params: JsonValue = {}): Promise<JsonValue> {
    if (!this.process) throw new Error("Codex app-server is not running");
    const id = ++this.requestId;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return new Promise<JsonValue>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Codex app-server request timed out: " + method));
      }, this.options.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.process?.stdin.write(payload + "\n");
    });
  }

  notify(method: string, params: JsonValue = {}): void {
    if (!this.process) throw new Error("Codex app-server is not running");
    this.process.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n",
    );
  }

  private handleLine(line: string): void {
    if (!line.trim()) return;
    let message: JsonRpcResponse & { method?: string; params?: JsonValue };
    try {
      message = JSON.parse(line) as JsonRpcResponse & {
        method?: string;
        params?: JsonValue;
      };
    } catch {
      return;
    }
    if (message.id !== undefined && message.method) {
      const request: CodexAppServerRequest = {
        id: message.id,
        method: message.method,
        params: message.params,
      };
      for (const listener of this.requestListeners) listener(request);
      return;
    }
    if (message.id !== undefined) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error)
        pending.reject(
          new Error(message.error.message ?? "Codex app-server request failed"),
        );
      else pending.resolve(message.result ?? null);
      return;
    }
    if (message.method) {
      const event: CodexAppServerEvent = {
        method: message.method,
        params: message.params,
      };
      for (const listener of this.listeners) listener(event);
    }
  }

  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
