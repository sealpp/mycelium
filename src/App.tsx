import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Copy,
  FileCode2,
  FileJson,
  FolderOpen,
  GitBranch,
  History,
  LayoutList,
  LoaderCircle,
  MessageCircle,
  Network,
  Plus,
  Search,
  Send,
  Settings2,
  Sparkles,
  Terminal,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { parseTranscript } from "./transcript";
import {
  fixtureWorkspace,
  getChildren,
  getNode,
  getPath,
  type ConversationEdge,
  type ConversationNode,
  type NodeKind,
  type NodeStatus,
  type WorkspaceState,
} from "./model";

type GraphNodeData = { node: ConversationNode; selected: boolean };
type GraphNode = Node<GraphNodeData, "conversation">;
const STORAGE_KEY = "mycelium.workspace.v2";

type TauriWindow = Window & { __TAURI_INTERNALS__?: unknown };

async function invokeTauri<T>(
  command: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

const kindMeta: Record<NodeKind, { label: string; icon: LucideIcon }> = {
  root: { label: "ROOT", icon: Network },
  question: { label: "QUESTION", icon: CircleHelp },
  answer: { label: "ANSWER", icon: Sparkles },
  concept: { label: "CONCEPT", icon: BookmarkCheck },
  evidence: { label: "EVIDENCE", icon: FileCode2 },
};

function loadWorkspace(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed.nodes?.length && parsed.edges?.length) return parsed;
    }
  } catch {
    // Use the fixture if storage is unavailable or malformed.
  }
  return fixtureWorkspace;
}

function ConversationGraphNode({ data }: NodeProps<GraphNode>) {
  const meta = kindMeta[data.node.kind];
  const Icon = meta.icon;
  return (
    <div
      className={[
        "conversation-graph-node",
        "kind-" + data.node.kind,
        data.selected ? "is-selected" : "",
        data.node.status === "mastered" ? "is-mastered" : "",
      ].join(" ")}
      role="button"
      tabIndex={0}
      aria-label={data.node.title + "，" + meta.label}
      aria-pressed={data.selected}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.currentTarget.click();
        }
      }}
    >
      <Handle type="target" position={Position.Left} className="graph-handle" />
      <div className="graph-node-kicker">
        <Icon size={12} aria-hidden="true" /> {meta.label}
        <span>L{data.node.depth}</span>
      </div>
      <strong>{data.node.title}</strong>
      <p>{data.node.excerpt}</p>
      <div className="graph-node-foot">
        <span>{data.node.status}</span>
        {data.node.childrenCount ? (
          <span>
            <GitBranch size={11} aria-hidden="true" /> {data.node.childrenCount}
          </span>
        ) : null}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="graph-handle"
      />
    </div>
  );
}
const graphNodeTypes = { conversation: ConversationGraphNode };

function buildGraphNodes(
  nodes: ConversationNode[],
  selectedId: string,
): GraphNode[] {
  const rows = new Map<number, number>();
  return nodes.map((node) => {
    const row = rows.get(node.depth) ?? 0;
    rows.set(node.depth, row + 1);
    return {
      id: node.id,
      type: "conversation",
      position: { x: node.depth * 145, y: row * 130 },
      data: { node, selected: node.id === selectedId },
    };
  });
}
function buildGraphEdges(edges: ConversationEdge[]): Edge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    type: "smoothstep",
    markerEnd: { type: MarkerType.ArrowClosed, color: "#526884" },
    style: { stroke: "#455a75", strokeWidth: 1.25 },
    labelStyle: {
      fill: "#96a9c0",
      fontSize: 10,
      fontFamily: "IBM Plex Sans, sans-serif",
    },
    labelBgStyle: { fill: "#111b2b", fillOpacity: 0.92 },
    labelBgPadding: [5, 3] as [number, number],
  }));
}

function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    loadWorkspace(),
  );
  const [selectedId, setSelectedId] = useState(workspace.activeNodeId);
  const [composer, setComposer] = useState("");
  const [runtimeStatus, setRuntimeStatus] = useState<
    "offline" | "connecting" | "connected"
  >("offline");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [projectListOpen, setProjectListOpen] = useState(true);
  const [savedConversations, setSavedConversations] = useState<
    Array<{
      id: string;
      title: string;
      workspace: WorkspaceState;
      updatedAt: number;
    }>
  >(() => {
    try {
      return JSON.parse(
        localStorage.getItem("mycelium.conversations.v1") ?? "[]",
      ) as Array<{
        id: string;
        title: string;
        workspace: WorkspaceState;
        updatedAt: number;
      }>;
    } catch {
      return [];
    }
  });
  const [graphView, setGraphView] = useState<"map" | "outline">("map");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const selected = getNode(workspace.nodes, selectedId) ?? workspace.nodes[0];
  const path = getPath(workspace.nodes, selected.id);
  const openBranches = workspace.nodes.filter(
    (node) => node.status === "open" || node.status === "working",
  );
  const masteredCount = workspace.nodes.filter(
    (node) => node.status === "mastered",
  ).length;
  const graphNodes = useMemo(
    () => buildGraphNodes(workspace.nodes, selected.id),
    [workspace.nodes, selected.id],
  );
  const graphEdges = useMemo(
    () => buildGraphEdges(workspace.edges),
    [workspace.edges],
  );
  const [flowNodes, , onFlowNodesChange] = useNodesState<GraphNode>(graphNodes);
  const [flowEdges, , onFlowEdgesChange] = useEdgesState(graphEdges);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...workspace, activeNodeId: selected.id }),
    );
  }, [selected.id, workspace]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        document.getElementById("workspace-search")?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    const statusRequest = Boolean((window as TauriWindow).__TAURI_INTERNALS__)
      ? invokeTauri<{ connected?: boolean }>("codex_status", {})
      : fetch("/api/codex/status", { headers: { "X-Mycelium": "1" } }).then(
          (response) =>
            response.ok
              ? (response.json() as Promise<{ connected?: boolean }>)
              : null,
        );
    void statusRequest
      .then((payload) => {
        if (payload?.connected) setRuntimeStatus("connected");
      })
      .catch(() => undefined);
  }, []);
  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };
  const startWorkspace = (
    title: string,
    cwd: string,
    rootQuestion = "开始一段新的探索",
  ) => {
    const rootId = "root-" + Date.now();
    const root: ConversationNode = {
      id: rootId,
      parentId: null,
      kind: "root",
      title: rootQuestion,
      body: "在下方输入你要问 Codex 的第一个问题。",
      excerpt: "新的 Codex 对话",
      status: "open",
      source: "user",
      depth: 0,
      createdAt: Date.now(),
      childrenCount: 0,
      mainline: true,
    };
    const next: WorkspaceState = {
      id: "workspace-" + Date.now(),
      title,
      cwd,
      runtime: "offline",
      activeThreadId: "",
      nodes: [root],
      edges: [],
      activeNodeId: rootId,
    };
    setWorkspace(next);
    setSelectedId(rootId);
    setRuntimeStatus("offline");
    setComposer("");
    notify(title + " 已准备好，输入第一个问题即可开始");
    window.setTimeout(() => composerRef.current?.focus(), 80);
  };
  useEffect(() => {
    const root = workspace.nodes.find((node) => node.parentId === null);
    if (!root) return;
    setSavedConversations((current) => {
      const item = {
        id: workspace.id,
        title: root.title,
        workspace,
        updatedAt: Date.now(),
      };
      const next = [
        item,
        ...current.filter((entry) => entry.id !== workspace.id),
      ].slice(0, 20);
      localStorage.setItem("mycelium.conversations.v1", JSON.stringify(next));
      return next;
    });
  }, [workspace]);
  const restoreConversation = (item: { workspace: WorkspaceState }) => {
    setWorkspace(item.workspace);
    setSelectedId(item.workspace.activeNodeId);
    setRuntimeStatus("offline");
    setComposer("");
  };
  const projectRows = [
    {
      title: "BackDesk Runtime",
      cwd: "C:\\mine\\codes\\BackDesk",
      icon: Terminal,
    },
    { title: "edy", cwd: "C:\\mine\\codes\\edy", icon: FolderOpen },
    { title: "mycelium", cwd: "C:\\mine\\codes\\mycelium", icon: Network },
  ];
  const startEmptySession = () =>
    startWorkspace(workspace.title, workspace.cwd, "开始一段新的探索");
  const pickWorkspace = async () => {
    try {
      const tauriWindow = window as Window & { __TAURI_INTERNALS__?: unknown };
      let cwd: string | null = null;
      if (tauriWindow.__TAURI_INTERNALS__) {
        const { invoke } = await import("@tauri-apps/api/core");
        cwd = await invoke<string | null>("pick_workspace");
      } else {
        const response = await fetch("/api/workspaces/pick", {
          method: "POST",
          headers: { "X-Mycelium": "1" },
        });
        if (response.ok)
          cwd = ((await response.json()) as { cwd?: string }).cwd ?? null;
      }
      if (!cwd) return;
      const title = cwd.split(/[\\/]/).filter(Boolean).pop() ?? "Workspace";
      startWorkspace(title, cwd, "从 " + title + " 开始探索");
    } catch (error) {
      notify(error instanceof Error ? error.message : "无法打开目录选择器");
    }
  };
  const copyContext = async () => {
    const context = path
      .map(
        (node) =>
          node.kind.toUpperCase() + " · " + node.title + "\n" + node.body,
      )
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(context);
      notify("当前路径已复制");
    } catch {
      notify("浏览器拒绝访问剪贴板");
    }
  };
  const connectCodex = async () => {
    if (runtimeStatus !== "offline") return;
    setRuntimeStatus("connecting");
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      const payload = isTauri
        ? await invokeTauri<{ threadId?: string }>("codex_start", {
            cwd: workspace.cwd,
          })
        : await (async () => {
            const response = await fetch("/api/codex/start", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Mycelium": "1",
              },
              body: JSON.stringify({ cwd: workspace.cwd }),
            });
            if (!response.ok) throw new Error("Codex app-server unavailable");
            return response.json() as Promise<{ threadId?: string }>;
          })();
      setWorkspace((current) => ({
        ...current,
        runtime: "codex",
        activeThreadId: payload.threadId ?? current.activeThreadId,
      }));
      setRuntimeStatus("connected");
      notify("Codex 已连接，后续问题会在同一 workspace 中继续");
    } catch {
      setRuntimeStatus("offline");
      notify("无法连接 Codex app-server，请确认 Codex 已登录");
    }
  };
  const selectNode = (id: string) => {
    setSelectedId(id);
    setWorkspace((current) => ({ ...current, activeNodeId: id }));
  };
  const updateNode = (id: string, patch: Partial<ConversationNode>) =>
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes.map((node) =>
        node.id === id ? { ...node, ...patch } : node,
      ),
    }));
  const createNode = (
    kind: NodeKind,
    title: string,
    body: string,
    parentId: string,
    source: ConversationNode["source"] = "user",
    status: NodeStatus = "open",
  ) => {
    const id = "node-" + Date.now();
    const parent = getNode(workspace.nodes, parentId);
    const node: ConversationNode = {
      id,
      parentId,
      kind,
      title,
      body,
      excerpt: body.slice(0, 100),
      status,
      source,
      depth: (parent?.depth ?? 0) + 1,
      createdAt: Date.now(),
      childrenCount: 0,
    };
    const edge: ConversationEdge = {
      id: "edge-" + id,
      source: parentId,
      target: id,
      label: kind === "answer" ? "answer" : "branch",
    };
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes
        .map((item) =>
          item.id === parentId
            ? { ...item, childrenCount: item.childrenCount + 1 }
            : item,
        )
        .concat(node),
      edges: current.edges.concat(edge),
      activeNodeId: id,
    }));
    setSelectedId(id);
    return id;
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = composer.trim();
    if (!text || busy) return;
    setComposer("");
    const questionId = createNode(
      "question",
      text.slice(0, 64),
      text,
      selected.id,
      "user",
      "working",
    );
    setBusy(true);
    setRuntimeStatus("connecting");
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      const payload = isTauri
        ? await invokeTauri<{
            answer?: string;
            threadId?: string;
            turnId?: string;
          }>("codex_turn", {
            threadId: workspace.activeThreadId,
            prompt: text,
            cwd: workspace.cwd,
          })
        : await (async () => {
            const response = await fetch("/api/codex/turn", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Mycelium": "1",
              },
              body: JSON.stringify({
                threadId: workspace.activeThreadId,
                parentNodeId: selected.id,
                prompt: text,
                cwd: workspace.cwd,
              }),
            });
            if (!response.ok) throw new Error("Codex bridge unavailable");
            return response.json() as Promise<{
              answer?: string;
              threadId?: string;
              turnId?: string;
            }>;
          })();
      const answerPayload = payload as {
        answer?: string;
        threadId?: string;
        turnId?: string;
      };
      updateNode(questionId, {
        status: "answered",
        threadId: answerPayload.threadId ?? workspace.activeThreadId,
        turnId: answerPayload.turnId,
      });
      const answerId = createNode(
        "answer",
        "Codex 回答",
        answerPayload.answer ?? "Codex 返回了空回答。",
        questionId,
        "codex",
        "answered",
      );
      updateNode(answerId, {
        threadId: answerPayload.threadId ?? workspace.activeThreadId,
        turnId: answerPayload.turnId,
      });
      setRuntimeStatus("connected");
    } catch {
      updateNode(questionId, { status: "open" });
      setRuntimeStatus("offline");
      notify("Codex bridge 尚未连接，问题已保存为待回答分支");
    } finally {
      setBusy(false);
    }
  };
  const forkFromAnswer = async (node: ConversationNode) => {
    if (!node.threadId || !node.turnId) {
      createNode(
        "question",
        "从这段回答继续分叉",
        "请从这段回答中的一个新概念继续解释。",
        node.id,
      );
      notify("已从回答创建阅读分支");
      return;
    }
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      const payload = isTauri
        ? {
            thread: await invokeTauri<unknown>("codex_fork", {
              threadId: node.threadId,
              lastTurnId: node.turnId,
            }),
          }
        : await (async () => {
            const response = await fetch("/api/codex/fork", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Mycelium": "1",
              },
              body: JSON.stringify({
                threadId: node.threadId,
                lastTurnId: node.turnId,
              }),
            });
            if (!response.ok) throw new Error("fork unavailable");
            return response.json() as Promise<{
              thread?: { thread?: { id?: string }; id?: string };
            }>;
          })();
      const forkPayload = payload as {
        thread?: { thread?: { id?: string }; id?: string };
      };
      const childThreadId =
        forkPayload.thread?.thread?.id ??
        forkPayload.thread?.id ??
        (typeof payload.thread === "object" && payload.thread !== null
          ? (payload.thread as { id?: string }).id
          : undefined);
      if (!childThreadId) throw new Error("Codex 没有返回新的 threadId");
      const childId = createNode(
        "question",
        "从这段回答继续分叉",
        "从当前回答中选择一个概念或问题继续探索。",
        node.id,
      );
      updateNode(childId, { threadId: childThreadId });
      setWorkspace((current) => ({
        ...current,
        activeThreadId: childThreadId,
      }));
      setRuntimeStatus("connected");
      notify("已从 Codex turn 分叉，当前窗口切换到子 thread");
    } catch {
      createNode(
        "question",
        "从这段回答继续分叉",
        "请从这段回答中的一个新概念继续解释。",
        node.id,
      );
      notify("Codex fork 不可用，已创建本地阅读分支");
    }
  };
  const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseTranscript(String(reader.result ?? ""))[0];
        let parentId = selected.id;
        const importedNodes: ConversationNode[] = [];
        const importedEdges: ConversationEdge[] = [];
        imported.turns.forEach((turn) => {
          const questionId = "import-q-" + turn.id;
          const answerId = "import-a-" + turn.id;
          const depth = (getNode(workspace.nodes, parentId)?.depth ?? 0) + 1;
          importedNodes.push({
            id: questionId,
            parentId,
            kind: "question",
            title: turn.question.slice(0, 64),
            body: turn.question,
            excerpt: turn.question.slice(0, 100),
            status: "answered",
            source: "imported",
            depth,
            createdAt: Date.now(),
            childrenCount: 1,
          });
          importedEdges.push({
            id: "edge-" + questionId,
            source: parentId,
            target: questionId,
            label: "import",
          });
          importedNodes.push({
            id: answerId,
            parentId: questionId,
            kind: "answer",
            title: "导入回答",
            body: turn.answer,
            excerpt: turn.answer.slice(0, 100),
            status: "answered",
            source: "imported",
            depth: depth + 1,
            createdAt: Date.now(),
            childrenCount: 0,
          });
          importedEdges.push({
            id: "edge-" + answerId,
            source: questionId,
            target: answerId,
            label: "answer",
          });
          parentId = answerId;
        });
        setWorkspace((current) => ({
          ...current,
          nodes: current.nodes.concat(importedNodes),
          edges: current.edges.concat(importedEdges),
          activeNodeId: parentId,
        }));
        setSelectedId(parentId);
        notify("已导入对话，保留为当前主线的阅读分支");
      } catch (error) {
        notify(error instanceof Error ? error.message : "无法识别导入文件");
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  };
  const searchResults = searchQuery.trim()
    ? workspace.nodes
        .filter((node) =>
          (node.title + " " + node.body)
            .toLowerCase()
            .includes(searchQuery.trim().toLowerCase()),
        )
        .slice(0, 8)
    : [];

  return (
    <div className="mycelium-app">
      <header className="mycelium-topbar">
        <div className="mycelium-brand">
          <span className="brand-glyph">
            <span />
            <span />
            <span />
          </span>
          <div>
            <strong>mycelium</strong>
            <small>conversation graph for codex</small>
          </div>
        </div>
        <div className="topbar-fill" />
        <button
          type="button"
          className={"runtime-state " + runtimeStatus}
          onClick={connectCodex}
          aria-label="连接 Codex"
        >
          <span />{" "}
          {runtimeStatus === "connected"
            ? "Codex connected"
            : runtimeStatus === "connecting"
              ? "Connecting Codex"
              : "Codex bridge offline"}
        </button>
        <label className="import-button">
          <FileJson size={14} aria-hidden="true" /> Import
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json,.md,.txt"
            onChange={handleImport}
          />
        </label>
        <button
          type="button"
          className="icon-button"
          aria-label="设置"
          onClick={() => notify("设置会在 Codex bridge 接入后开放")}
        >
          <Settings2 size={16} aria-hidden="true" />
        </button>
      </header>
      <aside className="session-sidebar" aria-label="会话导航">
        <button
          type="button"
          className="sidebar-project"
          onClick={() => setProjectListOpen((open) => !open)}
          aria-label="展开项目列表"
          aria-expanded={projectListOpen}
        >
          <span className="project-glyph">
            <Terminal size={16} aria-hidden="true" />
          </span>
          <div>
            <strong>{workspace.title}</strong>
            <small>{workspace.cwd}</small>
          </div>
          <ChevronDown
            size={15}
            className={projectListOpen ? "chevron-open" : ""}
            aria-hidden="true"
          />
        </button>
        {projectListOpen ? (
          <div className="project-nav-list">
            <div className="sidebar-mini-label">PROJECTS</div>
            {projectRows.map((project) => {
              const Icon = project.icon;
              const active = project.cwd === workspace.cwd;
              return (
                <button
                  type="button"
                  key={project.cwd}
                  className={
                    active ? "project-nav-row is-active" : "project-nav-row"
                  }
                  onClick={() =>
                    startWorkspace(
                      project.title,
                      project.cwd,
                      "从 " + project.title + " 开始探索",
                    )
                  }
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{project.title}</span>
                  {active ? <span className="project-active-dot" /> : null}
                </button>
              );
            })}
            <button
              type="button"
              className="add-project-row"
              onClick={pickWorkspace}
            >
              <FolderOpen size={14} aria-hidden="true" />
              <span>选择本地项目目录</span>
              <Plus size={13} aria-hidden="true" />
            </button>
            <div className="sidebar-mini-label conversation-label">
              CONVERSATIONS
            </div>
            {savedConversations.slice(0, 8).map((conversation) => (
              <button
                type="button"
                key={conversation.id}
                className={
                  conversation.id === workspace.id
                    ? "conversation-row is-active"
                    : "conversation-row"
                }
                onClick={() => restoreConversation(conversation)}
              >
                <MessageCircle size={13} aria-hidden="true" />
                <span>{conversation.title}</span>
                {conversation.id === workspace.id ? (
                  <span className="project-active-dot" />
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        <div className="sidebar-heading">
          SESSIONS{" "}
          <button
            type="button"
            aria-label="新建会话"
            onClick={startEmptySession}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        <button type="button" className="session-row active">
          <MessageCircle size={15} aria-hidden="true" />
          <span>
            <strong>CoreAgentClient 学习</strong>
            <small>{workspace.nodes.length} nodes · active</small>
          </span>
          <span className="session-live" />
        </button>
        <div className="sidebar-heading branch-heading">
          OPEN BRANCHES <span>{openBranches.length}</span>
        </div>
        <div className="branch-list">
          {openBranches.slice(0, 7).map((node) => (
            <button
              type="button"
              key={node.id}
              className="branch-row"
              onClick={() => selectNode(node.id)}
            >
              <CircleHelp size={13} aria-hidden="true" />
              <span>{node.title}</span>
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="sidebar-footer">
          <div className="workspace-health">
            <div>
              <Check size={14} aria-hidden="true" />
              <span>LOCAL WORKSPACE</span>
              <em>{runtimeStatus === "connected" ? "LIVE" : "READY"}</em>
            </div>
            <p>Codex 负责 Agent 行为，Mycelium 负责对话和分支阅读。</p>
          </div>
          <button
            type="button"
            className="sidebar-setting"
            onClick={() => notify("本地状态已自动保存")}
          >
            <Bookmark size={14} aria-hidden="true" /> Snapshot <span>LIVE</span>
          </button>
        </div>
      </aside>
      <main className="conversation-workspace">
        <div className="workspace-toolbar">
          <div className="path-breadcrumb">
            {path.map((node, index) => (
              <span key={node.id}>
                {node.title}
                {index < path.length - 1 ? (
                  <ArrowRight size={11} aria-hidden="true" />
                ) : null}
              </span>
            ))}
          </div>
          <div className="workspace-toolbar-actions">
            <label className="search-box">
              <Search size={14} aria-hidden="true" />
              <input
                id="workspace-search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search conversation"
                aria-label="搜索对话"
              />
              <kbd>⌘ F</kbd>
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label="历史快照"
              onClick={() => notify("历史快照将在持久化版本开放")}
            >
              <History size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
        {searchResults.length ? (
          <div className="search-results-popover">
            {searchResults.map((node) => (
              <button
                type="button"
                key={node.id}
                onClick={() => {
                  selectNode(node.id);
                  setSearchQuery("");
                }}
              >
                <span className={"search-kind kind-" + node.kind}>
                  {kindMeta[node.kind].label}
                </span>
                <span>
                  <strong>{node.title}</strong>
                  <small>{node.excerpt}</small>
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="conversation-body">
          <section className="chat-panel" aria-label="Codex 对话">
            <div className="chat-panel-header">
              <div>
                <span className="eyebrow">ACTIVE CONVERSATION</span>
                <h1>{selected.title}</h1>
                <p>
                  {selected.source === "codex"
                    ? "Codex answer"
                    : selected.kind === "question"
                      ? "Open question"
                      : "Reading node"}{" "}
                  · level {selected.depth}
                </p>
              </div>
              <div className="chat-header-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void copyContext()}
                >
                  <Copy size={14} aria-hidden="true" /> Copy context
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="打开代码证据"
                  onClick={() =>
                    notify("代码证据视图将在 Codex bridge 接入后打开")
                  }
                >
                  <Code2 size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="chat-scroll">
              {path.map((node) => (
                <motion.article
                  className={
                    "message-card kind-" +
                    node.kind +
                    (node.id === selected.id ? " is-current" : "")
                  }
                  key={node.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <div className="message-meta">
                    <span className="message-kind">
                      {kindMeta[node.kind].label}
                    </span>
                    <span>{node.source}</span>
                    <span>level {node.depth}</span>
                    {node.status === "mastered" ? (
                      <span className="mastery">
                        <Check size={11} aria-hidden="true" /> mastered
                      </span>
                    ) : null}
                  </div>
                  <h2>{node.title}</h2>
                  <p>{node.body}</p>
                  {node.kind === "answer" ? (
                    <div className="answer-actions">
                      <button
                        type="button"
                        onClick={() => void forkFromAnswer(node)}
                      >
                        <GitBranch size={13} aria-hidden="true" /> Fork from
                        answer
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateNode(node.id, {
                            status:
                              node.status === "mastered"
                                ? "answered"
                                : "mastered",
                          })
                        }
                      >
                        <BookmarkCheck size={13} aria-hidden="true" />{" "}
                        {node.status === "mastered" ? "Unmark" : "Master"}
                      </button>
                    </div>
                  ) : null}
                </motion.article>
              ))}
              {selected.kind === "question" &&
              selected.status !== "answered" ? (
                <div className="waiting-card">
                  <CircleHelp size={16} aria-hidden="true" />
                  <div>
                    <strong>这个分支还没有回答</strong>
                    <p>向 Codex 发送问题后，回答会成为它的子节点。</p>
                  </div>
                </div>
              ) : null}
            </div>
            <form className="composer" onSubmit={handleSubmit}>
              <div className="composer-header">
                <span>
                  <Sparkles size={14} aria-hidden="true" /> Ask Codex in this
                  thread
                </span>
                <span>cwd: {workspace.cwd}</span>
              </div>
              <textarea
                ref={composerRef}
                value={composer}
                onChange={(event) => setComposer(event.target.value)}
                placeholder="继续追问当前节点，Codex 会在同一个工作区里处理…"
                aria-label="向 Codex 提问"
                rows={3}
                disabled={busy}
              />
              <div className="composer-footer">
                <span>
                  <Terminal size={12} aria-hidden="true" /> Codex handles tools
                  and file changes
                </span>
                <button type="submit" disabled={!composer.trim() || busy}>
                  {busy ? (
                    <LoaderCircle
                      size={15}
                      className="spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Send size={15} aria-hidden="true" />
                  )}{" "}
                  {busy ? "Working" : "Send"}
                </button>
              </div>
            </form>
          </section>
          <aside className="graph-panel" aria-label="对话分支图">
            <div className="graph-panel-header">
              <div>
                <span className="eyebrow">CONVERSATION GRAPH</span>
                <h2>分支阅读图</h2>
              </div>
              <div className="graph-panel-tabs">
                <button
                  type="button"
                  className={graphView === "map" ? "is-active" : ""}
                  onClick={() => setGraphView("map")}
                >
                  <Network size={14} aria-hidden="true" /> Map
                </button>
                <button
                  type="button"
                  className={graphView === "outline" ? "is-active" : ""}
                  onClick={() => setGraphView("outline")}
                >
                  <LayoutList size={14} aria-hidden="true" /> Outline
                </button>
              </div>
            </div>
            <div className="graph-canvas">
              {graphView === "map" ? (
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={graphNodeTypes}
                  onNodesChange={onFlowNodesChange}
                  onEdgesChange={onFlowEdgesChange}
                  onNodeClick={(_, node) => selectNode(node.id)}
                  fitView
                  fitViewOptions={{ padding: 0.18 }}
                  nodesConnectable={false}
                  minZoom={0.45}
                  maxZoom={1.45}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={22}
                    size={1}
                    color="#27354b"
                  />
                  <Controls showInteractive={false} position="bottom-right" />
                </ReactFlow>
              ) : (
                <div className="outline-view">
                  {workspace.nodes.map((node) => (
                    <button
                      type="button"
                      key={node.id}
                      className={
                        node.id === selected.id
                          ? "outline-row is-active"
                          : "outline-row"
                      }
                      style={{ paddingLeft: 14 + node.depth * 24 }}
                      onClick={() => selectNode(node.id)}
                    >
                      <span className={"outline-kind kind-" + node.kind}>
                        {kindMeta[node.kind].label}
                      </span>
                      <span>
                        <strong>{node.title}</strong>
                        <small>{node.excerpt}</small>
                      </span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="graph-footer">
              <span>
                <span className="live-dot" /> {workspace.nodes.length} nodes
              </span>
              <span>
                {openBranches.length} open · {masteredCount} mastered
              </span>
            </div>
          </aside>
        </div>
      </main>
      <AnimatePresence>
        {toast ? (
          <motion.div
            className="global-toast"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
          >
            <Check size={14} aria-hidden="true" /> {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default App;
