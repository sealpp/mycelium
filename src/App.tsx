import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type MouseEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeHighlight from "rehype-highlight";
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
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
  Pencil,
  Search,
  Send,
  Settings2,
  Sparkles,
  Terminal,
  Trash2,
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
  createEmptyWorkspace,
  getNode,
  getPath,
  type ConversationEdge,
  type ConversationMessage,
  type ConversationNode,
  type NodeKind,
  type NodeStatus,
  type WorkspaceState,
  type ProjectRecord,
  type ConversationRecord,
  type ConceptCandidate,
  type GlobalConcept,
  type ProjectScope,
} from "./model";

type GraphNodeData = {
  node: ConversationNode;
  selected: boolean;
  inPath: boolean;
};
type GraphNode = Node<GraphNodeData, "conversation">;
const STORAGE_KEY = "mycelium.workspace.v4";
const PROJECTS_KEY = "mycelium.projects.v1";
const CONVERSATIONS_KEY = "mycelium.conversations.v2";
const GLOBAL_CONCEPTS_KEY = "mycelium.global-concepts.v1";
const makeId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

type TauriWindow = Window & { __TAURI_INTERNALS__?: unknown };
type WorkspaceView = "graph" | "conversation";

const providerCatalog = [
  { id: "codex", name: "Codex", detail: "Codex app-server", status: "primary" },
  { id: "claude", name: "Claude", detail: "等待接入", status: "unavailable" },
  { id: "opencode", name: "OpenCode", detail: "等待接入", status: "unavailable" },
  { id: "pi", name: "Pi", detail: "等待接入", status: "unavailable" },
  { id: "deepseek", name: "DeepSeek", detail: "等待接入", status: "unavailable" },
] as const;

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
      if (parsed && parsed.projectId) {
        const scope = parsed.scope ?? {
          projectId: parsed.projectId,
          cwd: parsed.cwd,
          allowedRoots: parsed.cwd ? [parsed.cwd] : [],
          mode: "workspace" as const,
        };
        const rawNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
        return {
          ...parsed,
          nodes: rawNodes.map((node) => ({
            ...node,
            messages: node.messages ?? [],
            scope: node.scope ?? scope,
          })),
          scope,
          conceptCandidates: parsed.conceptCandidates ?? [],
        };
      }
    }
  } catch {
    // Use the fixture if storage is unavailable or malformed.
  }
  return createEmptyWorkspace("", "选择项目", "");
}

const emptyNode: ConversationNode = {
  id: "__empty__",
  parentId: null,
  kind: "root",
  title: "选择项目开始",
  body: "先在左侧项目视图选择一个工作区。",
  excerpt: "等待选择项目",
  status: "open",
  source: "user",
  depth: 0,
  createdAt: 0,
  childrenCount: 0,
  messages: [],
  scope: { projectId: "", cwd: "", allowedRoots: [], mode: "workspace" },
};

function ConversationGraphNode({ data }: NodeProps<GraphNode>) {
  const meta = kindMeta[data.node.kind];
  const Icon = meta.icon;
  return (
    <div
      className={[
        "conversation-graph-node",
        "kind-" + data.node.kind,
        data.selected ? "is-selected" : "",
        !data.inPath && !data.selected ? "is-dimmed" : "",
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
        <span>{data.node.status === "mastered" ? "answered" : data.node.status}</span>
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

function MarkdownMessage({
  text,
  onMouseUp,
}: {
  text: string;
  onMouseUp?: (event: MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div className="markdown-body" onMouseUp={onMouseUp}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a: ({ children, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          img: ({ alt, ...props }) => (
            <img {...props} alt={alt ?? ""} loading="lazy" />
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function buildGraphNodes(
  nodes: ConversationNode[],
  selectedId: string,
): GraphNode[] {
  const rows = new Map<number, number>();
  const pathIds = new Set(getPath(nodes, selectedId).map((node) => node.id));
  return nodes.map((node) => {
    const row = rows.get(node.depth) ?? 0;
    rows.set(node.depth, row + 1);
    return {
      id: node.id,
      type: "conversation",
      position: { x: node.depth * 230, y: row * 170 },
      data: {
        node,
        selected: node.id === selectedId,
        inPath: pathIds.has(node.id),
      },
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

function extractConceptLabels(text: string): string[] {
  const ignored = new Set(["Codex", "OpenAI", "The", "This", "That", "When", "From", "With", "For"]);
  const labels: string[] = [];
  const pattern = /`([^`]{2,80})`|\b[A-Z][A-Za-z0-9_.:/-]{1,32}\b/g;
  for (const match of text.matchAll(pattern)) {
    const label = (match[1] ?? match[0]).trim();
    if (ignored.has(label) || label.length < 2 || labels.includes(label)) continue;
    labels.push(label);
    if (labels.length >= 6) break;
  }
  return labels;
}

function compactTitle(value: string, maxLength = 42): string {
  const normalized = value.replace(/\s+/g, " " ).trim();
  const firstSentence = normalized.split(/[。！？!?;\n]/)[0]?.trim() || normalized;
  return firstSentence.length <= maxLength
    ? firstSentence
    : firstSentence.slice(0, maxLength - 1).trimEnd() + "…";
}

function buildCodexPrompt(prompt: string, scope: ProjectScope | null, memory: ConversationNode[] = []): string {
  if (!scope) return prompt;
  const roots = scope.allowedRoots.filter(Boolean);
  const memoryText = memory
    .slice(-4)
    .map((node) => {
      const recent = (node.messages ?? [])
        .slice(-2)
        .map((message) => `${message.role}: ${message.text.slice(0, 420)}`)
        .join("\n");
      return `${node.kind} · ${node.title}\n${recent || node.excerpt}`;
    })
    .join("\n\n");
  const context = [
    "[Mycelium context]",
    `Primary workspace: ${scope.cwd || "unspecified"}`,
    roots.length > 1 ? `Comparison roots: ${roots.join(" | ")}` : "",
    scope.mode === "read-only" ? "Mode: read-only. Do not modify files." : "",
    scope.mode === "comparison" ? "Mode: comparison. Keep conclusions tied to the named roots." : "",
    memoryText ? `[Mycelium memory]\n${memoryText}` : "",
  ].filter(Boolean).join("\n");
  return `${context}\n\n${prompt}`;
}

function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    loadWorkspace(),
  );
  const [selectedId, setSelectedId] = useState(workspace.activeNodeId);
  const [composer, setComposer] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  const [runtimeStatus, setRuntimeStatus] = useState<
    "offline" | "connecting" | "connected"
  >("offline");
  const [runtimeProbeDone, setRuntimeProbeDone] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("graph");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState(() => localStorage.getItem("mycelium.model.v1") ?? "auto");
  const [nodeMenu, setNodeMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [renameNodeId, setRenameNodeId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteNodeId, setDeleteNodeId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [selectedPassage, setSelectedPassage] = useState<{
    text: string;
    rect: DOMRect;
    nodeId: string;
    messageId: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [runtimeWarning, setRuntimeWarning] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<{
    requestId: string | number;
    kind: string;
    command?: string;
    reason?: string;
    cwd?: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarView, setSidebarView] = useState<"projects" | "recent">(
    "projects",
  );
  const [projects, setProjects] = useState<ProjectRecord[]>(() => {
    try {
      return JSON.parse(
        localStorage.getItem(PROJECTS_KEY) ?? "[]",
      ) as ProjectRecord[];
    } catch {
      return [];
    }
  });
  const [conversations, setConversations] = useState<ConversationRecord[]>(
    () => {
      try {
        return JSON.parse(
          localStorage.getItem(CONVERSATIONS_KEY) ?? "[]",
        ) as ConversationRecord[];
      } catch {
        return [];
      }
    },
  );
  const [globalConcepts, setGlobalConcepts] = useState<GlobalConcept[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(GLOBAL_CONCEPTS_KEY) ?? "[]");
      return Array.isArray(parsed) ? (parsed as GlobalConcept[]) : [];
    } catch {
      return [];
    }
  });
  const [graphView, setGraphView] = useState<"map" | "outline">("map");
  const [scopeOpen, setScopeOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const autoConnectedProject = useRef("");
  const selected =
    getNode(workspace.nodes, selectedId) ?? workspace.nodes[0] ?? emptyNode;
  const path =
    selected.id === emptyNode.id ? [] : getPath(workspace.nodes, selected.id);
  const openBranches = workspace.nodes.filter(
    (node) => node.status === "open" || node.status === "working",
  );
  const conceptCandidates = (workspace.conceptCandidates ?? []).filter(
    (candidate) => candidate.state === "candidate",
  );
  const graphNodes = useMemo(
    () => buildGraphNodes(workspace.nodes, selected.id),
    [workspace.nodes, selected.id],
  );
  const graphEdges = useMemo(
    () => buildGraphEdges(workspace.edges),
    [workspace.edges],
  );
  const [flowNodes, setFlowNodes, onFlowNodesChange] = useNodesState<GraphNode>(graphNodes);
  const [flowEdges, setFlowEdges, onFlowEdgesChange] = useEdgesState(graphEdges);
  useEffect(() => setFlowNodes(graphNodes), [graphNodes, setFlowNodes]);
  useEffect(() => setFlowEdges(graphEdges), [graphEdges, setFlowEdges]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...workspace,
        activeNodeId: selected.id === emptyNode.id ? "" : selected.id,
      }),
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
      ? invokeTauri<{ connected?: boolean; threadId?: string }>("codex_status", {})
      : fetch("/api/codex/status", { headers: { "X-Mycelium": "1" } }).then(
          (response) =>
            response.ok
              ? (response.json() as Promise<{ connected?: boolean; threadId?: string }>)
              : null,
        );
    void statusRequest
      .then((payload) => {
        if (payload?.connected && (!payload.threadId || !workspace.activeThreadId || payload.threadId === workspace.activeThreadId)) {
          if (payload.threadId) {
            setWorkspace((current) => ({ ...current, runtime: "codex", activeThreadId: payload.threadId ?? current.activeThreadId }));
          }
          setRuntimeStatus("connected");
        }
        setRuntimeProbeDone(true);
      })
      .catch(() => {
        setRuntimeProbeDone(true);
      });
  }, []);
  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };
  const readPendingApproval = async () => {
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      const payload = isTauri
        ? await invokeTauri<typeof pendingApproval>("codex_pending_approval", {})
        : await (async () => {
            const response = await fetch("/api/codex/approval", { headers: { "X-Mycelium": "1" } });
            return response.ok ? ((await response.json()) as typeof pendingApproval) : null;
          })();
      setPendingApproval(payload);
    } catch {
      setPendingApproval(null);
    }
  };
  const decideApproval = async (decision: "accept" | "acceptForSession" | "decline" | "cancel") => {
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      if (isTauri) {
        await invokeTauri("codex_approval", { decision });
      } else {
        const response = await fetch("/api/codex/approval", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Mycelium": "1" },
          body: JSON.stringify({ decision }),
        });
        if (!response.ok) throw new Error("approval unavailable");
      }
      setPendingApproval(null);
      notify(decision === "decline" || decision === "cancel" ? "已拒绝 Codex 操作" : "已允许 Codex 操作");
    } catch (error) {
      notify(error instanceof Error ? error.message : "无法提交 approval");
    }
  };
  useEffect(() => {
    if (!busy) {
      setPendingApproval(null);
      return;
    }
    void readPendingApproval();
    const timer = window.setInterval(() => void readPendingApproval(), 450);
    return () => window.clearInterval(timer);
  }, [busy]);
  const activeProject = projects.find(
    (project) => project.id === workspace.projectId,
  );
  const [recentLimit, setRecentLimit] = useState(12);
  const recentScrollRef = useRef<HTMLDivElement>(null);

  const saveProjects = (next: ProjectRecord[]) => {
    setProjects(next);
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
  };
  const saveGlobalConcepts = (next: GlobalConcept[]) => {
    setGlobalConcepts(next);
    localStorage.setItem(GLOBAL_CONCEPTS_KEY, JSON.stringify(next));
  };
  const newConversation = (project: ProjectRecord) => {
    const next = createEmptyWorkspace(project.id, project.title, project.cwd);
    setWorkspace(next);
    setSelectedId("");
    setInspectorOpen(false);
    setComposer("");
    setRuntimeWarning(null);
    setRuntimeStatus("offline");
    autoConnectedProject.current = "";
    setSearchQuery("");
    window.setTimeout(() => composerRef.current?.focus(), 60);
  };
  const chooseProject = (project: ProjectRecord) => {
    const latest = conversations
      .filter((conversation) => conversation.projectId === project.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (latest) {
      setWorkspace(latest.workspace);
      setSelectedId(latest.workspace.activeNodeId);
    } else newConversation(project);
    setComposer("");
    setRuntimeStatus("offline");
  };
  const restoreConversation = (conversation: ConversationRecord) => {
    setWorkspace(conversation.workspace);
    setSelectedId(conversation.workspace.activeNodeId);
    setRuntimeStatus("offline");
    setComposer("");
    setInspectorOpen(false);
  };
  const startEmptySession = () => {
    if (activeProject) newConversation(activeProject);
  };
  const startWorkspace = (title: string, cwd: string) => {
    const normalized = cwd.replace(/[\\/]+$/, "").toLowerCase();
    const existing = projects.find(
      (project) =>
        project.cwd.replace(/[\\/]+$/, "").toLowerCase() === normalized,
    );
    if (existing) {
      chooseProject(existing);
      return;
    }
    const now = Date.now();
    const project: ProjectRecord = {
      id: "project-" + now,
      title,
      cwd,
      createdAt: now,
      updatedAt: now,
    };
    saveProjects([...projects, project]);
    newConversation(project);
  };
  useEffect(() => {
    if (!workspace.projectId || !workspace.nodes.length) return;
    const root = workspace.nodes.find((node) => node.parentId === null);
    if (!root) return;
    const item: ConversationRecord = {
      id: workspace.id,
      projectId: workspace.projectId,
      title: root.title,
      workspace,
      updatedAt: Date.now(),
    };
    setConversations((current) => {
      const next = [
        item,
        ...current.filter((conversation) => conversation.id !== item.id),
      ];
      localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(next));
      return next;
    });
  }, [workspace]);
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
      startWorkspace(title, cwd);
    } catch (error) {
      notify(error instanceof Error ? error.message : "无法打开目录选择器");
    }
  };
  const copyContext = async () => {
    const context = path
      .map(
        (node) => {
          const messages = (node.messages ?? [])
            .map((message) => `${message.role.toUpperCase()}\n${message.text}`)
            .join("\n\n");
          return node.kind.toUpperCase() + " · " + node.title + "\n" + (messages || node.body);
        },
      )
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(context);
      notify("当前路径已复制");
    } catch {
      notify("浏览器拒绝访问剪贴板");
    }
  };
  const connectCodex = async (): Promise<string | null> => {
    if (runtimeStatus !== "offline") return workspace.activeThreadId || null;
    if (!workspace.cwd) {
      notify("请先在左侧项目视图选择工作目录");
      return null;
    }
    setRuntimeStatus("connecting");
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      localStorage.setItem("mycelium.model.v1", selectedModel);
      const payload = isTauri
        ? await invokeTauri<{ threadId?: string; recovered?: boolean }>("codex_start", {
            cwd: workspace.cwd,
            threadId: workspace.activeThreadId || null,
            model: selectedModel === "auto" ? null : selectedModel,
          })
        : await (async () => {
            const response = await fetch("/api/codex/start", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Mycelium": "1",
              },
              body: JSON.stringify({
                cwd: workspace.cwd,
                threadId: workspace.activeThreadId || undefined,
                model: selectedModel === "auto" ? undefined : selectedModel,
              }),
            });
            if (!response.ok) throw new Error("Codex app-server unavailable");
            return response.json() as Promise<{ threadId?: string; recovered?: boolean }>;
          })();
      setWorkspace((current) => ({
        ...current,
        runtime: "codex",
        activeThreadId: payload.threadId ?? current.activeThreadId,
      }));
      setRuntimeStatus("connected");
      notify(payload.recovered ? "原 Codex thread 正在被其它客户端使用，已切换到新的执行 thread，Mycelium 图记忆保留" : "Codex 已连接，后续问题会在同一 workspace 中继续");
      return payload.threadId ?? workspace.activeThreadId ?? null;
    } catch (error) {
      setRuntimeStatus("offline");
      autoConnectedProject.current = workspace.projectId;
      notify(
        "Codex 连接失败: " +
          (error instanceof Error ? error.message : String(error)),
      );
      return null;
    }
  };
  useEffect(() => {
    if (
      !runtimeProbeDone ||
      !workspace.projectId ||
      !workspace.cwd ||
      runtimeStatus !== "offline" ||
      autoConnectedProject.current === workspace.projectId
    )
      return;
    autoConnectedProject.current = workspace.projectId;
    void connectCodex();
  }, [workspace.projectId, workspace.cwd, runtimeStatus, runtimeProbeDone]);
  const selectNode = (id: string) => {
    setSelectedId(id);
    setInspectorOpen(true);
    setWorkspace((current) => ({ ...current, activeNodeId: id }));
  };
  const descendantIds = (rootId: string, nodes: ConversationNode[]) => {
    const ids = new Set([rootId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) {
        if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
          ids.add(node.id);
          changed = true;
        }
      }
    }
    return ids;
  };
  const deleteNode = (nodeId: string) => {
    const target = getNode(workspace.nodes, nodeId);
    if (!target) return;
    const ids = descendantIds(nodeId, workspace.nodes);
    const fallbackId = target.parentId && !ids.has(target.parentId)
      ? target.parentId
      : workspace.nodes.find((node) => !ids.has(node.id) && node.parentId === null)?.id ?? "";
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes
        .filter((node) => !ids.has(node.id))
        .map((node) =>
          node.id === target.parentId
            ? { ...node, childrenCount: Math.max(0, node.childrenCount - 1) }
            : node,
        ),
      edges: current.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)),
      activeNodeId: fallbackId,
    }));
    if (workspace.nodes.some((node) => ids.has(node.id) && node.globalConceptId)) {
      setGlobalConcepts((current) => {
        const next = current
          .map((concept) => ({
            ...concept,
            instances: concept.instances.filter((instance) => !ids.has(instance.nodeId)),
          }))
          .filter((concept) => concept.instances.length > 0);
        localStorage.setItem(GLOBAL_CONCEPTS_KEY, JSON.stringify(next));
        return next;
      });
    }
    setSelectedId(fallbackId);
    setInspectorOpen(Boolean(fallbackId));
    setNodeMenu(null);
    setDeleteNodeId(null);
    if (!fallbackId) {
      setConversations((current) => {
        const next = current.filter((conversation) => conversation.id !== workspace.id);
        localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(next));
        return next;
      });
    }
    notify(ids.size > 1 ? `已删除节点和 ${ids.size - 1} 个分支` : "已删除节点");
  };
  const openRenameNode = (nodeId: string) => {
    const node = getNode(workspace.nodes, nodeId);
    if (!node) return;
    setRenameNodeId(nodeId);
    setRenameValue(node.title);
    setNodeMenu(null);
  };
  const commitRenameNode = () => {
    if (!renameNodeId || !renameValue.trim()) return;
    updateNode(renameNodeId, { title: renameValue.trim() });
    setRenameNodeId(null);
    setRenameValue("");
  };
  const updateNode = (id: string, patch: Partial<ConversationNode>) =>
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes.map((node) =>
        node.id === id ? { ...node, ...patch } : node,
      ),
    }));
  const updateSelectedScope = (
    mode: ConversationNode["scope"]["mode"],
    comparisonProjectId?: string,
  ) => {
    if (selected.id === emptyNode.id) return;
    const relatedProject = comparisonProjectId
      ? projects.find((project) => project.id === comparisonProjectId)
      : undefined;
    const existingProjectIds = selected.scope?.projectIds ?? workspace.scope?.projectIds ?? [];
    const projectIds =
      mode === "comparison"
        ? Array.from(
            new Set([
              workspace.projectId,
              ...existingProjectIds,
              ...(relatedProject ? [relatedProject.id] : []),
            ]),
          )
        : [workspace.projectId];
    const allowedRoots =
      mode === "comparison"
        ? Array.from(
            new Set([
              workspace.cwd,
              ...(selected.scope?.allowedRoots ?? []),
              ...(relatedProject ? [relatedProject.cwd] : []),
            ].filter(Boolean)),
          )
        : workspace.cwd
          ? [workspace.cwd]
          : [];
    const nextScope = {
      ...(selected.scope ?? workspace.scope ?? { projectId: workspace.projectId, cwd: workspace.cwd, allowedRoots: [], mode: "workspace" as const }),
      projectId: workspace.projectId,
      projectIds,
      cwd: workspace.cwd,
      allowedRoots,
      mode,
    };
    updateNode(selected.id, { scope: nextScope });
    setWorkspace((current) => ({ ...current, scope: current.scope ? { ...current.scope, ...nextScope } : nextScope }));
  };
  const linkConceptCandidate = (candidate: ConceptCandidate, global = false) => {
    const source = getNode(workspace.nodes, candidate.sourceNodeId);
    if (!source) return;
    const normalized = candidate.label.trim().toLowerCase();
    const existingGlobal = globalConcepts.find(
      (concept) =>
        concept.label.trim().toLowerCase() === normalized ||
        concept.aliases.some((alias) => alias.trim().toLowerCase() === normalized),
    );
    const globalConceptId = global
      ? existingGlobal?.id ?? makeId("concept")
      : undefined;
    const conceptId = createNode(
      "concept",
      candidate.label,
      candidate.excerpt,
      source.id,
      "codex",
      "open",
      [{ id: "message-" + Date.now(), role: "assistant", text: candidate.excerpt, createdAt: Date.now() }],
    );
    const conceptScope = global
      ? { projectId: "global", cwd: "", allowedRoots: [], mode: "comparison" as const }
      : source.scope;
    updateNode(conceptId, { scope: conceptScope, globalConceptId });
    if (global) {
      const now = Date.now();
      const nextConcepts = existingGlobal
        ? globalConcepts.map((concept) =>
            concept.id === existingGlobal.id
              ? {
                  ...concept,
                  updatedAt: now,
                  aliases:
                    concept.label.trim().toLowerCase() === normalized ||
                    concept.aliases.some(
                      (alias) => alias.trim().toLowerCase() === normalized,
                    )
                      ? concept.aliases
                      : [...concept.aliases, candidate.label],
                  instances: [
                    ...concept.instances.filter(
                      (instance) => instance.nodeId !== source.id,
                    ),
                    {
                      projectId: source.scope.projectId,
                      nodeId: source.id,
                      excerpt: candidate.excerpt,
                    },
                  ],
                }
              : concept,
          )
        : [
            ...globalConcepts,
            {
              id: globalConceptId ?? makeId("concept"),
              label: candidate.label,
              aliases: [],
              createdAt: now,
              updatedAt: now,
              instances: [
                {
                  projectId: source.scope.projectId,
                  nodeId: source.id,
                  excerpt: candidate.excerpt,
                },
              ],
            },
          ];
      saveGlobalConcepts(nextConcepts);
    }
    setWorkspace((current) => ({
      ...current,
      conceptCandidates: (current.conceptCandidates ?? []).map((item) =>
        item.id === candidate.id
          ? { ...item, state: "linked" as const, globalConceptId }
          : item,
      ),
    }));
    notify(
      global
        ? existingGlobal
          ? `已关联全局概念 ${existingGlobal.label}`
          : `已建立全局概念 ${candidate.label}`
        : `已引出概念 ${candidate.label}`,
    );
  };
  const dismissConceptCandidate = (candidateId: string) =>
    setWorkspace((current) => ({
      ...current,
      conceptCandidates: (current.conceptCandidates ?? []).map((item) =>
        item.id === candidateId ? { ...item, state: "dismissed" as const } : item,
      ),
    }));
  const appendMessage = (
    id: string,
    message: ConversationMessage,
    patch: Partial<ConversationNode> = {},
  ) =>
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes.map((node) =>
        node.id === id
          ? { ...node, ...patch, messages: [...(node.messages ?? []), message] }
          : node,
      ),
    }));
  const createNode = (
    kind: NodeKind,
    title: string,
    body: string,
    parentId: string | null,
    source: ConversationNode["source"] = "user",
    status: NodeStatus = "open",
    initialMessages: ConversationMessage[] = [],
    selectedPassageText = "",
  ) => {
    const id = makeId("node");
    const parent = parentId ? getNode(workspace.nodes, parentId) : undefined;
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
      messages: initialMessages,
      selectedPassage: selectedPassageText || undefined,
      scope: parent?.scope ?? workspace.scope ?? {
        projectId: workspace.projectId,
        cwd: workspace.cwd,
        allowedRoots: workspace.cwd ? [workspace.cwd] : [],
        mode: "workspace",
      },
    };
    const edge: ConversationEdge | null = parentId
      ? {
          id: "edge-" + id,
          source: parentId,
          target: id,
          label: kind === "answer" ? "answer" : "branch",
        }
      : null;
    setWorkspace((current) => ({
      ...current,
      nodes: current.nodes
        .map((item) =>
          item.id === parentId
            ? { ...item, childrenCount: item.childrenCount + 1 }
            : item,
        )
        .concat(node),
      edges: edge ? current.edges.concat(edge) : current.edges,
      activeNodeId: id,
    }));
    setSelectedId(id);
    return id;
  };
  const handlePassageSelection = (
    event: MouseEvent<HTMLElement>,
    nodeId: string,
    messageId: string,
    role: string,
  ) => {
    if (role !== "assistant") return;
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (!text || !selection?.rangeCount) return;
    setSelectedPassage({
      text,
      rect: selection.getRangeAt(0).getBoundingClientRect(),
      nodeId,
      messageId,
    });
  };
  const branchFromPassage = () => {
    if (!selectedPassage) return;
    const source = getNode(workspace.nodes, selectedPassage.nodeId);
    if (!source) return;
    createNode(
      "question",
      compactTitle(selectedPassage.text),
      "围绕这段回答继续探索：\n\n" + selectedPassage.text,
      source.id,
      "user",
      "open",
      [
        {
          id: "message-" + Date.now(),
          role: "user",
          text: "围绕这段回答继续探索：\n\n" + selectedPassage.text,
          createdAt: Date.now(),
        },
      ],
      selectedPassage.text,
    );
    setSelectedPassage(null);
    notify("已从选中文本引出分支");
  };
  const savePassageAsConcept = () => {
    if (!selectedPassage) return;
    const source = getNode(workspace.nodes, selectedPassage.nodeId);
    if (!source) return;
    const label = compactTitle(selectedPassage.text);
    const normalized = label.toLowerCase();
    const existingGlobal = globalConcepts.find(
      (concept) =>
        concept.label.toLowerCase() === normalized ||
        concept.aliases.some((alias) => alias.toLowerCase() === normalized),
    );
    const globalConceptId = existingGlobal?.id ?? makeId("concept");
    const conceptId = createNode(
      "concept",
      label,
      selectedPassage.text,
      source.id,
      "user",
      "open",
      [
        {
          id: "message-" + Date.now(),
          role: "user",
          text: selectedPassage.text,
          createdAt: Date.now(),
        },
      ],
      selectedPassage.text,
    );
    updateNode(conceptId, {
      scope: {
        projectId: "global",
        cwd: "",
        allowedRoots: [],
        mode: "comparison",
      },
      globalConceptId,
    });
    const now = Date.now();
    const nextGlobalConcepts = existingGlobal
      ? globalConcepts.map((concept) =>
          concept.id === existingGlobal.id
            ? {
                ...concept,
                updatedAt: now,
                instances: [
                  ...concept.instances.filter((instance) => instance.nodeId !== source.id),
                  { projectId: source.scope.projectId, nodeId: source.id, excerpt: selectedPassage.text },
                ],
              }
            : concept,
        )
      : [
          ...globalConcepts,
          {
            id: globalConceptId,
            label,
            aliases: [],
            createdAt: now,
            updatedAt: now,
            instances: [{ projectId: source.scope.projectId, nodeId: source.id, excerpt: selectedPassage.text }],
          },
        ];
    saveGlobalConcepts(nextGlobalConcepts);
    setSelectedPassage(null);
    notify("已沉淀为概念候选");
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = composer.trim();
    if (!text || busy) return;
    setLastPrompt(text);
    setComposer("");
    const parentId = selected.id === emptyNode.id ? null : selected.id;
    const questionMessage: ConversationMessage = {
      id: "message-" + Date.now(),
      role: "user",
      text,
      createdAt: Date.now(),
    };
    const questionId = parentId
      ? selected.id
      : createNode("root", compactTitle(text), text, null, "user", "working", [
          questionMessage,
        ]);
    if (parentId)
      appendMessage(questionId, questionMessage, {
        status: "working",
        body: text,
        excerpt: text.slice(0, 100),
      });
    setBusy(true);
    setRuntimeStatus("connecting");
    const agentPrompt = buildCodexPrompt(text, selected.scope ?? workspace.scope, path);
    try {
      const isTauri = Boolean((window as TauriWindow).__TAURI_INTERNALS__);
      const payload = isTauri
        ? await invokeTauri<{
            answer?: string;
            threadId?: string;
            turnId?: string;
            evidence?: Array<{ kind?: string; title?: string; body?: string }>;
            recovered?: boolean;
          }>("codex_turn", {
            threadId: workspace.activeThreadId || selected.threadId || "",
            prompt: agentPrompt,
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
                parentNodeId: parentId,
                prompt: agentPrompt,
                cwd: workspace.cwd,
              }),
            });
            if (!response.ok) throw new Error("Codex bridge unavailable");
            return response.json() as Promise<{
              answer?: string;
              threadId?: string;
              turnId?: string;
              evidence?: Array<{ kind?: string; title?: string; body?: string }>;
              recovered?: boolean;
            }>;
          })();
      const answerPayload = payload as {
        answer?: string;
        threadId?: string;
        turnId?: string;
        evidence?: Array<{ kind?: string; title?: string; body?: string }>;
        recovered?: boolean;
      };
      const answerText = answerPayload.answer ?? "Codex 返回了空回答。";
      const runtimeFailure = answerPayload.evidence?.some((item) =>
        (item.body ?? "").toLowerCase().includes("runtime provisioning service is unavailable"),
      );
      setRuntimeWarning(
        runtimeFailure
          ? "Codex 已返回回答，但本机 shell runtime 暂不可用。命令证据已保留，命令本身没有成功执行。"
          : null,
      );
      if (answerPayload.recovered) {
        notify("Codex 原 thread 已被其它 writer 占用，已为当前节点新建执行 thread");
      }
      appendMessage(
        questionId,
        {
          id: "message-" + (payload.turnId ?? Date.now()),
          role: "assistant",
          text: answerText,
          turnId: answerPayload.turnId,
          createdAt: Date.now(),
        },
        {
          status: "answered",
          body: answerText,
          excerpt: answerText.slice(0, 100),
          threadId: answerPayload.threadId ?? workspace.activeThreadId,
          turnId: answerPayload.turnId,
        },
      );
      const labels = extractConceptLabels(answerText);
      if (labels.length) {
        setWorkspace((current) => {
          const existing = new Set((current.conceptCandidates ?? []).map((candidate) => candidate.label.toLowerCase()));
          const additions = labels
            .filter((label) => !existing.has(label.toLowerCase()))
            .map((label) => {
              const knownConcept = globalConcepts.find(
                (concept) =>
                  concept.label.toLowerCase() === label.toLowerCase() ||
                  concept.aliases.some((alias) => alias.toLowerCase() === label.toLowerCase()),
              );
              return {
                id: "candidate-" + Date.now() + "-" + label,
                label,
                excerpt: knownConcept
                  ? `可能关联全局概念 ${knownConcept.label}`
                  : `从“${answerText.slice(0, 120)}”中识别`,
                sourceNodeId: questionId,
                projectId: current.projectId,
                createdAt: Date.now(),
                state: "candidate" as const,
                globalConceptId: knownConcept?.id,
              };
            });
          return additions.length ? { ...current, conceptCandidates: [...(current.conceptCandidates ?? []), ...additions] } : current;
        });
      }
      if (answerPayload.evidence?.length) {
        answerPayload.evidence.slice(0, 6).forEach((item) => {
          const title = item.title?.trim() || (item.kind === "file" ? "文件变更" : "Codex 命令");
          const body = item.body?.trim() || "Codex 已完成这项工作";
          createNode(
            "evidence",
            title.slice(0, 72),
            body,
            questionId,
            "codex",
            "answered",
            [{ id: makeId("message"), role: "tool", text: body, createdAt: Date.now() }],
          );
        });
        setSelectedId(questionId);
        setWorkspace((current) => ({ ...current, activeNodeId: questionId }));
      }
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
        let parentId: string | null =
          selected.id === emptyNode.id ? null : selected.id;
        const importedNodes: ConversationNode[] = [];
        const importedEdges: ConversationEdge[] = [];
        imported.turns.forEach((turn) => {
          const questionId = "import-q-" + turn.id;
          const answerId = "import-a-" + turn.id;
          const depth =
            (parentId ? (getNode(workspace.nodes, parentId)?.depth ?? 0) : -1) +
            1;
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
            messages: [
              {
                id: "message-" + questionId,
                role: "user",
                text: turn.question,
                createdAt: Date.now(),
              },
            ],
            scope: workspace.scope ?? {
              projectId: workspace.projectId,
              cwd: workspace.cwd,
              allowedRoots: workspace.cwd ? [workspace.cwd] : [],
              mode: "workspace",
            },
          });
          if (parentId)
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
            messages: [
              {
                id: "message-" + answerId,
                role: "assistant",
                text: turn.answer,
                createdAt: Date.now(),
              },
            ],
            scope: workspace.scope ?? {
              projectId: workspace.projectId,
              cwd: workspace.cwd,
              allowedRoots: workspace.cwd ? [workspace.cwd] : [],
              mode: "workspace",
            },
          });
          importedEdges.push({
            id: "edge-" + answerId,
            source: questionId,
            target: answerId,
            label: "answer",
          });
          parentId = answerId;
        });
        const importedActiveId = parentId ?? selected.id;
        setWorkspace((current) => ({
          ...current,
          nodes: current.nodes.concat(importedNodes),
          edges: current.edges.concat(importedEdges),
          activeNodeId: importedActiveId,
        }));
        setSelectedId(importedActiveId);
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
  const globalSearchResults = searchQuery.trim()
    ? globalConcepts
        .filter((concept) =>
          [concept.label, ...concept.aliases]
            .join(" ")
            .toLowerCase()
            .includes(searchQuery.trim().toLowerCase()),
        )
        .slice(0, 4)
    : [];
  const openGlobalConcept = (concept: GlobalConcept) => {
    const currentNode = workspace.nodes.find(
      (node) => node.globalConceptId === concept.id,
    );
    if (currentNode) {
      selectNode(currentNode.id);
      setSearchQuery("");
      return;
    }
    const instance = concept.instances.find((item) =>
      conversations.some(
        (conversation) =>
          conversation.projectId === item.projectId &&
          conversation.workspace.nodes.some((node) => node.id === item.nodeId),
      ),
    );
    if (!instance) {
      notify(`全局概念 ${concept.label} 还没有可打开的项目实例`);
      return;
    }
    const conversation = conversations.find(
      (item) =>
        item.projectId === instance.projectId &&
        item.workspace.nodes.some((node) => node.id === instance.nodeId),
    );
    if (conversation) {
      setWorkspace(conversation.workspace);
      setSelectedId(instance.nodeId);
      setSearchQuery("");
      setRuntimeStatus("offline");
    }
  };
  const currentScope = selected.scope ?? workspace.scope;
  const scopeFolder = currentScope?.cwd || workspace.cwd || "未选择工作目录";
  const scopeModeLabel = currentScope?.mode === "read-only"
    ? "只读"
    : currentScope?.mode === "comparison"
      ? `比较${(currentScope.projectIds?.length ?? 0) > 1 ? ` · ${currentScope.projectIds?.length} 项目` : ""}`
      : "工作区";
  const selectedGlobalConcept = selected.globalConceptId
    ? globalConcepts.find((concept) => concept.id === selected.globalConceptId)
    : undefined;

  return (
    <div className="mycelium-app" onContextMenu={(event) => event.preventDefault()}>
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
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 size={16} aria-hidden="true" />
        </button>
      </header>
      <aside className="session-sidebar" aria-label="会话导航">
        <div className="sidebar-view-tabs">
          <button
            type="button"
            className={sidebarView === "projects" ? "is-active" : ""}
            onClick={() => setSidebarView("projects")}
          >
            项目
          </button>
          <button
            type="button"
            className={sidebarView === "recent" ? "is-active" : ""}
            onClick={() => setSidebarView("recent")}
          >
            最近
          </button>
        </div>
        {sidebarView === "projects" ? (
          <div className="sidebar-scroll project-view">
            {projects.map((project) => {
              return (
                <div className="project-section" key={project.id}>
                  <div
                    className={
                      workspace.projectId === project.id
                        ? "project-nav-row is-active"
                        : "project-nav-row"
                    }
                  >
                    <button
                      type="button"
                      className="project-name"
                      onClick={() => chooseProject(project)}
                    >
                      <Terminal size={14} aria-hidden="true" />
                      <span>{project.title}</span>
                    </button>
                    <button
                      type="button"
                      className="project-new"
                      onClick={() => newConversation(project)}
                      aria-label="在项目中创建图"
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              className="add-project-row"
              onClick={pickWorkspace}
            >
              <FolderOpen size={15} aria-hidden="true" />
              <span>添加项目</span>
              <Plus size={13} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            className="sidebar-scroll recent-view"
            ref={recentScrollRef}
            onScroll={(event) => {
              const element = event.currentTarget;
              if (
                element.scrollTop + element.clientHeight >=
                element.scrollHeight - 36
              )
                setRecentLimit((current) =>
                  Math.min(current + 12, conversations.length),
                );
            }}
          >
            {conversations
              .slice()
              .sort((a, b) => b.updatedAt - a.updatedAt)
              .slice(0, recentLimit)
              .map((conversation) => (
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
                  <span>
                    <strong>{conversation.title}</strong>
                    <small>{conversation.workspace.title}</small>
                  </span>
                </button>
              ))}
          </div>
        )}
      </aside>{" "}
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
        {searchResults.length || globalSearchResults.length ? (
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
            {globalSearchResults.map((concept) => (
              <button
                type="button"
                key={concept.id}
                onClick={() => openGlobalConcept(concept)}
              >
                <span className="search-kind kind-global">GLOBAL</span>
                <span>
                  <strong>{concept.label}</strong>
                  <small>{concept.instances.length} 个项目实例</small>
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <div className={["conversation-body", workspaceView === "graph" ? "is-graph-first" : "", inspectorOpen ? "is-inspector-open" : ""].join(" ")}>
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
              {workspace.nodes.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-orbit">
                    <FolderOpen size={28} aria-hidden="true" />
                  </div>
                  <h2>选择一个项目开始</h2>
                  <button type="button" onClick={pickWorkspace}>
                    <FolderOpen size={14} aria-hidden="true" /> 选择项目目录
                  </button>
                </div>
              ) : (
                (selected.messages ?? []).map((message) => (
                  <motion.article
                    className={"message-card message-" + message.role}
                    key={message.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18 }}
                  >
                    <div className="message-meta">
                      <span className="message-kind">
                        {message.role === "user"
                          ? "YOU"
                          : message.role === "assistant"
                            ? "CODEX"
                            : "TOOL"}
                      </span>
                    </div>
                    {message.role === "assistant" || message.role === "tool" ? (
                      <MarkdownMessage
                        text={message.text}
                        onMouseUp={(event) =>
                          handlePassageSelection(
                            event,
                            selected.id,
                            message.id,
                            message.role,
                          )
                        }
                      />
                    ) : (
                      <p>{message.text}</p>
                    )}
                    {message.role === "assistant" ? (
                      <div className="answer-actions">
                        <button
                          type="button"
                          onClick={() => void forkFromAnswer(selected)}
                        >
                          <GitBranch size={13} aria-hidden="true" /> 引出分支
                        </button>
                      </div>
                    ) : null}
                  </motion.article>
                ))
              )}
              {pendingApproval ? (
                <div className="approval-card" role="alert">
                  <div className="approval-card-heading"><AlertCircle size={16} aria-hidden="true" /><strong>Codex 等待授权</strong><span>{pendingApproval.kind === "fileChange" ? "文件变更" : pendingApproval.kind === "userInput" ? "工具输入" : "命令执行"}</span></div>
                  {pendingApproval.command ? <code>{pendingApproval.command}</code> : null}
                  {pendingApproval.reason ? <p>{pendingApproval.reason}</p> : null}
                  <div className="approval-card-actions">
                    <button type="button" className="approval-decline" onClick={() => void decideApproval("decline")}>拒绝</button>
                    <button type="button" className="approval-accept-session" onClick={() => void decideApproval("acceptForSession")}>本次会话允许</button>
                    <button type="button" className="approval-accept" onClick={() => void decideApproval("accept")}>允许一次</button>
                  </div>
                </div>
              ) : null}
              {runtimeWarning ? (
                <div className="runtime-warning-card" role="status">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{runtimeWarning}</span>
                  <button type="button" onClick={() => { setComposer(lastPrompt); window.setTimeout(() => composerRef.current?.focus(), 0); }}>放回输入框</button>
                </div>
              ) : null}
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
            <div className="context-preview" aria-label="发送上下文">
              <div className="context-preview-main">
                <span className="context-chip" title={scopeFolder}><FolderOpen size={12} aria-hidden="true" /> {scopeFolder.split(/[\\/]/).filter(Boolean).pop() ?? scopeFolder}</span>
                <span className="context-chip"><Network size={12} aria-hidden="true" /> {path.length ? `${path.length} 层路径` : "根节点"}</span>
                <span className="context-chip context-mode">{scopeModeLabel}</span>
                {selected.threadId || workspace.activeThreadId ? <span className="context-chip context-thread"><span className="live-dot" /> thread</span> : null}
                {selected.selectedPassage ? <span className="context-chip context-passage" title={selected.selectedPassage}>选中文本</span> : null}
                {selectedGlobalConcept ? <span className="context-chip context-global" title={selectedGlobalConcept.label}><Network size={12} aria-hidden="true" /> {selectedGlobalConcept.instances.length} 项目关联</span> : null}
              </div>
              <button type="button" className="context-settings-button" onClick={() => setScopeOpen((current) => !current)} aria-expanded={scopeOpen}>
                <Settings2 size={13} aria-hidden="true" /> 范围
              </button>
            </div>
            {scopeOpen ? (
              <div className="scope-popover">
                <div className="scope-popover-heading"><strong>当前上下文</strong><span>{selected.title}</span></div>
                <code>{scopeFolder}</code>
                <div className="scope-mode-row">
                  {([["workspace", "工作区"], ["read-only", "只读"], ["comparison", "比较"]] as const).map(([mode, label]) => (
                    <button type="button" key={mode} className={currentScope?.mode === mode ? "is-active" : ""} onClick={() => updateSelectedScope(mode)}>{label}</button>
                  ))}
                </div>
                {projects.filter((project) => project.id !== workspace.projectId).length ? (
                  <div className="scope-related">
                    <span>关联另一个项目</span>
                    {projects.filter((project) => project.id !== workspace.projectId).slice(0, 3).map((project) => (
                      <button type="button" key={project.id} onClick={() => updateSelectedScope("comparison", project.id)}><Terminal size={12} aria-hidden="true" /> {project.title}</button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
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
                disabled={!workspace.projectId || busy || runtimeStatus === "connecting"}
              />
              <div className="composer-footer">
                <span>
                  <Terminal size={12} aria-hidden="true" /> Codex handles tools
                  and file changes
                </span>
                <button
                  type="submit"
                  disabled={!workspace.projectId || !composer.trim() || busy || runtimeStatus === "connecting"}
                >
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
                  className={workspaceView === "graph" ? "is-active" : ""}
                  onClick={() => setWorkspaceView("graph")}
                >
                  <Network size={14} aria-hidden="true" /> 图
                </button>
                <button
                  type="button"
                  className={workspaceView === "conversation" ? "is-active" : ""}
                  onClick={() => { setWorkspaceView("conversation"); setInspectorOpen(true); }}
                >
                  <MessageCircle size={14} aria-hidden="true" /> 对话
                </button>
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
            {conceptCandidates.length ? (
              <div className="concept-candidate-strip">
                <div className="candidate-strip-heading"><span><Sparkles size={12} aria-hidden="true" /> 新概念</span><small>{conceptCandidates.length} 个待整理</small></div>
                <div className="candidate-list">
                  {conceptCandidates.slice(0, 5).map((candidate) => (
                    <div className="candidate-chip" key={candidate.id}>
                      <button type="button" className="candidate-link" title={candidate.excerpt} onClick={() => linkConceptCandidate(candidate)}>{candidate.label}</button>
                      <button type="button" className="candidate-global" title="建立跨项目概念" onClick={() => linkConceptCandidate(candidate, true)}><Network size={11} aria-hidden="true" /></button>
                      <button type="button" className="candidate-dismiss" aria-label={`忽略 ${candidate.label}`} onClick={() => dismissConceptCandidate(candidate.id)}><X size={11} aria-hidden="true" /></button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="graph-canvas">
              {workspace.nodes.length === 0 ? (
                <div className="graph-empty">
                  <Network size={28} aria-hidden="true" />
                  <strong>从图的中心开始</strong>
                  <span>先创建根问题，后续回答和分支都会沿着图展开</span>
                  {workspace.projectId ? (
                    <button type="button" onClick={() => { setWorkspaceView("conversation"); setInspectorOpen(true); }}>
                      <Plus size={14} aria-hidden="true" /> 创建根问题
                    </button>
                  ) : null}
                </div>
              ) : graphView === "map" ? (
                <ReactFlow
                  key={workspace.nodes.length}
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={graphNodeTypes}
                  onNodesChange={onFlowNodesChange}
                  onEdgesChange={onFlowEdgesChange}
                  onNodeClick={(_, node) => selectNode(node.id)}
                  onNodeContextMenu={(event, node) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setNodeMenu({
                      nodeId: node.id,
                      x: Math.min(event.clientX, window.innerWidth - 238),
                      y: Math.min(event.clientY, window.innerHeight - 172),
                    });
                  }}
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
                {openBranches.length} open
              </span>
            </div>
          </aside>
        </div>
      </main>
      {selectedPassage ? (
        <div
          className="passage-action"
          style={{
            left: Math.min(selectedPassage.rect.left, window.innerWidth - 270),
            top: Math.max(12, selectedPassage.rect.bottom + 8),
          }}
        >
          <span>文本已选中</span>
          <button type="button" onClick={branchFromPassage}>
            <GitBranch size={13} aria-hidden="true" /> 引出分支
          </button>
          <button type="button" onClick={savePassageAsConcept}>
            <BookmarkCheck size={13} aria-hidden="true" /> 概念候选
          </button>
          <button
            type="button"
            aria-label="取消文本选择"
            onClick={() => setSelectedPassage(null)}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {settingsOpen ? (
        <div className="provider-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <section className="provider-panel" role="dialog" aria-modal="true" aria-label="Provider 设置">
            <header className="provider-panel-header">
              <div>
                <span className="eyebrow">AGENT HOST</span>
                <h2>Provider 与项目</h2>
                <p>管理可用 Agent、模型和当前工作区能力</p>
              </div>
              <button type="button" className="icon-button" aria-label="关闭设置" onClick={() => setSettingsOpen(false)}><X size={16} aria-hidden="true" /></button>
            </header>
            <div className="provider-panel-scroll">
              <div className="provider-section">
                <div className="provider-section-heading"><strong>Providers</strong><span>{runtimeStatus === "connected" ? "1 active" : "offline"}</span></div>
                <div className="provider-list">
                  {providerCatalog.map((provider) => {
                    const active = provider.id === "codex" && runtimeStatus === "connected";
                    return (
                      <div className={"provider-row " + (active ? "is-active" : "")} key={provider.id}>
                        <span className={"provider-mark provider-" + provider.id}>{provider.name.slice(0, 1)}</span>
                        <div className="provider-row-copy"><strong>{provider.name}</strong><small>{provider.id === "codex" ? (active ? "Codex app-server 已连接" : "Codex app-server") : provider.detail}</small></div>
                        <span className={"provider-state " + (active ? "is-active" : "")}>{active ? "已连接" : provider.status === "primary" ? "未连接" : "未接入"}</span>
                        {provider.id === "codex" ? <button type="button" className="provider-connect" onClick={() => void connectCodex()}>{active ? "刷新" : "连接"}</button> : null}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="provider-section">
                <div className="provider-section-heading"><strong>Codex model</strong><span>当前 thread</span></div>
                <select className="model-select" value={selectedModel} onChange={(event) => { setSelectedModel(event.target.value); localStorage.setItem("mycelium.model.v1", event.target.value); }}>
                  <option value="auto">自动 · 由 Codex 配置决定</option>
                  <option value="sub2api/gpt-6.3-astra">GPT-6.3 Astra · sub2api</option>
                  <option value="sub2api/gpt-6.2-astra">GPT-6.2 Astra · sub2api</option>
                </select>
                <small className="provider-note">新 thread 会使用这里的模型偏好，恢复已有 thread 时沿用 Codex thread 配置。</small>
              </div>
              <div className="provider-section">
                <div className="provider-section-heading"><strong>当前项目</strong><span>{activeProject?.title ?? "未选择"}</span></div>
                <div className="project-context-card">
                  <div><FolderOpen size={15} aria-hidden="true" /><span>{workspace.cwd || "选择一个项目目录开始"}</span></div>
                  <div className="capability-row"><span>workspace</span><span>tools</span><span>approval</span><span>{currentScope?.mode ?? "workspace"}</span></div>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : null}
      {nodeMenu ? (
        <div className="node-context-menu" style={{ left: nodeMenu.x, top: nodeMenu.y }} onMouseDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
          <button type="button" onClick={() => { selectNode(nodeMenu.nodeId); setNodeMenu(null); }}><MessageCircle size={13} aria-hidden="true" /> 打开节点</button>
          <button type="button" onClick={() => openRenameNode(nodeMenu.nodeId)}><Pencil size={13} aria-hidden="true" /> 重命名</button>
          <div className="node-context-separator" />
          <button type="button" className="is-danger" onClick={() => { setDeleteNodeId(nodeMenu.nodeId); setNodeMenu(null); }}><Trash2 size={13} aria-hidden="true" /> 删除节点及其分支</button>
        </div>
      ) : null}
      {renameNodeId ? (
        <div className="node-dialog-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setRenameNodeId(null); }}>
          <section className="node-dialog" role="dialog" aria-modal="true">
            <span className="eyebrow">NODE LABEL</span>
            <h3>重命名节点</h3>
            <input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") commitRenameNode(); if (event.key === "Escape") setRenameNodeId(null); }} />
            <div className="node-dialog-actions"><button type="button" onClick={() => setRenameNodeId(null)}>取消</button><button type="button" className="is-primary" onClick={commitRenameNode}>保存</button></div>
          </section>
        </div>
      ) : null}
      {deleteNodeId ? (
        <div className="node-dialog-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteNodeId(null); }}>
          <section className="node-dialog danger" role="alertdialog" aria-modal="true">
            <span className="eyebrow">DELETE NODE</span>
            <h3>删除节点及其分支？</h3>
            <p>该节点下面的所有学习分支、边和当前会话关系都会被删除。</p>
            <div className="node-dialog-actions"><button type="button" onClick={() => setDeleteNodeId(null)}>取消</button><button type="button" className="is-danger" onClick={() => deleteNode(deleteNodeId)}>删除</button></div>
          </section>
        </div>
      ) : null}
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
