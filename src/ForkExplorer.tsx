import {
  useCallback,
  useMemo,
  useState,
  useEffect,
  type FormEvent,
  type ReactNode,
} from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  CircleHelp,
  Clipboard,
  Code2,
  Command,
  Copy,
  ExternalLink,
  FileCode2,
  GitBranch,
  History,
  Layers3,
  MessageCircleQuestion,
  Network,
  PanelLeft,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Target,
  Terminal,
  TreePine,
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
import "./fork-explorer.css";

type ForkKind = "root" | "answer" | "question" | "concept" | "task";

type ForkNodeData = {
  kind: ForkKind;
  title: string;
  excerpt: string;
  status: string;
  depth: number;
  branchCount: number;
  mastered: boolean;
  parentId?: string;
  provider?: string;
  selected?: boolean;
  mainline?: boolean;
};

type ForkNode = Node<ForkNodeData, "fork">;

type ForkDetail = {
  role: string;
  body: string;
  terms: string[];
  next: string[];
  source: string;
};

const forkNodes: ForkNode[] = [
  {
    id: "root",
    type: "fork",
    position: { x: 470, y: 34 },
    data: {
      kind: "root",
      title: "CoreAgentClient 是做什么的？",
      excerpt: "从一个代码对象开始理解 BackDesk",
      status: "主线问题",
      depth: 0,
      branchCount: 3,
      mastered: false,
      mainline: true,
    },
  },
  {
    id: "answer-main",
    type: "fork",
    position: { x: 78, y: 214 },
    data: {
      kind: "answer",
      title: "它负责连接、状态和重连",
      excerpt: "CoreAgentClient 位于桌面会话与 UI 之间",
      status: "已捕获回答",
      depth: 1,
      branchCount: 0,
      mastered: false,
      parentId: "root",
      provider: "ChatGPT Desktop",
      mainline: true,
    },
  },
  {
    id: "q-lifecycle",
    type: "fork",
    position: { x: 390, y: 214 },
    data: {
      kind: "question",
      title: "它的生命周期怎么走？",
      excerpt: "创建、就绪、复用、失效和回收",
      status: "待继续",
      depth: 1,
      branchCount: 2,
      mastered: false,
      parentId: "root",
    },
  },
  {
    id: "q-concurrency",
    type: "fork",
    position: { x: 702, y: 214 },
    data: {
      kind: "question",
      title: "它和哪些线程交互？",
      excerpt: "线程、锁、消息和调度边界",
      status: "未开始",
      depth: 1,
      branchCount: 0,
      mastered: false,
      parentId: "root",
    },
  },
  {
    id: "answer-lifecycle",
    type: "fork",
    position: { x: 390, y: 402 },
    data: {
      kind: "answer",
      title: "生命周期由 Manager 协调",
      excerpt: "Start → Ready → Reconnect → Stop",
      status: "已捕获回答",
      depth: 2,
      branchCount: 1,
      mastered: false,
      parentId: "q-lifecycle",
      provider: "Codex",
    },
  },
  {
    id: "q-reconnect",
    type: "fork",
    position: { x: 702, y: 402 },
    data: {
      kind: "question",
      title: "断线后谁恢复状态？",
      excerpt: "这个结论还缺少测试证据",
      status: "开放问题",
      depth: 2,
      branchCount: 0,
      mastered: false,
      parentId: "q-lifecycle",
    },
  },
  {
    id: "concept-state",
    type: "fork",
    position: { x: 390, y: 590 },
    data: {
      kind: "concept",
      title: "连接状态机",
      excerpt: "connecting → ready → stale → reconnect",
      status: "概念候选",
      depth: 3,
      branchCount: 0,
      mastered: true,
      parentId: "answer-lifecycle",
    },
  },
  {
    id: "task-test",
    type: "fork",
    position: { x: 702, y: 590 },
    data: {
      kind: "task",
      title: "补一个断线恢复测试",
      excerpt: "验证 ReconnectAsync 是否恢复全部绑定",
      status: "验证任务",
      depth: 3,
      branchCount: 0,
      mastered: false,
      parentId: "q-reconnect",
    },
  },
];

const forkEdges: Edge[] = [
  ["root-main", "root", "answer-main", "主线"],
  ["root-life", "root", "q-lifecycle", "分叉"],
  ["root-concurrency", "root", "q-concurrency", "分叉"],
  ["life-answer", "q-lifecycle", "answer-lifecycle", "回答"],
  ["life-reconnect", "q-lifecycle", "q-reconnect", "分叉"],
  ["answer-concept", "answer-lifecycle", "concept-state", "沉淀"],
  ["reconnect-test", "q-reconnect", "task-test", "验证"],
].map(([id, source, target, label]) => ({
  id,
  source,
  target,
  label,
  type: "smoothstep",
  markerEnd: { type: MarkerType.ArrowClosed, color: "#546883" },
  style: { stroke: "#435670", strokeWidth: 1.25 },
  labelStyle: {
    fill: "#91a3bd",
    fontSize: 10,
    fontFamily: "IBM Plex Sans, sans-serif",
  },
  labelBgStyle: { fill: "#101a29", fillOpacity: 0.94 },
  labelBgPadding: [5, 3] as [number, number],
}));

const FORK_STORAGE_KEY = "mycelium.fork-explorer.v1";

function loadForkState(): { nodes: ForkNode[]; edges: Edge[] } {
  try {
    const saved = window.localStorage.getItem(FORK_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as {
        nodes?: ForkNode[];
        edges?: Edge[];
      };
      if (parsed.nodes?.length && parsed.edges?.length)
        return { nodes: parsed.nodes, edges: parsed.edges };
    }
  } catch {
    // Fall back to the fixture when local storage is unavailable or malformed.
  }
  return { nodes: forkNodes, edges: forkEdges };
}

const forkDetails: Record<string, ForkDetail> = {
  root: {
    role: "主线问题",
    body: "这是当前探索的根问题。所有后续回答和分叉都从这里向下生长，回顾时可以把它当作总览入口。",
    terms: ["CoreAgentClient", "代码锚点", "探索主线"],
    next: ["先看它负责什么", "追踪生命周期", "查找相关测试"],
    source: "用户问题 · BackDesk Runtime",
  },
  "answer-main": {
    role: "外部客户端回答",
    body: "回答指出 CoreAgentClient 负责连接宿主、读取运行状态，并把恢复动作暴露给上层。它暂时停留在理解摘要层，仍有两个分支没有展开。",
    terms: ["连接状态", "宿主边界", "重连路径"],
    next: ["从回答中的术语分叉", "标记已掌握", "查看代码证据"],
    source: "ChatGPT Desktop · 粘贴捕获",
  },
  "q-lifecycle": {
    role: "待回答问题",
    body: "主线回答里出现了生命周期管理这个新概念。当前分支要回答对象如何创建、就绪、复用、失效和回收，并把新出现的概念继续放回树中。",
    terms: ["创建", "就绪", "复用", "回收"],
    next: ["粘贴外部回答", "从回答再分叉", "返回主线"],
    source: "由主线回答创建",
  },
  "q-concurrency": {
    role: "待回答问题",
    body: "这是从根问题直接分出的并发方向。它和生命周期分支平行存在，尚未开始，不会污染当前主线。",
    terms: ["线程", "锁", "消息"],
    next: ["复制分支提示", "粘贴回答", "稍后处理"],
    source: "由主线回答创建",
  },
  "answer-lifecycle": {
    role: "外部客户端回答",
    body: "当前回答把生命周期压缩成 Start、Ready、Reconnect 和 Stop 四个阶段。它已经足够形成一个可复用的连接状态机概念，但断线恢复仍然需要独立验证。",
    terms: ["连接状态机", "SessionCoreAgentManager", "ReconnectAsync"],
    next: ["保存为概念", "追问恢复边界", "查看源码证据"],
    source: "Codex · 粘贴捕获",
  },
  "q-reconnect": {
    role: "开放问题",
    body: "这个问题专门保留不确定性。它不会因为上一层回答看起来完整就自动关闭，直到有测试、源码路径或运行观察支持。",
    terms: ["状态恢复", "测试证据", "异常路径"],
    next: ["复制验证提示", "创建测试任务", "标记稍后处理"],
    source: "从生命周期回答分叉",
  },
  "concept-state": {
    role: "已沉淀概念",
    body: "连接状态机是从回答中抽取的跨项目概念候选。它已经标记为已掌握，后续可以连接到其他项目中的 executor、session 或 worker 状态机。",
    terms: ["connecting", "ready", "stale", "reconnect"],
    next: ["查看其他项目实现", "添加证据", "回到生命周期分支"],
    source: "由生命周期回答沉淀",
  },
  "task-test": {
    role: "验证任务",
    body: "把开放问题变成一个可执行的下一步。任务节点不会伪装成回答，它只记录需要运行的测试或需要补齐的证据。",
    terms: ["ReconnectAsync", "桌面绑定", "断线模拟"],
    next: ["复制测试提示", "标记完成", "返回开放问题"],
    source: "由开放问题创建",
  },
};

const forkKindMeta: Record<ForkKind, { label: string; icon: LucideIcon }> = {
  root: { label: "ROOT", icon: Target },
  answer: { label: "ANSWER", icon: Sparkles },
  question: { label: "QUESTION", icon: CircleHelp },
  concept: { label: "CONCEPT", icon: BookmarkCheck },
  task: { label: "TASK", icon: Check },
};

function ForkNodeCard({ data }: NodeProps<ForkNode>) {
  const meta = forkKindMeta[data.kind];
  const Icon = meta.icon;
  return (
    <div
      className={[
        "fork-node",
        "fork-node-" + data.kind,
        data.selected ? "is-selected" : "",
        data.mastered ? "is-mastered" : "",
      ].join(" ")}
      role="button"
      tabIndex={0}
      aria-label={data.title + "，" + meta.label}
      aria-pressed={data.selected}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.currentTarget.click();
        }
      }}
    >
      <Handle type="target" position={Position.Top} className="fork-handle" />
      <div className="fork-node-topline">
        <span className="fork-node-kind">
          <Icon size={13} aria-hidden="true" /> {meta.label}
        </span>
        <span className="fork-depth">L{data.depth}</span>
      </div>
      <strong>{data.title}</strong>
      <p>{data.excerpt}</p>
      <div className="fork-node-footer">
        <span>{data.status}</span>
        {data.branchCount > 0 ? (
          <span className="fork-branch-count">
            <GitBranch size={11} aria-hidden="true" /> {data.branchCount}
          </span>
        ) : null}
        {data.mastered ? (
          <Check size={13} aria-label="已掌握" className="fork-mastered-icon" />
        ) : null}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="fork-handle"
      />
    </div>
  );
}

const forkNodeTypes = { fork: ForkNodeCard };

function ForkExplorer({ onOpenEvidence }: { onOpenEvidence: () => void }) {
  const [persistedState] = useState(loadForkState);
  const [nodes, setNodes, onNodesChange] = useNodesState<ForkNode>(
    persistedState.nodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(persistedState.edges);
  const [selectedNodeId, setSelectedNodeId] = useState("q-lifecycle");
  const [view, setView] = useState<"map" | "outline">("map");
  const [composerMode, setComposerMode] = useState<"fork" | "capture">("fork");
  const [composerText, setComposerText] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    try {
      window.localStorage.setItem(
        FORK_STORAGE_KEY,
        JSON.stringify({ version: 1, nodes, edges, updatedAt: Date.now() }),
      );
    } catch {
      // The in-memory graph remains usable when storage is unavailable.
    }
  }, [edges, nodes]);

  const selectedNode =
    nodes.find((node) => node.id === selectedNodeId) ?? nodes[0];
  const selectedDetail = forkDetails[selectedNode.id] ?? forkDetails.root;
  const unresolved = nodes.filter(
    (node) =>
      !node.data.mastered &&
      (node.data.kind === "question" || node.data.kind === "task"),
  );
  const mastered = nodes.filter((node) => node.data.mastered).length;
  const questionCount = nodes.filter(
    (node) => node.data.kind === "question",
  ).length;
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return nodes.slice(0, 8);
    return nodes
      .filter((node) =>
        (node.data.title + " " + node.data.excerpt)
          .toLowerCase()
          .includes(query),
      )
      .slice(0, 8);
  }, [nodes, searchQuery]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const selectNode = useCallback(
    (id: string) => {
      setSelectedNodeId(id);
      setInspectorOpen(true);
      setNodes((current) =>
        current.map((node) => ({
          ...node,
          data: { ...node.data, selected: node.id === id },
        })),
      );
    },
    [setNodes],
  );

  const pathToSelected = useMemo(() => {
    const path: ForkNode[] = [];
    let current: ForkNode | undefined = selectedNode;
    while (current) {
      path.unshift(current);
      current = current.data.parentId
        ? nodes.find((node) => node.id === current?.data.parentId)
        : undefined;
    }
    return path;
  }, [nodes, selectedNode]);

  const createChild = useCallback(
    (
      kind: ForkKind,
      title: string,
      excerpt: string,
      status: string,
      provider?: string,
    ) => {
      const parent = selectedNode;
      const siblingCount = nodes.filter(
        (node) => node.data.parentId === parent.id,
      ).length;
      const id = "fork-" + Date.now();
      const newNode: ForkNode = {
        id,
        type: "fork",
        position: {
          x: parent.position.x + (siblingCount - 1) * 250,
          y: parent.position.y + 190,
        },
        data: {
          kind,
          title,
          excerpt,
          status,
          depth: parent.data.depth + 1,
          branchCount: 0,
          mastered: false,
          parentId: parent.id,
          provider,
        },
      };
      setNodes((current) =>
        [
          ...current.map((node) =>
            node.id === parent.id
              ? {
                  ...node,
                  data: {
                    ...node.data,
                    branchCount: node.data.branchCount + 1,
                  },
                }
              : node,
          ),
          newNode,
        ].map((node) => ({
          ...node,
          data: { ...node.data, selected: node.id === id },
        })),
      );
      setEdges((current) => [
        ...current,
        {
          id: "edge-" + id,
          source: parent.id,
          target: id,
          label: kind === "answer" ? "回答" : "分叉",
          type: "smoothstep",
          markerEnd: { type: MarkerType.ArrowClosed, color: "#546883" },
          style: { stroke: "#435670", strokeWidth: 1.25 },
          labelStyle: {
            fill: "#91a3bd",
            fontSize: 10,
            fontFamily: "IBM Plex Sans, sans-serif",
          },
          labelBgStyle: { fill: "#101a29", fillOpacity: 0.94 },
          labelBgPadding: [5, 3] as [number, number],
        },
      ]);

      setSelectedNodeId(id);
      return id;
    },
    [nodes, selectedNode, setEdges, setNodes],
  );

  const handleComposerSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = composerText.trim();
    if (!text) return;
    if (composerMode === "capture") {
      createChild(
        "answer",
        "回答 · " + text.slice(0, 28),
        text.slice(0, 96),
        "已捕获回答",
        "外部客户端",
      );
      showToast("回答已保存为当前节点的子节点");
    } else {
      createChild(
        "question",
        text.slice(0, 42),
        "新分支 · 等待外部客户端回答",
        "待回答",
      );
      showToast("分支已创建，可复制提示到 ChatGPT 或 Codex");
    }
    setComposerText("");
  };

  const copyBranchPrompt = async () => {
    const prompt = [
      "你正在继续一个多级探索分支。",
      "主线：" + (pathToSelected[0]?.data.title ?? ""),
      "当前路径：" + pathToSelected.map((node) => node.data.title).join(" → "),
      "当前问题：" + selectedNode.data.title,
      "已知上下文摘要：" + selectedNode.data.excerpt,
      "仍未解决的问题：" +
        unresolved
          .slice(0, 3)
          .map((node) => node.data.title)
          .join("；"),
      "请只回答当前问题，并列出新概念、证据定位和可以继续分叉的后续问题。",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(prompt);
      showToast("分支提示已复制到剪贴板");
    } catch {
      showToast("复制失败，请使用右侧文本框手动复制");
    }
  };

  const markMastered = () => {
    setNodes((current) =>
      current.map((node) =>
        node.id === selectedNode.id
          ? { ...node, data: { ...node.data, mastered: !node.data.mastered } }
          : node,
      ),
    );
    showToast(selectedNode.data.mastered ? "已取消掌握标记" : "已标记为掌握");
  };

  const renderOutlineNode = (node: ForkNode, level = 0): ReactNode => {
    const children = nodes.filter(
      (candidate) => candidate.data.parentId === node.id,
    );
    const meta = forkKindMeta[node.data.kind];
    const Icon = meta.icon;
    return (
      <div className="outline-branch" key={node.id}>
        <button
          type="button"
          className={[
            "outline-row",
            node.id === selectedNode.id ? "is-selected" : "",
          ].join(" ")}
          style={{ paddingLeft: 16 + level * 24 }}
          onClick={() => selectNode(node.id)}
        >
          <span className="outline-line" />
          <span className="outline-icon">
            <Icon size={13} aria-hidden="true" />
          </span>
          <span className="outline-copy">
            <strong>{node.data.title}</strong>
            <small>
              {node.data.status} · L{node.data.depth}
            </small>
          </span>
          {node.data.mastered ? (
            <Check size={14} className="outline-check" aria-label="已掌握" />
          ) : null}
        </button>
        {children.map((child) => renderOutlineNode(child, level + 1))}
      </div>
    );
  };

  return (
    <div
      className={[
        "fork-shell",
        sidebarCollapsed ? "fork-sidebar-collapsed" : "",
        inspectorOpen ? "fork-inspector-open" : "",
      ].join(" ")}
    >
      <header className="fork-topbar">
        <div className="fork-brand">
          <span className="fork-brand-mark">
            <span />
            <span />
            <span />
          </span>
          <div>
            <strong>mycelium</strong>
            <small>fork explorer</small>
          </div>
        </div>
        <div className="fork-workspace-pill">
          <span className="workspace-dot" /> CoreAgentClient 学习{" "}
          <ChevronDown size={14} aria-hidden="true" />
        </div>
        <div className="fork-top-spacer" />
        <div className="fork-provider">
          <span className="provider-dot" /> external client mode
        </div>
        <button
          type="button"
          className="fork-toolbar-button"
          onClick={copyBranchPrompt}
        >
          <Copy size={14} aria-hidden="true" /> Copy branch prompt
        </button>
        <button
          type="button"
          className="fork-icon-button"
          aria-label="打开设置"
          onClick={() => showToast("设置将在集成阶段开放")}
        >
          <Settings2 size={16} aria-hidden="true" />
        </button>
      </header>

      <aside className="fork-sidebar" aria-label="探索导航">
        <div className="fork-sidebar-header">
          <button type="button" className="fork-project-button">
            <span className="fork-project-icon">
              <Terminal size={16} aria-hidden="true" />
            </span>
            <span>
              <strong>BackDesk</strong>
              <small>agent-backend</small>
            </span>
          </button>
          <button
            type="button"
            className="fork-icon-button"
            aria-label="收起侧栏"
            onClick={() => setSidebarCollapsed(true)}
          >
            <PanelLeft size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="fork-side-label">EXPLORATION</div>
        <nav className="fork-nav">
          <button type="button" className="is-active">
            <Network size={16} aria-hidden="true" /> Fork map <span>8</span>
          </button>
          <button type="button" onClick={() => setView("outline")}>
            <TreePine size={16} aria-hidden="true" /> Outline <span>⌘ 2</span>
          </button>
          <button type="button" onClick={() => setSearchOpen(true)}>
            <Search size={16} aria-hidden="true" /> Search <span>⌘ F</span>
          </button>
          <button
            type="button"
            onClick={() => showToast("历史快照将在本地持久化阶段开放")}
          >
            <History size={16} aria-hidden="true" /> Snapshots
          </button>
        </nav>
        <div className="fork-side-label">BRANCH INVENTORY</div>
        <div className="fork-inventory">
          <div>
            <strong>{questionCount}</strong>
            <span>questions</span>
          </div>
          <div>
            <strong>{unresolved.length}</strong>
            <span>open</span>
          </div>
          <div>
            <strong>{mastered}</strong>
            <span>mastered</span>
          </div>
        </div>
        <div className="fork-side-label unresolved-label">
          UNRESOLVED <span>{unresolved.length}</span>
        </div>
        <div className="fork-unresolved-list">
          {unresolved.slice(0, 4).map((node) => (
            <button
              type="button"
              key={node.id}
              onClick={() => selectNode(node.id)}
            >
              <CircleHelp size={13} aria-hidden="true" />
              <span>{node.data.title}</span>
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="fork-sidebar-bottom">
          <div className="fork-integration-card">
            <div>
              <GitBranch size={14} aria-hidden="true" />
              <span>EXTERNAL CLIENTS</span>
              <span className="integration-live">READY</span>
            </div>
            <p>复制分支提示到 ChatGPT 或 Codex，再把回答粘回当前节点。</p>
          </div>
          <button
            type="button"
            className="fork-settings-row"
            onClick={() => showToast("当前状态只保存在浏览器内存中")}
          >
            <Bookmark size={14} aria-hidden="true" /> Local snapshot{" "}
            <span>LIVE</span>
          </button>
        </div>
      </aside>

      <main className="fork-main" id="main-content">
        <div className="fork-breadcrumb">
          <span>BackDesk</span>
          <ArrowRight size={12} aria-hidden="true" />
          <span>Exploration</span>
          <ArrowRight size={12} aria-hidden="true" />
          <strong>{selectedNode.data.title}</strong>
        </div>
        <div className="fork-main-toolbar">
          <div className="fork-mode-tabs" role="tablist" aria-label="探索视图">
            <button
              type="button"
              className={view === "map" ? "is-active" : ""}
              onClick={() => setView("map")}
              role="tab"
              aria-selected={view === "map"}
            >
              <Network size={14} aria-hidden="true" /> Map
            </button>
            <button
              type="button"
              className={view === "outline" ? "is-active" : ""}
              onClick={() => setView("outline")}
              role="tab"
              aria-selected={view === "outline"}
            >
              <TreePine size={14} aria-hidden="true" /> Outline
            </button>
          </div>
          <div className="fork-toolbar-meta">
            <span>
              <span className="live-dot" /> autosave ready
            </span>
            <span>depth {selectedNode.data.depth}</span>
            <span>{nodes.length} nodes</span>
          </div>
          <button
            type="button"
            className="fork-toolbar-button fork-inspect-trigger"
            onClick={() => setInspectorOpen(true)}
          >
            <Target size={14} aria-hidden="true" /> Inspect
          </button>
        </div>
        <section className="fork-canvas-panel" aria-label="对话分叉图">
          {view === "map" ? (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={forkNodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_, node) => selectNode(node.id)}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              nodesConnectable={false}
              minZoom={0.5}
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
            <div className="fork-outline-view">
              <div className="outline-header">
                <div>
                  <span className="fork-eyebrow">THREAD OUTLINE</span>
                  <h2>从主线回顾所有分叉</h2>
                </div>
                <span>
                  {nodes.length} nodes · {unresolved.length} open
                </span>
              </div>
              {renderOutlineNode(
                nodes.find((node) => node.id === "root") ?? nodes[0],
              )}
            </div>
          )}
          <div className="fork-canvas-footer">
            <span>
              <span className="live-dot" /> current exploration
            </span>
            <span>
              Drag to arrange · click a node to inspect · keep the parent path
              visible
            </span>
          </div>
        </section>
      </main>

      <aside className="fork-inspector" aria-label="分支详情">
        <div className="fork-inspector-header">
          <div>
            <span className="fork-eyebrow">FORK INSPECTOR</span>
            <div className="fork-inspector-title">
              <span
                className={[
                  "fork-inspector-icon",
                  "kind-" + selectedNode.data.kind,
                ].join(" ")}
              >
                <Code2 size={16} aria-hidden="true" />
              </span>
              <div>
                <h2>{selectedNode.data.title}</h2>
                <p>
                  {selectedDetail.role} · level {selectedNode.data.depth}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="fork-icon-button"
            aria-label="关闭分支详情"
            onClick={() => setInspectorOpen(false)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="fork-inspector-scroll">
          <div className="fork-path">
            <span className="fork-eyebrow">PARENT PATH</span>
            <div>
              {pathToSelected.map((node, index) => (
                <button
                  type="button"
                  key={node.id}
                  onClick={() => selectNode(node.id)}
                >
                  {node.data.title}
                  {index < pathToSelected.length - 1 ? (
                    <ArrowRight size={11} aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
          <div className="fork-status-row">
            <span className="fork-status-pill">
              <Check size={12} aria-hidden="true" /> {selectedNode.data.status}
            </span>
            <span className="fork-provider-label">
              {selectedNode.data.provider ?? "Mycelium node"}
            </span>
          </div>
          <p className="fork-detail-body">{selectedDetail.body}</p>
          <div className="fork-detail-section">
            <div className="fork-detail-label">RELATED CONCEPTS</div>
            <div className="fork-term-list">
              {selectedDetail.terms.map((term) => (
                <button
                  type="button"
                  key={term}
                  onClick={() => {
                    setComposerText("请解释「" + term + "」与当前问题的关系");
                    setComposerMode("fork");
                  }}
                >
                  {term}
                  <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div className="fork-detail-section">
            <div className="fork-detail-label">NEXT ACTIONS</div>
            <div className="fork-next-actions">
              {selectedDetail.next.map((next) => (
                <button
                  type="button"
                  key={next}
                  onClick={() => {
                    if (next.includes("复制")) void copyBranchPrompt();
                    else if (next.includes("掌握")) markMastered();
                    else if (next.includes("证据")) onOpenEvidence();
                    else if (next.includes("返回主线")) selectNode("root");
                    else showToast(next);
                  }}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>{next}</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div className="fork-detail-section">
            <div className="fork-detail-label">SOURCE</div>
            <div className="fork-source-card">
              <ExternalLink size={14} aria-hidden="true" />
              <span>{selectedDetail.source}</span>
              <button
                type="button"
                onClick={() => showToast("来源信息将在导入适配器中保留")}
              >
                details
              </button>
            </div>
          </div>
          <div className="fork-inspector-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setComposerMode("fork");
                setComposerText("");
                showToast("准备从当前节点创建分叉");
              }}
            >
              <GitBranch size={14} aria-hidden="true" /> 从这里分叉
            </button>
            <button type="button" className="secondary" onClick={markMastered}>
              {selectedNode.data.mastered ? (
                <BookmarkCheck size={14} aria-hidden="true" />
              ) : (
                <Bookmark size={14} aria-hidden="true" />
              )}{" "}
              {selectedNode.data.mastered ? "取消掌握" : "标记已掌握"}
            </button>
          </div>
        </div>
        <form className="fork-composer" onSubmit={handleComposerSubmit}>
          <div className="fork-composer-top">
            <div className="fork-composer-tabs">
              <button
                type="button"
                className={composerMode === "fork" ? "is-active" : ""}
                onClick={() => setComposerMode("fork")}
              >
                <GitBranch size={13} aria-hidden="true" /> New fork
              </button>
              <button
                type="button"
                className={composerMode === "capture" ? "is-active" : ""}
                onClick={() => setComposerMode("capture")}
              >
                <Clipboard size={13} aria-hidden="true" /> Paste answer
              </button>
            </div>
            <span>
              {composerMode === "fork" ? "external client" : "capture node"}
            </span>
          </div>
          <textarea
            value={composerText}
            onChange={(event) => setComposerText(event.target.value)}
            placeholder={
              composerMode === "fork"
                ? "从当前节点继续问一个问题…"
                : "把 ChatGPT / Codex 的回答粘贴到这里…"
            }
            aria-label={
              composerMode === "fork"
                ? "创建新的分支问题"
                : "粘贴外部客户端回答"
            }
            rows={3}
          />
          <div className="fork-composer-bottom">
            <span>
              <Command size={12} aria-hidden="true" /> prompt stays outside
            </span>
            <button type="submit" disabled={!composerText.trim()}>
              {composerMode === "fork" ? (
                <>
                  <Plus size={14} aria-hidden="true" /> Create fork
                </>
              ) : (
                <>
                  <Check size={14} aria-hidden="true" /> Save answer
                </>
              )}
            </button>
          </div>
        </form>
      </aside>

      <button
        type="button"
        className="fork-mobile-menu"
        aria-label="打开探索导航"
        onClick={() => setSidebarCollapsed(false)}
      >
        <PanelLeft size={18} aria-hidden="true" />
      </button>
      {searchOpen ? (
        <div
          className="fork-search-backdrop"
          role="presentation"
          onMouseDown={() => setSearchOpen(false)}
        >
          <div
            className="fork-search-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="搜索探索节点"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="fork-search-input">
              <Search size={16} aria-hidden="true" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="搜索问题、回答和概念"
                aria-label="搜索节点"
              />
              <kbd>ESC</kbd>
            </div>
            <div className="fork-search-results">
              {searchResults.length ? (
                searchResults.map((node) => (
                  <button
                    type="button"
                    key={node.id}
                    onClick={() => {
                      selectNode(node.id);
                      setSearchOpen(false);
                    }}
                  >
                    <span className="fork-search-result-kind">
                      {forkKindMeta[node.data.kind].label}
                    </span>
                    <span>
                      <strong>{node.data.title}</strong>
                      <small>{node.data.excerpt}</small>
                    </span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                ))
              ) : (
                <div className="fork-search-empty">没有找到匹配节点</div>
              )}
            </div>
            <div className="fork-search-footer">
              <span>Enter 打开节点</span>
              <span>⌘ F / Ctrl F 搜索</span>
            </div>
          </div>
        </div>
      ) : null}
      <div className="fork-live-region" role="status" aria-live="polite">
        {toast}
      </div>
      {toast ? (
        <motion.div
          className="fork-toast"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
        >
          <Check size={14} aria-hidden="true" /> {toast}
        </motion.div>
      ) : null}
    </div>
  );
}

export default ForkExplorer;
