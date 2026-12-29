export type NodeKind = "root" | "question" | "answer" | "concept" | "evidence";
export type NodeStatus = "open" | "working" | "answered" | "mastered";

export type ConversationNode = {
  id: string;
  parentId: string | null;
  kind: NodeKind;
  title: string;
  body: string;
  excerpt: string;
  status: NodeStatus;
  source: "codex" | "chatgpt" | "user" | "imported";
  threadId?: string;
  turnId?: string;
  depth: number;
  selectedPassage?: string;
  createdAt: number;
  childrenCount: number;
  mainline?: boolean;
};

export type ConversationEdge = {
  id: string;
  source: string;
  target: string;
  label: string;
};

export type WorkspaceState = {
  id: string;
  title: string;
  cwd: string;
  runtime: "codex" | "offline";
  activeThreadId: string;
  nodes: ConversationNode[];
  edges: ConversationEdge[];
  activeNodeId: string;
};

export const fixtureWorkspace: WorkspaceState = {
  id: "backdesk-runtime",
  title: "BackDesk Runtime",
  cwd: "C:/mine/codes/BackDesk",
  runtime: "offline",
  activeThreadId: "thread-backdesk-main",
  activeNodeId: "answer-core-agent",
  nodes: [
    {
      id: "root",
      parentId: null,
      kind: "root",
      title: "CoreAgentClient 是做什么的？",
      body: "我想从这个类开始理解 BackDesk 的运行时结构。它和桌面会话、状态读取以及重连之间是什么关系？",
      excerpt: "从一个代码对象开始理解 BackDesk",
      status: "answered",
      source: "user",
      threadId: "thread-backdesk-main",
      turnId: "turn-root",
      depth: 0,
      createdAt: 1710000000000,
      childrenCount: 3,
      mainline: true,
    },
    {
      id: "answer-core-agent",
      parentId: "root",
      kind: "answer",
      title: "它负责连接、状态和重连",
      body: "CoreAgentClient 位于桌面会话和 UI 之间的边界。它通过 HTTP client 读取宿主状态，并把 EnsureReadyAsync 复用到重连路径。当前回答说明了职责，但还没有解释生命周期和并发边界。",
      excerpt: "连接宿主、读取状态、复用重连入口",
      status: "answered",
      source: "codex",
      threadId: "thread-backdesk-main",
      turnId: "turn-core-agent",
      depth: 1,
      createdAt: 1710000060000,
      childrenCount: 3,
      mainline: true,
    },
    {
      id: "question-lifecycle",
      parentId: "answer-core-agent",
      kind: "question",
      title: "它的生命周期怎么走？",
      body: "从创建、就绪、复用到失效和回收，这个对象和 SessionCoreAgentManager 分别负责什么？",
      excerpt: "创建、就绪、复用、失效和回收",
      status: "working",
      source: "user",
      threadId: "thread-backdesk-lifecycle",
      turnId: "turn-lifecycle-question",
      depth: 2,
      createdAt: 1710000120000,
      childrenCount: 2,
    },
    {
      id: "answer-lifecycle",
      parentId: "question-lifecycle",
      kind: "answer",
      title: "生命周期由 Manager 协调",
      body: "当前证据显示 Manager 负责启动、索引和停止会话，CoreAgentClient 负责状态探针和就绪检查。这个回答形成了一个连接状态机的候选解释，但断线后是否恢复全部绑定仍需要测试。",
      excerpt: "Start → Ready → Reconnect → Stop",
      status: "answered",
      source: "codex",
      threadId: "thread-backdesk-lifecycle",
      turnId: "turn-lifecycle-answer",
      depth: 3,
      createdAt: 1710000180000,
      childrenCount: 2,
    },
    {
      id: "concept-state-machine",
      parentId: "answer-lifecycle",
      kind: "concept",
      title: "连接状态机",
      body: "connecting → ready → stale → reconnect。这个概念可以连接到其他项目里的 session、executor 或 worker 状态。",
      excerpt: "connecting → ready → stale → reconnect",
      status: "mastered",
      source: "user",
      depth: 4,
      createdAt: 1710000240000,
      childrenCount: 0,
    },
    {
      id: "question-reconnect",
      parentId: "answer-lifecycle",
      kind: "question",
      title: "断线后谁恢复状态？",
      body: "这个结论还缺少测试证据。需要确认 ReconnectAsync 是否恢复所有桌面绑定，以及异常路径是否保留旧状态。",
      excerpt: "开放问题 · 还缺少测试证据",
      status: "open",
      source: "user",
      depth: 4,
      createdAt: 1710000300000,
      childrenCount: 1,
    },
    {
      id: "evidence-reconnect",
      parentId: "question-reconnect",
      kind: "evidence",
      title: "CoreClientChecks.cs",
      body: "建议添加断线、503、超时和重连后的 DesktopId 断言。",
      excerpt: "验证 ReconnectAsync 的恢复路径",
      status: "open",
      source: "user",
      depth: 5,
      createdAt: 1710000360000,
      childrenCount: 0,
    },
    {
      id: "question-concurrency",
      parentId: "answer-core-agent",
      kind: "question",
      title: "它和哪些线程交互？",
      body: "这是从主回答直接分出的并发方向。它与生命周期分支平行存在，暂时不改变主线。",
      excerpt: "线程、锁、消息和调度边界",
      status: "open",
      source: "user",
      threadId: "thread-backdesk-concurrency",
      depth: 2,
      createdAt: 1710000420000,
      childrenCount: 0,
    },
    {
      id: "question-prereq",
      parentId: "answer-core-agent",
      kind: "question",
      title: "先补哪些前置知识？",
      body: "从 HTTP client、状态机和桌面会话边界开始建立最小理解路径。",
      excerpt: "前置概念 · 状态机 · 会话边界",
      status: "open",
      source: "user",
      depth: 2,
      createdAt: 1710000480000,
      childrenCount: 0,
    },
  ],
  edges: [
    {
      id: "edge-root-answer",
      source: "root",
      target: "answer-core-agent",
      label: "main line",
    },
    {
      id: "edge-answer-life",
      source: "answer-core-agent",
      target: "question-lifecycle",
      label: "branch",
    },
    {
      id: "edge-answer-concurrency",
      source: "answer-core-agent",
      target: "question-concurrency",
      label: "branch",
    },
    {
      id: "edge-answer-prereq",
      source: "answer-core-agent",
      target: "question-prereq",
      label: "branch",
    },
    {
      id: "edge-life-answer",
      source: "question-lifecycle",
      target: "answer-lifecycle",
      label: "answer",
    },
    {
      id: "edge-life-concept",
      source: "answer-lifecycle",
      target: "concept-state-machine",
      label: "concept",
    },
    {
      id: "edge-life-reconnect",
      source: "answer-lifecycle",
      target: "question-reconnect",
      label: "branch",
    },
    {
      id: "edge-reconnect-evidence",
      source: "question-reconnect",
      target: "evidence-reconnect",
      label: "evidence",
    },
  ],
};

export function getNode(
  nodes: ConversationNode[],
  id: string,
): ConversationNode | undefined {
  return nodes.find((node) => node.id === id);
}

export function getPath(
  nodes: ConversationNode[],
  id: string,
): ConversationNode[] {
  const path: ConversationNode[] = [];
  let current = getNode(nodes, id);
  while (current) {
    path.unshift(current);
    current = current.parentId ? getNode(nodes, current.parentId) : undefined;
  }
  return path;
}

export function getChildren(
  nodes: ConversationNode[],
  id: string,
): ConversationNode[] {
  return nodes.filter((node) => node.parentId === id);
}
