import type { IncomingMessage, ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import {
  CodexAppServerClient,
  type CodexAppServerEvent,
  type CodexAppServerRequest,
  type JsonValue,
} from "./codex-app-server";

type JsonObject = Record<string, unknown>;
type Next = () => void;

function respond(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<JsonObject> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as JsonObject)
            : {},
        );
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function object(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}
function turnIdFrom(value: unknown): string | undefined {
  const record = object(value);
  return (
    text(record.turnId) ||
    text(object(record.turn).id) ||
    text(record.id) ||
    undefined
  );
}
function eventThreadId(event: CodexAppServerEvent): string {
  return text(object(event.params).threadId);
}
function eventTurnId(event: CodexAppServerEvent): string {
  const params = object(event.params);
  return (
    text(params.turnId) ||
    text(object(params.turn).id) ||
    text(object(params.item).turnId)
  );
}

type CodexEvidence = { kind: "command" | "file"; title: string; body: string };
type PendingApproval = { requestId: string | number; method: string; params: JsonObject };

function isActiveWriterError(error: unknown): boolean {
  return (error instanceof Error ? error.message : String(error))
    .toLowerCase()
    .includes("already has an active writer");
}

function evidenceFromItem(value: unknown): CodexEvidence | null {
  const item = object(value);
  const type = text(item.type);
  if (type === "commandExecution" || type === "CommandExecution") {
    const command = text(item.command) || "Codex command";
    const output = text(item.aggregatedOutput);
    const exitCode = typeof item.exitCode === "number" ? ` · exit ${item.exitCode}` : "";
    return { kind: "command", title: command.slice(0, 120), body: `${output.slice(0, 400)}${exitCode}` };
  }
  if (type === "fileChange" || type === "FileChange") {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    const paths = changes.map((change) => text(object(change).path)).filter(Boolean).slice(0, 8);
    return { kind: "file", title: paths.length ? paths.join(", ") : "文件变更", body: `Codex ${text(item.status) || "更新"} 了 ${paths.length || "若干"} 个文件` };
  }
  return null;
}

function pickWindowsFolder(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") return reject(new Error("当前系统没有可用的原生目录选择器"));
    const script = "Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = '选择 Mycelium 工作目录'; $dialog.ShowNewFolderButton = $false; if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) }";
    const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let error = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { error += chunk.toString("utf8"); });
    const timer = setTimeout(() => { child.kill(); reject(new Error("目录选择超时")); }, 120_000);
    child.on("error", (reason) => { clearTimeout(timer); reject(reason); });
    child.on("exit", (code) => { clearTimeout(timer); if (code !== 0 && !output.trim()) reject(new Error(error.trim() || "目录选择失败")); else resolve(output.trim()); });
  });
}

function waitForTurn(
  client: CodexAppServerClient,
  threadId: string,
  expectedTurnId?: string,
): Promise<{ answer: string; turnId?: string; evidence: CodexEvidence[] }> {
  return new Promise((resolve) => {
    let answer = "";
    const evidence: CodexEvidence[] = [];
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = client.onEvent((event) => {
      if (eventThreadId(event) !== threadId) return;
      const turnId = eventTurnId(event);
      if (expectedTurnId && turnId && turnId !== expectedTurnId) return;
      if (event.method === "item/agentMessage/delta")
        answer += text(object(event.params).delta);
      if (event.method === "item/completed") {
        const itemEvidence = evidenceFromItem(object(event.params).item);
        if (itemEvidence && !evidence.some((item) => item.title === itemEvidence.title && item.kind === itemEvidence.kind)) evidence.push(itemEvidence);
      }
      if (event.method === "turn/completed" || event.method === "turn/failed")
        finish(turnId);
    });
    const finish = (turnId?: string) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearTimeout(timer);
      resolve({ answer, turnId: turnId || expectedTurnId, evidence });
    };
    timer = setTimeout(() => finish(), 120_000);
  });
}

export function codexApiMiddleware(): (
  req: IncomingMessage,
  res: ServerResponse,
  next: Next,
) => void {
  const client = new CodexAppServerClient();
  let activeThreadId: string | undefined;
  let pendingApproval: PendingApproval | null = null;
  client.onRequest((request: CodexAppServerRequest) => {
    if (
      request.method === "item/commandExecution/requestApproval" ||
      request.method === "item/fileChange/requestApproval" ||
      request.method === "item/tool/requestUserInput"
    ) {
      pendingApproval = { requestId: request.id, method: request.method, params: object(request.params) };
    }
  });
  return (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (!url.pathname.startsWith("/api/")) return next();
    if (req.headers["x-mycelium"] !== "1")
      return respond(res, 403, { error: "需要 Mycelium 请求头" });
    void (async () => {
      try {
        if (req.method === "GET" && url.pathname === "/api/codex/status")
          return respond(res, 200, {
            connected: client.isRunning(),
            transport: "codex-app-server",
            threadId: activeThreadId,
          });
        if (req.method === "GET" && url.pathname === "/api/codex/approval") {
          if (!pendingApproval) return respond(res, 200, null);
          return respond(res, 200, {
            requestId: pendingApproval.requestId,
            kind: pendingApproval.method.includes("fileChange") ? "fileChange" : pendingApproval.method.includes("tool/") ? "userInput" : "command",
            ...pendingApproval.params,
          });
        }
        if (req.method === "POST" && url.pathname === "/api/codex/approval") {
          const body = await readBody(req);
          const decision = text(body.decision);
          if (!pendingApproval) return respond(res, 409, { error: "当前没有待处理的 approval" });
          if (!["accept", "acceptForSession", "decline", "cancel"].includes(decision)) return respond(res, 400, { error: "未知的 approval decision" });
          const request = pendingApproval;
          pendingApproval = null;
          client.respond(request.requestId, { decision });
          return respond(res, 200, { accepted: true });
        }
        if (req.method === "POST" && url.pathname === "/api/workspaces/pick") {
          const cwd = await pickWindowsFolder();
          return respond(res, 200, cwd ? { cwd, title: cwd.split(/[\\/]/).filter(Boolean).pop() || cwd } : { cancelled: true });
        }
        const body = await readBody(req);
        if (req.method === "POST" && url.pathname === "/api/codex/start") {
          await client.start();
          const requestedThreadId = text(body.threadId);
          let recovered = false;
          let result;
          try {
            result = requestedThreadId
              ? await client.resumeThread(requestedThreadId)
              : await client.startThread({
                  cwd: text(body.cwd) || process.cwd(),
                  ...(text(body.model) ? { model: text(body.model) } : {}),
                });
          } catch (error) {
            if (!requestedThreadId || !isActiveWriterError(error)) throw error;
            recovered = true;
            result = await client.startThread({
              cwd: text(body.cwd) || process.cwd(),
              ...(text(body.model) ? { model: text(body.model) } : {}),
            });
          }
          activeThreadId =
            text(object(object(result).thread).id) || text(object(result).id);
          return respond(res, 200, {
            thread: result,
            threadId: activeThreadId,
            recovered,
          });
        }
        if (req.method === "POST" && url.pathname === "/api/codex/turn") {
          if (!client.isRunning()) await client.start();
          const requestedThreadId = text(body.threadId);
          if (
            !activeThreadId ||
            (requestedThreadId && requestedThreadId !== activeThreadId)
          ) {
            let result;
            try {
              result =
                requestedThreadId && !requestedThreadId.startsWith("thread-")
                  ? await client.resumeThread(requestedThreadId)
                  : await client.startThread({
                      cwd: text(body.cwd) || process.cwd(),
                      ...(text(body.model) ? { model: text(body.model) } : {}),
                    });
            } catch (error) {
              if (!requestedThreadId || !isActiveWriterError(error)) throw error;
              result = await client.startThread({
                cwd: text(body.cwd) || process.cwd(),
                ...(text(body.model) ? { model: text(body.model) } : {}),
              });
            }
            activeThreadId =
              text(object(object(result).thread).id) ||
              text(object(result).id) ||
              requestedThreadId;
          }
          if (!activeThreadId)
            return respond(res, 500, { error: "Codex 没有返回 threadId" });
          const runTurn = async (threadId: string) => {
            const pending = waitForTurn(client, threadId);
            await client.startTurn(threadId, [
              { type: "text", text: text(body.prompt) },
            ]);
            return pending;
          };
          let recovered = false;
          let result;
          try {
            result = await runTurn(activeThreadId);
          } catch (error) {
            if (!isActiveWriterError(error)) throw error;
            recovered = true;
            const fresh = await client.startThread({
              cwd: text(body.cwd) || process.cwd(),
              ...(text(body.model) ? { model: text(body.model) } : {}),
            });
            activeThreadId =
              text(object(object(fresh).thread).id) ||
              text(object(fresh).id);
            if (!activeThreadId) throw new Error("Codex 没有返回新的 threadId");
            result = await runTurn(activeThreadId);
          }
          return respond(res, 200, {
            answer: result.answer,
            threadId: activeThreadId,
            turnId: result.turnId,
            evidence: result.evidence,
            recovered,
          });
        }
        if (req.method === "POST" && url.pathname === "/api/codex/fork") {
          if (!client.isRunning()) await client.start();
          return respond(res, 200, {
            thread: await client.forkThread(
              text(body.threadId),
              text(body.lastTurnId) || undefined,
            ),
          });
        }
        if (req.method === "POST" && url.pathname === "/api/codex/threads") {
          if (!client.isRunning()) await client.start();
          return respond(
            res,
            200,
            await client.listThreads(body as Record<string, JsonValue>),
          );
        }
        return respond(res, 404, { error: "Codex API 路径不存在" });
      } catch (error) {
        return respond(res, 502, {
          error: error instanceof Error ? error.message : "Codex bridge 失败",
        });
      }
    })();
  };
}
