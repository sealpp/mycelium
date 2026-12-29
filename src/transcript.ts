export type ImportedTurn = {
  id: string;
  parentId: string | null;
  question: string;
  answer: string;
};

export type ImportedConversation = {
  title: string;
  turns: ImportedTurn[];
  activeId: string;
};

type AnyRecord = Record<string, unknown>;
type ParsedMessage = { role: "user" | "assistant"; text: string; id: string };
type MappingNode = { id: string; parent: string | null; children: string[]; message: AnyRecord | null };

const USER_ROLE_NAMES = new Set(["user", "human", "you", "用户", "我"]);
const ASSISTANT_ROLE_NAMES = new Set(["assistant", "ai", "chatgpt", "chatgpt assistant", "助手", "机器人"]);
const IGNORED_ROLE_NAMES = new Set(["system", "developer", "tool", "function", "computer", "moderator"]);

function asRecord(value: unknown): AnyRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as AnyRecord : null;
}

function asString(value: unknown): string { return typeof value === "string" ? value : ""; }
function normalizeText(value: string): string { return value.replace(/\r\n?/g, "\n").trim(); }

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function stableTurnId(sourceId: string | undefined, question: string, answer: string, index: number): string {
  const source = sourceId ? sourceId.replace(/[^a-zA-Z0-9_.:-]/g, "_") : "generated";
  const fingerprint = question + "\u0000" + answer + "\u0000" + String(index);
  return "turn-" + source + "-" + stableHash(fingerprint);
}

function roleName(value: unknown): "user" | "assistant" | "ignored" | null {
  const normalized = asString(value).trim().toLowerCase().replace(/\s+/g, " ");
  if (USER_ROLE_NAMES.has(normalized)) return "user";
  if (ASSISTANT_ROLE_NAMES.has(normalized)) return "assistant";
  if (IGNORED_ROLE_NAMES.has(normalized)) return "ignored";
  return null;
}

function isHiddenMessage(message: AnyRecord): boolean {
  const metadata = asRecord(message.metadata);
  return metadata?.is_visually_hidden_from_conversation === true || metadata?.is_hidden === true || message.is_visually_hidden_from_conversation === true;
}

function contentType(message: AnyRecord): string { return asString(asRecord(message.content)?.content_type).toLowerCase(); }

function appendStringPart(parts: unknown[], output: string[]): void {
  for (const part of parts) {
    if (typeof part === "string") { output.push(part); continue; }
    const record = asRecord(part);
    if (!record) continue;
    const text = asString(record.text) || asString(record.value);
    if (text) output.push(text);
  }
}

function extractMessageText(message: AnyRecord): string {
  const content = message.content;
  if (typeof content === "string") return normalizeText(content);
  const contentRecord = asRecord(content);
  if (contentRecord) {
    const parts = contentRecord.parts;
    if (Array.isArray(parts)) {
      const output: string[] = [];
      appendStringPart(parts, output);
      return normalizeText(output.join("\n"));
    }
    const directText = asString(contentRecord.text) || asString(contentRecord.value);
    if (directText) return normalizeText(directText);
    if (contentRecord.content && contentRecord.content !== content) return extractMessageText({ content: contentRecord.content });
  }
  if (Array.isArray(content)) {
    const output: string[] = [];
    appendStringPart(content, output);
    return normalizeText(output.join("\n"));
  }
  return "";
}

function visibleMessage(message: AnyRecord | null, fallbackId: string): ParsedMessage | null {
  if (!message || isHiddenMessage(message)) return null;
  const author = asRecord(message.author);
  const role = roleName(author?.role ?? message.role);
  if (role !== "user" && role !== "assistant") return null;
  const type = contentType(message);
  if (type === "execution_output" || type === "system_error" || type === "thought") return null;
  const text = extractMessageText(message);
  if (!text) return null;
  return { role, text, id: asString(message.id) || fallbackId };
}

function conversationTitle(record: AnyRecord, fallback: string): string {
  return normalizeText(asString(record.title) || asString(record.name)) || fallback || "Imported conversation";
}

function parseMappingConversation(record: AnyRecord, index: number): ImportedConversation | null {
  const rawMapping = asRecord(record.mapping);
  if (!rawMapping) return null;
  const mapping = new Map<string, MappingNode>();
  for (const [key, value] of Object.entries(rawMapping)) {
    const node = asRecord(value);
    if (!node) continue;
    const id = asString(node.id) || key;
    const children = Array.isArray(node.children) ? node.children.filter((child): child is string => typeof child === "string") : [];
    mapping.set(key, { id, parent: typeof node.parent === "string" ? node.parent : null, children, message: asRecord(node.message) });
  }
  if (!mapping.size) return null;

  const childIds = new Set<string>();
  for (const node of mapping.values()) for (const child of node.children) childIds.add(child);
  const roots = [...mapping.keys()].filter((key) => {
    const parent = mapping.get(key)?.parent;
    return !parent || !mapping.has(parent) || !childIds.has(key);
  });
  if (!roots.length) roots.push(mapping.keys().next().value as string);

  const turns: ImportedTurn[] = [];
  const turnIdByNode = new Map<string, string>();
  const visited = new Set<string>();
  let turnIndex = 0;

  const visit = (key: string, question: string, parentTurnId: string | null, path: Set<string>): void => {
    if (visited.has(key) || path.has(key)) return;
    const node = mapping.get(key);
    if (!node) return;
    visited.add(key);
    const nextPath = new Set(path);
    nextPath.add(key);
    const parsed = visibleMessage(node.message, node.id || key);
    let nextQuestion = question;
    let nextParentTurnId = parentTurnId;
    if (parsed?.role === "user") {
      nextQuestion = parsed.text;
    } else if (parsed?.role === "assistant" && nextQuestion) {
      const id = stableTurnId(node.id || key, nextQuestion, parsed.text, turnIndex);
      turnIndex += 1;
      turns.push({ id, parentId: nextParentTurnId, question: nextQuestion, answer: parsed.text });
      turnIdByNode.set(key, id);
      nextParentTurnId = id;
    }
    for (const child of node.children) visit(child, nextQuestion, nextParentTurnId, nextPath);
  };

  for (const root of roots) visit(root, "", null, new Set());
  for (const key of mapping.keys()) if (!visited.has(key)) visit(key, "", null, new Set());
  if (!turns.length) return null;

  const currentNode = asString(record.current_node) || asString(record.currentNode);
  let activeId = "";
  if (currentNode && mapping.has(currentNode)) {
    const seen = new Set<string>();
    let cursor: string | null = currentNode;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const turnId = turnIdByNode.get(cursor);
      if (turnId) { activeId = turnId; break; }
      cursor = mapping.get(cursor)?.parent ?? null;
    }
  }
  if (!activeId) activeId = turns[turns.length - 1].id;
  const fallback = turns[0]?.question || "Conversation " + String(index + 1);
  return { title: conversationTitle(record, fallback), turns, activeId };
}

function parseMessageList(record: AnyRecord, index: number): ImportedConversation | null {
  const rawMessages = Array.isArray(record.messages) ? record.messages : Array.isArray(record.turns) ? record.turns : null;
  if (!rawMessages) return null;
  const turns: ImportedTurn[] = [];
  let question = "";
  let parentId: string | null = null;
  let turnIndex = 0;
  for (const [messageIndex, value] of rawMessages.entries()) {
    const message = asRecord(value);
    if (!message || isHiddenMessage(message)) continue;
    const parsed = visibleMessage(message, "message-" + String(messageIndex));
    if (!parsed) continue;
    if (parsed.role === "user") { question = parsed.text; continue; }
    if (!question) continue;
    const id = stableTurnId(parsed.id, question, parsed.text, turnIndex);
    turnIndex += 1;
    turns.push({ id, parentId, question, answer: parsed.text });
    parentId = id;
  }
  if (!turns.length) return null;
  return { title: conversationTitle(record, turns[0].question || "Conversation " + String(index + 1)), turns, activeId: turns[turns.length - 1].id };
}

function plainRole(value: string): "user" | "assistant" | "ignored" | null {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (normalized === "you said") return "user";
  if (normalized === "chatgpt said") return "assistant";
  return roleName(normalized);
}

function parseRoleMarker(line: string): { role: "user" | "assistant" | "ignored"; rest: string } | null {
  const match = line.match(/^\s*(?:#{1,6}\s*)?(?:\*\*|__)?\s*(user|assistant|human|you|you said|chatgpt|chatgpt said|ai|system|developer|tool|function|用户|我|助手|机器人)\s*(?:\*\*|__)?\s*(?::|：)?\s*(.*)$/i);
  if (!match) return null;
  const role = plainRole(match[1]);
  return role ? { role, rest: match[2] } : null;
}

function parsePlainConversation(text: string): ImportedConversation {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let title = "";
  let role: "user" | "assistant" | "ignored" | null = null;
  let buffer: string[] = [];
  let inFence = false;
  const segments: Array<{ role: "user" | "assistant"; text: string }> = [];
  const flush = (): void => {
    const value = normalizeText(buffer.join("\n"));
    if (value && (role === "user" || role === "assistant")) segments.push({ role, text: value });
    buffer = [];
  };
  for (const line of lines) {
    if (/^\s*\x60{3}/.test(line)) { inFence = !inFence; if (role) buffer.push(line); continue; }
    if (!inFence) {
      const heading = line.match(/^\s*#\s+(.+?)\s*$/);
      if (heading && !title && !role) { title = normalizeText(heading[1]); continue; }
      const marker = parseRoleMarker(line);
      if (marker) { flush(); role = marker.role; if (marker.rest) buffer.push(marker.rest); continue; }
    }
    if (role) buffer.push(line);
  }
  flush();

  const turns: ImportedTurn[] = [];
  let question = "";
  let parentId: string | null = null;
  let index = 0;
  for (const segment of segments) {
    if (segment.role === "user") { question = segment.text; continue; }
    if (!question) continue;
    const id = stableTurnId(undefined, question, segment.text, index);
    index += 1;
    turns.push({ id, parentId, question, answer: segment.text });
    parentId = id;
  }
  if (!turns.length) throw new Error("无法识别对话格式，请导入 ChatGPT conversations.json 或带 User/Assistant 标签的文本。");
  return { title: title || turns[0].question || "Imported conversation", turns, activeId: turns[turns.length - 1].id };
}

function parseJsonPayload(value: unknown): ImportedConversation[] {
  if (Array.isArray(value)) {
    const conversations = value.map((entry, index) => {
      const record = asRecord(entry);
      if (!record) return null;
      return parseMappingConversation(record, index) ?? parseMessageList(record, index);
    }).filter((conversation): conversation is ImportedConversation => conversation !== null);
    if (conversations.length) return conversations;
    throw new Error("没有找到可见的用户和助手对话。");
  }
  const record = asRecord(value);
  if (!record) throw new Error("导入内容不是有效的 JSON 对象。");
  if (Array.isArray(record.conversations)) return parseJsonPayload(record.conversations);
  const conversation = parseMappingConversation(record, 0) ?? parseMessageList(record, 0);
  if (!conversation) throw new Error("没有找到可见的用户和助手对话。");
  return [conversation];
}

export function parseTranscript(text: string): ImportedConversation[] {
  if (typeof text !== "string" || !text.trim()) throw new Error("导入内容为空，请选择 ChatGPT conversations.json 或粘贴对话文本。");
  try { return parseJsonPayload(JSON.parse(text)); }
  catch (error) { if (error instanceof SyntaxError) return [parsePlainConversation(text)]; throw error; }
}
