import type { IncomingMessage, ServerResponse } from "node:http";
import {
  CodexAppServerClient,
  type CodexAppServerEvent,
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

function waitForTurn(
  client: CodexAppServerClient,
  threadId: string,
  expectedTurnId?: string,
): Promise<{ answer: string; turnId?: string }> {
  return new Promise((resolve) => {
    let answer = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = client.onEvent((event) => {
      if (eventThreadId(event) !== threadId) return;
      const turnId = eventTurnId(event);
      if (expectedTurnId && turnId && turnId !== expectedTurnId) return;
      if (event.method === "item/agentMessage/delta")
        answer += text(object(event.params).delta);
      if (event.method === "turn/completed" || event.method === "turn/failed")
        finish(turnId);
    });
    const finish = (turnId?: string) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearTimeout(timer);
      resolve({ answer, turnId: turnId || expectedTurnId });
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
  return (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (!url.pathname.startsWith("/api/codex/")) return next();
    if (req.headers["x-mycelium"] !== "1")
      return respond(res, 403, { error: "需要 Mycelium 请求头" });
    void (async () => {
      try {
        if (req.method === "GET" && url.pathname === "/api/codex/status")
          return respond(res, 200, {
            connected: client.isRunning(),
            transport: "codex-app-server",
          });
        const body = await readBody(req);
        if (req.method === "POST" && url.pathname === "/api/codex/start") {
          await client.start();
          const result = await client.startThread({
            cwd: text(body.cwd) || process.cwd(),
          });
          activeThreadId =
            text(object(object(result).thread).id) || text(object(result).id);
          return respond(res, 200, {
            thread: result,
            threadId: activeThreadId,
          });
        }
        if (req.method === "POST" && url.pathname === "/api/codex/turn") {
          if (!client.isRunning()) await client.start();
          const requestedThreadId = text(body.threadId);
          if (
            !activeThreadId ||
            (requestedThreadId && requestedThreadId !== activeThreadId)
          ) {
            const result =
              requestedThreadId && !requestedThreadId.startsWith("thread-")
                ? await client.resumeThread(requestedThreadId)
                : await client.startThread({
                    cwd: text(body.cwd) || process.cwd(),
                  });
            activeThreadId =
              text(object(object(result).thread).id) ||
              text(object(result).id) ||
              requestedThreadId;
          }
          if (!activeThreadId)
            return respond(res, 500, { error: "Codex 没有返回 threadId" });
          const pending = waitForTurn(client, activeThreadId);
          await client.startTurn(activeThreadId, [
            { type: "text", text: text(body.prompt) },
          ]);
          const result = await pending;
          return respond(res, 200, {
            answer: result.answer,
            threadId: activeThreadId,
            turnId: result.turnId,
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
