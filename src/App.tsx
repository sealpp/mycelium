import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Boxes,
  Brain,
  Check,
  ChevronDown,
  CircleHelp,
  CircleDot,
  Code2,
  Command,
  CornerDownLeft,
  Database,
  FileCode2,
  FileText,
  GitBranch,
  GitCommit,
  History,
  Keyboard,
  Layers3,
  Lightbulb,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Menu,
  MessageCircleQuestion,
  MoreHorizontal,
  Network,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Waypoints,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import ForkExplorer from "./ForkExplorer";

type NodeKind = "symbol" | "module" | "concept" | "evidence" | "question";

type GraphNodeData = {
  kind: NodeKind;
  title: string;
  subtitle: string;
  meta?: string;
  selected?: boolean;
};

type KnowledgeNode = Node<GraphNodeData, "knowledge">;

type CodeLine = {
  line: number;
  text: string;
  emphasis?: boolean;
};

type Claim = {
  kind: "fact" | "inference" | "open";
  text: string;
  confidence: string;
  evidence: string;
};

type EvidenceItem = {
  kind: "source" | "commit" | "test";
  title: string;
  locator: string;
  detail: string;
};

type NodeDetail = {
  kindLabel: string;
  title: string;
  path: string;
  description: string;
  status: string;
  confidence: string;
  codeLines: CodeLine[];
  claims: Claim[];
  evidence: EvidenceItem[];
  terms: string[];
};

type ActionId =
  "explain" | "lifecycle" | "concurrency" | "history" | "prereq" | "concept";

type ActionItem = {
  id: ActionId;
  label: string;
  description: string;
  icon: LucideIcon;
  tone: "green" | "cyan" | "violet" | "amber";
};

type TrailStep = {
  id: string;
  label: string;
  kind: NodeKind | "project";
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  evidence?: string[];
};

type CommandItem = {
  id: string;
  label: string;
  shortcut?: string;
  icon: LucideIcon;
  group: string;
};

const classNames = (...values: Array<string | false | undefined>) =>
  values.filter(Boolean).join(" ");

const kindMeta: Record<NodeKind, { label: string; icon: LucideIcon }> = {
  symbol: { label: "SYMBOL", icon: Code2 },
  module: { label: "MODULE", icon: Boxes },
  concept: { label: "CONCEPT", icon: Brain },
  evidence: { label: "EVIDENCE", icon: GitCommit },
  question: { label: "QUESTION", icon: CircleHelp },
};

const graphNodes: KnowledgeNode[] = [
  {
    id: "core-agent",
    type: "knowledge",
    position: { x: 330, y: 120 },
    data: {
      kind: "symbol",
      title: "CoreAgentClient",
      subtitle: "负责连接、状态和重连",
      meta: "src/BackDesk/Runtime/CoreAgentClient.cs",
      selected: true,
    },
  },
  {
    id: "session-manager",
    type: "knowledge",
    position: { x: 60, y: 72 },
    data: {
      kind: "module",
      title: "SessionCoreAgentManager",
      subtitle: "生命周期协调器",
      meta: "module",
    },
  },
  {
    id: "status",
    type: "knowledge",
    position: { x: 58, y: 252 },
    data: {
      kind: "symbol",
      title: "GetStatusAsync",
      subtitle: "读取宿主状态",
      meta: "method",
    },
  },
  {
    id: "desktop",
    type: "knowledge",
    position: { x: 188, y: 410 },
    data: {
      kind: "symbol",
      title: "DesktopId",
      subtitle: "连接作用域标识",
      meta: "property",
    },
  },
  {
    id: "reactor",
    type: "knowledge",
    position: { x: 622, y: 55 },
    data: {
      kind: "concept",
      title: "连接状态机",
      subtitle: "connecting → ready → stale",
      meta: "concept",
    },
  },
  {
    id: "lifecycle",
    type: "knowledge",
    position: { x: 654, y: 242 },
    data: {
      kind: "concept",
      title: "生命周期管理",
      subtitle: "创建 · 保持 · 回收",
      meta: "concept",
    },
  },
  {
    id: "commit",
    type: "knowledge",
    position: { x: 596, y: 414 },
    data: {
      kind: "evidence",
      title: "d50c7c0",
      subtitle: "derive account availability",
      meta: "git commit",
    },
  },
  {
    id: "question",
    type: "knowledge",
    position: { x: 334, y: 348 },
    data: {
      kind: "question",
      title: "断线后谁恢复状态？",
      subtitle: "待验证 · 1 个分支",
      meta: "open question",
    },
  },
];

const graphEdges: Edge[] = [
  {
    id: "edge-manager-core",
    source: "session-manager",
    target: "core-agent",
    label: "owns",
    type: "smoothstep",
  },
  {
    id: "edge-status-core",
    source: "status",
    target: "core-agent",
    label: "calls",
    type: "smoothstep",
  },
  {
    id: "edge-desktop-core",
    source: "desktop",
    target: "core-agent",
    label: "scopes",
    type: "smoothstep",
  },
  {
    id: "edge-core-reactor",
    source: "core-agent",
    target: "reactor",
    label: "implements",
    type: "smoothstep",
  },
  {
    id: "edge-core-lifecycle",
    source: "core-agent",
    target: "lifecycle",
    label: "explains",
    type: "smoothstep",
  },
  {
    id: "edge-core-commit",
    source: "core-agent",
    target: "commit",
    label: "changed by",
    type: "smoothstep",
  },
  {
    id: "edge-question-core",
    source: "question",
    target: "core-agent",
    label: "branch of",
    type: "smoothstep",
  },
].map((edge) => ({
  ...edge,
  markerEnd: { type: MarkerType.ArrowClosed, color: "#53637d" },
  style: { stroke: "#46556d", strokeWidth: 1.2 },
  labelStyle: {
    fill: "#93a4bd",
    fontSize: 10,
    fontFamily: "IBM Plex Sans, sans-serif",
  },
  labelBgStyle: { fill: "#111927", fillOpacity: 0.92, color: "#111927" },
  labelBgPadding: [5, 3] as [number, number],
}));

const nodeDetails: Record<string, NodeDetail> = {
  "core-agent": {
    kindLabel: "SYMBOL",
    title: "CoreAgentClient",
    path: "src/BackDesk/Runtime/CoreAgentClient.cs · lines 210–278",
    description:
      "一个负责连接宿主、读取运行状态并把恢复动作暴露给上层的客户端对象。当前证据显示它处在桌面会话和 UI 之间的边界。",
    status: "已索引 · 当前锚点",
    confidence: "0.86",
    codeLines: [
      { line: 210, text: "public sealed class CoreAgentClient" },
      { line: 211, text: "{" },
      {
        line: 224,
        text: "    private readonly HttpClient _http;",
        emphasis: true,
      },
      {
        line: 238,
        text: "    public Task<BackendStatus> GetStatusAsync(",
        emphasis: true,
      },
      {
        line: 239,
        text: "        CancellationToken cancellationToken = default)",
      },
      {
        line: 240,
        text: "        => _http.GetFromJsonAsync<BackendStatus>(",
        emphasis: true,
      },
      { line: 241, text: '            "/status", cancellationToken);' },
      { line: 266, text: "    public async Task ReconnectAsync()" },
      { line: 267, text: "    {" },
      { line: 268, text: "        await EnsureReadyAsync();", emphasis: true },
      { line: 269, text: "    }" },
      { line: 270, text: "}" },
    ],
    claims: [
      {
        kind: "fact",
        text: "状态读取通过单一 HTTP client 入口完成，上层不需要知道连接细节。",
        confidence: "0.94",
        evidence: "CoreAgentClient.cs:238–241",
      },
      {
        kind: "fact",
        text: "ReconnectAsync 复用 EnsureReadyAsync，恢复路径和首次连接共享就绪检查。",
        confidence: "0.88",
        evidence: "CoreAgentClient.cs:266–269",
      },
      {
        kind: "inference",
        text: "这个对象更像连接状态的边界适配器，而不是桌面会话本身的所有者。",
        confidence: "0.72",
        evidence: "callers + SessionCoreAgentManager",
      },
    ],
    evidence: [
      {
        kind: "source",
        title: "源码片段",
        locator: "CoreAgentClient.cs:210–278",
        detail: "2 个状态入口，1 个重连入口",
      },
      {
        kind: "commit",
        title: "Git 演化",
        locator: "d50c7c0",
        detail: "derive account availability from desktop bindings",
      },
      {
        kind: "test",
        title: "验证缺口",
        locator: "CoreClientChecks.cs",
        detail: "尚未覆盖断线后状态恢复",
      },
    ],
    terms: ["连接状态机", "生命周期管理", "重连路径", "宿主边界"],
  },
  "session-manager": {
    kindLabel: "MODULE",
    title: "SessionCoreAgentManager",
    path: "src/BackDesk/Runtime/SessionCore/SessionCoreAgentManager.cs",
    description:
      "会话级协调器，负责把 agent 进程、桌面绑定和可用性状态组合成一个对外可观察的生命周期。",
    status: "已索引 · 关系邻居",
    confidence: "0.81",
    codeLines: [
      { line: 74, text: "public sealed class SessionCoreAgentManager" },
      {
        line: 101,
        text: "    public async Task StartAsync(DesktopBinding binding)",
      },
      {
        line: 112,
        text: "        await _agent.LaunchAsync(binding);",
        emphasis: true,
      },
      {
        line: 127,
        text: "        _sessions[binding.DesktopId] = session;",
        emphasis: true,
      },
      { line: 161, text: "    public async Task StopAsync(string desktopId)" },
    ],
    claims: [
      {
        kind: "fact",
        text: "Manager 以 DesktopId 作为会话索引，负责启动和停止的协调。",
        confidence: "0.89",
        evidence: "SessionCoreAgentManager.cs:101–161",
      },
      {
        kind: "inference",
        text: "CoreAgentClient 的重连动作可能由 Manager 的状态变化触发。",
        confidence: "0.66",
        evidence: "caller neighborhood",
      },
    ],
    evidence: [
      {
        kind: "source",
        title: "会话管理器",
        locator: "SessionCoreAgentManager.cs:101–161",
        detail: "启动、索引、停止",
      },
      {
        kind: "commit",
        title: "最近改动",
        locator: "d50c7c0",
        detail: "账户可用性派生链路",
      },
    ],
    terms: ["会话所有权", "DesktopId", "恢复边界"],
  },
  status: {
    kindLabel: "SYMBOL",
    title: "GetStatusAsync",
    path: "src/BackDesk/Runtime/CoreAgentClient.cs · lines 238–241",
    description: "最窄的状态查询入口，适合从连接层向上验证 agent 是否就绪。",
    status: "可直接验证",
    confidence: "0.93",
    codeLines: [
      {
        line: 238,
        text: "public Task<BackendStatus> GetStatusAsync(",
        emphasis: true,
      },
      { line: 239, text: "    CancellationToken cancellationToken = default)" },
      {
        line: 240,
        text: "    => _http.GetFromJsonAsync<BackendStatus>(",
        emphasis: true,
      },
      { line: 241, text: '        "/status", cancellationToken);' },
    ],
    claims: [
      {
        kind: "fact",
        text: "状态查询是幂等读取，没有在当前方法里改变会话状态。",
        confidence: "0.95",
        evidence: "CoreAgentClient.cs:238–241",
      },
    ],
    evidence: [
      {
        kind: "source",
        title: "方法实现",
        locator: "CoreAgentClient.cs:238–241",
        detail: "HTTP GET /status",
      },
      {
        kind: "test",
        title: "建议验证",
        locator: "CoreClientChecks.cs",
        detail: "模拟 503 和超时",
      },
    ],
    terms: ["幂等读取", "可用性探针", "超时恢复"],
  },
  lifecycle: {
    kindLabel: "CONCEPT",
    title: "生命周期管理",
    path: "global concept · 3 project instances",
    description:
      "描述一个对象或会话从创建、就绪、复用、失效到释放的完整路径。当前节点有 BackDesk 的会话管理证据。",
    status: "候选概念 · 待确认",
    confidence: "0.68",
    codeLines: [
      {
        line: 1,
        text: "create → prepare → ready → reuse → stale → stop",
        emphasis: true,
      },
      { line: 2, text: "                       ↘ reconnect" },
    ],
    claims: [
      {
        kind: "fact",
        text: "当前项目同时存在启动、复用、重连和停止路径。",
        confidence: "0.84",
        evidence: "SessionCoreAgentManager + CoreAgentClient",
      },
      {
        kind: "open",
        text: "断线后的恢复是否重新建立所有桌面绑定仍缺少测试证据。",
        confidence: "0.54",
        evidence: "CoreClientChecks.cs",
      },
    ],
    evidence: [
      {
        kind: "source",
        title: "跨文件关系",
        locator: "SessionCoreAgentManager.cs",
        detail: "会话启动与停止",
      },
      {
        kind: "source",
        title: "恢复入口",
        locator: "CoreAgentClient.cs:266–269",
        detail: "EnsureReadyAsync",
      },
    ],
    terms: ["会话所有权", "状态机", "陈旧证据"],
  },
};

const defaultDetail = nodeDetails["core-agent"];

const actionItems: ActionItem[] = [
  {
    id: "explain",
    label: "解释此节点",
    description: "先看对象、职责和证据",
    icon: Sparkles,
    tone: "green",
  },
  {
    id: "lifecycle",
    label: "追踪生命周期",
    description: "创建、持有、恢复、释放",
    icon: Activity,
    tone: "cyan",
  },
  {
    id: "concurrency",
    label: "追踪并发",
    description: "线程、锁和调度边界",
    icon: Zap,
    tone: "violet",
  },
  {
    id: "history",
    label: "查 Git 演化",
    description: "历史提交和替代方案",
    icon: History,
    tone: "amber",
  },
  {
    id: "prereq",
    label: "补前置知识",
    description: "找到最小理解路径",
    icon: BookOpen,
    tone: "cyan",
  },
];

const actionTargets: Partial<Record<ActionId, string>> = {
  lifecycle: "lifecycle",
  history: "commit",
  prereq: "reactor",
};

const navItems: Array<{
  id: string;
  label: string;
  icon: LucideIcon;
  count?: string;
}> = [
  { id: "explore", label: "Explore", icon: Sparkles },
  { id: "graph", label: "Graph", icon: Network, count: "128" },
  { id: "timeline", label: "Timeline", icon: History },
  { id: "concepts", label: "Concepts", icon: Brain, count: "42" },
];

const commandItems: CommandItem[] = [
  {
    id: "explain",
    label: "解释当前节点",
    shortcut: "E",
    icon: Sparkles,
    group: "当前探索",
  },
  {
    id: "lifecycle",
    label: "追踪生命周期",
    shortcut: "L",
    icon: Activity,
    group: "当前探索",
  },
  {
    id: "history",
    label: "查 Git 演化",
    shortcut: "G",
    icon: History,
    group: "当前探索",
  },
  {
    id: "concept",
    label: "保存为概念",
    shortcut: "S",
    icon: Bookmark,
    group: "沉淀",
  },
  {
    id: "focus",
    label: "聚焦当前邻域",
    shortcut: "F",
    icon: Maximize2,
    group: "视图",
  },
];

function KnowledgeNode({ data }: NodeProps<KnowledgeNode>) {
  const meta = kindMeta[data.kind];
  const Icon = meta.icon;
  return (
    <div
      className={classNames(
        "knowledge-node",
        data.kind,
        data.selected && "is-selected",
      )}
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
      <Handle type="target" position={Position.Left} className="node-handle" />
      <div className="node-eyebrow">
        <span className="node-kind-icon">
          <Icon size={13} aria-hidden="true" />
        </span>
        <span>{meta.label}</span>
        <span className="node-pulse" aria-hidden="true" />
      </div>
      <strong>{data.title}</strong>
      <span className="node-subtitle">{data.subtitle}</span>
      {data.meta ? <span className="node-meta">{data.meta}</span> : null}
      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  );
}

const nodeTypes = { knowledge: KnowledgeNode };

function CommandPalette({
  open,
  onClose,
  onRun,
}: {
  open: boolean;
  onClose: () => void;
  onRun: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const visibleItems = useMemo(() => {
    const value = query.trim().toLowerCase();
    return value
      ? commandItems.filter((item) => item.label.toLowerCase().includes(value))
      : commandItems;
  }, [query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  if (!open) return null;

  const groups = Array.from(new Set(visibleItems.map((item) => item.group)));

  return (
    <div className="command-backdrop" role="presentation" onMouseDown={onClose}>
      <motion.div
        className="command-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Mycelium command palette"
        initial={{ opacity: 0, y: -10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ duration: 0.18 }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="command-input-wrap">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索动作、节点或视图"
            aria-label="搜索命令"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="command-list">
          {groups.map((group) => (
            <div className="command-group" key={group}>
              <div className="command-group-label">{group}</div>
              {visibleItems
                .filter((item) => item.group === group)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      type="button"
                      className="command-item"
                      key={item.id}
                      onClick={() => onRun(item.id)}
                    >
                      <span className="command-item-icon">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                      <span>{item.label}</span>
                      {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
                    </button>
                  );
                })}
            </div>
          ))}
          {visibleItems.length === 0 ? (
            <div className="command-empty">没有匹配的动作</div>
          ) : null}
        </div>
        <div className="command-footer">
          <span>
            <Keyboard size={13} aria-hidden="true" /> 上下选择
          </span>
          <span>
            <CornerDownLeft size={13} aria-hidden="true" /> 执行
          </span>
        </div>
      </motion.div>
    </div>
  );
}

function EvidenceWorkspace({ onOpenForks }: { onOpenForks: () => void }) {
  const [nodes, setNodes, onNodesChange] =
    useNodesState<KnowledgeNode>(graphNodes);
  const [edges, , onEdgesChange] = useEdgesState(graphEdges);
  const [selectedNodeId, setSelectedNodeId] = useState("core-agent");
  const [activeNav, setActiveNav] = useState("explore");
  const [sourceMode, setSourceMode] = useState<"code" | "trail">("code");
  const [inspectorTab, setInspectorTab] = useState<
    "overview" | "evidence" | "trail"
  >("overview");
  const [trail, setTrail] = useState<TrailStep[]>([
    { id: "project", label: "BackDesk", kind: "project" },
    { id: "core-agent", label: "CoreAgentClient", kind: "symbol" },
  ]);
  const [conceptSaved, setConceptSaved] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const commandButtonRef = useRef<HTMLButtonElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const detail = nodeDetails[selectedNodeId] || defaultDetail;

  const showToast = useCallback((message: string) => {
    setToast(message);
    setLiveStatus(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const selectGraphNode = useCallback(
    (id: string) => {
      setSelectedNodeId(id);
      setNodes((current) =>
        current.map((node) => ({
          ...node,
          data: { ...node.data, selected: node.id === id },
        })),
      );
      setInspectorTab("overview");
      setSourceMode("code");
      setInspectorOpen(true);
    },
    [setNodes],
  );

  const addTrailStep = useCallback(
    (id: string, label: string, kind: TrailStep["kind"]) => {
      setTrail((current) => {
        const last = current[current.length - 1];
        if (last?.id === id) return current;
        return [...current, { id, label, kind }].slice(-5);
      });
    },
    [],
  );

  const runAction = useCallback(
    (actionId: string) => {
      const target = actionTargets[actionId as ActionId];
      if (target) {
        selectGraphNode(target);
        const targetData = graphNodes.find((node) => node.id === target)?.data;
        if (targetData) addTrailStep(target, targetData.title, targetData.kind);
      }
      if (actionId === "concept") {
        setConceptSaved(true);
        addTrailStep("concept:lifecycle", "生命周期管理", "concept");
        showToast("已保存为概念候选，可在 Concepts 中审核");
        return;
      }
      if (actionId === "focus") {
        showToast("已聚焦当前邻域");
        return;
      }
      const action = actionItems.find((item) => item.id === actionId);
      if (action) {
        addTrailStep(actionId, action.label, "question");
        showToast("正在展开「" + action.label + "」");
      }
    },
    [addTrailStep, selectGraphNode, showToast],
  );

  const handleTermClick = useCallback(
    (term: string) => {
      const target =
        term === "生命周期管理" || term === "会话所有权"
          ? "lifecycle"
          : term === "连接状态机" || term === "状态机"
            ? "reactor"
            : "question";
      selectGraphNode(target);
      const targetData = graphNodes.find((node) => node.id === target)?.data;
      if (targetData) addTrailStep(target, targetData.title, targetData.kind);
      showToast("已打开「" + term + "」的连接节点");
    },
    [addTrailStep, selectGraphNode, showToast],
  );

  const handleAsk = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const question = prompt.trim();
      if (!question || isThinking) return;
      setPrompt("");
      setMessages((current) => [
        ...current,
        { id: "user-" + Date.now(), role: "user", text: question },
      ]);
      setIsThinking(true);
      showToast("正在组装 12 个节点和 3 个证据");
      window.setTimeout(() => {
        setMessages((current) => [
          ...current,
          {
            id: "assistant-" + Date.now(),
            role: "assistant",
            text: "基于当前锚点，最可能的路径是由 SessionCoreAgentManager 维护会话索引，再由 CoreAgentClient 负责可用性探针和重连。这个判断有源码和提交证据支持，但断线后的完整恢复仍需要测试验证。",
            evidence: [
              "CoreAgentClient.cs:238–269",
              "SessionCoreAgentManager.cs:101–161",
              "d50c7c0",
            ],
          },
        ]);
        setIsThinking(false);
        showToast("回答已生成，结论仍处于待审核状态");
      }, 900);
    },
    [isThinking, prompt, showToast],
  );

  const handleCommand = useCallback(
    (id: string) => {
      setCommandOpen(false);
      if (id === "focus") {
        showToast("已聚焦当前邻域");
        return;
      }
      runAction(id);
    },
    [runAction, showToast],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!commandOpen) commandButtonRef.current?.focus();
  }, [commandOpen]);

  const handlePromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const sourceLines = detail.codeLines;

  return (
    <div
      className={classNames(
        "app-shell",
        sidebarCollapsed && "sidebar-collapsed",
        inspectorOpen && "inspector-open",
      )}
    >
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div>
            <strong>mycelium</strong>
            <span>code understanding lab</span>
          </div>
        </div>
        <button
          type="button"
          className="workspace-switcher"
          aria-label="切换项目"
        >
          <span className="workspace-dot" />
          <span>BackDesk</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <div className="topbar-spacer" />
        <div className="index-status">
          <span className="status-dot" /> index ready{" "}
          <span className="status-divider" /> 1,284 nodes
        </div>
        <button
          type="button"
          className="command-trigger"
          ref={commandButtonRef}
          onClick={() => setCommandOpen(true)}
          aria-label="打开命令面板"
        >
          <Command size={15} aria-hidden="true" />
          <span>Command</span>
          <kbd>⌘ K</kbd>
        </button>
        <button type="button" className="icon-button" aria-label="通知">
          <Bell size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="avatar-button"
          aria-label="打开账户菜单"
        >
          S
        </button>
      </header>

      <aside className="sidebar" aria-label="项目导航">
        <div className="sidebar-header">
          <button
            type="button"
            className="project-card"
            aria-label="当前项目 BackDesk"
          >
            <span className="project-icon">
              <Terminal size={16} aria-hidden="true" />
            </span>
            <span className="project-copy">
              <strong>BackDesk</strong>
              <span>sealpp / agent-backend</span>
            </span>
            <span className="project-state">
              <CircleDot size={12} aria-hidden="true" />
            </span>
          </button>
          <button
            type="button"
            className="icon-button subtle"
            aria-label="收起侧栏"
            onClick={() => setSidebarCollapsed(true)}
          >
            <PanelLeft size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.id}
                className={classNames(
                  "nav-item",
                  activeNav === item.id && "is-active",
                )}
                onClick={() => {
                  setActiveNav(item.id);
                  if (item.id !== "explore")
                    showToast(item.label + " 视图将在下一轮 MVP 开放");
                }}
                aria-current={activeNav === item.id ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
                {item.count ? (
                  <span className="nav-count">{item.count}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-section-label saved-label">
          SAVED VIEWS{" "}
          <button
            type="button"
            className="icon-button mini"
            aria-label="添加保存视图"
            onClick={() => showToast("保存视图将在审核队列中开放")}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="saved-views">
          <button
            type="button"
            className="saved-view"
            onClick={() => {
              selectGraphNode("lifecycle");
              addTrailStep("lifecycle", "生命周期管理", "concept");
            }}
          >
            <span className="saved-view-icon violet">
              <Waypoints size={14} aria-hidden="true" />
            </span>
            <span>
              <strong>事件循环</strong>
              <small>跨项目概念 · 8 refs</small>
            </span>
          </button>
          <button
            type="button"
            className="saved-view"
            onClick={() => {
              selectGraphNode("question");
              addTrailStep("question", "断线后谁恢复状态？", "question");
            }}
          >
            <span className="saved-view-icon amber">
              <CircleHelp size={14} aria-hidden="true" />
            </span>
            <span>
              <strong>待验证问题</strong>
              <small>3 个开放分支</small>
            </span>
          </button>
        </div>
        <div className="sidebar-bottom">
          <div className="local-card">
            <div className="local-card-top">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>LOCAL FIRST</span>
              <span className="local-live">LIVE</span>
            </div>
            <p>源码只在本地索引，远程模型调用前会显示 Context Manifest。</p>
          </div>
          <button
            type="button"
            className="settings-row"
            onClick={() => showToast("设置面板将在后续版本接入")}
          >
            <Settings2 size={15} aria-hidden="true" />
            <span>Settings</span>
            <kbd>⌘ ,</kbd>
          </button>
        </div>
      </aside>

      <main className="workspace" id="main-content">
        <div className="workspace-toolbar">
          <div className="breadcrumb">
            <span>BackDesk</span>
            <ArrowUpRight size={12} aria-hidden="true" />
            <span>Runtime</span>
            <ArrowUpRight size={12} aria-hidden="true" />
            <strong>{detail.title}</strong>
          </div>
          <div className="toolbar-actions">
            <span className="branch-pill">
              <GitBranch size={13} aria-hidden="true" /> agent-backend
            </span>
            <button
              type="button"
              className="toolbar-button"
              onClick={onOpenForks}
            >
              <GitBranch size={14} aria-hidden="true" /> Fork map
            </button>
            <button
              type="button"
              className="toolbar-button"
              onClick={() => showToast("已复制当前 Context Manifest")}
            >
              <FileText size={14} aria-hidden="true" /> Context
            </button>
            <button
              type="button"
              className="toolbar-button icon-only inspector-toggle"
              aria-label="打开节点解释面板"
              onClick={() => setInspectorOpen(true)}
            >
              <PanelRight size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="toolbar-button icon-only"
              aria-label="更多工作区选项"
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="workspace-body">
          <section className="panel graph-panel" aria-labelledby="graph-title">
            <div className="panel-heading graph-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> LOCAL KNOWLEDGE GRAPH
                </div>
                <div className="heading-line">
                  <h1 id="graph-title">理解路径</h1>
                  <span className="scope-badge">2 hops</span>
                </div>
              </div>
              <div className="graph-actions">
                <button
                  type="button"
                  className="toolbar-button"
                  onClick={() => showToast("当前图使用局部邻域模式")}
                >
                  <Layers3 size={14} aria-hidden="true" /> Neighbors
                </button>
                <button
                  type="button"
                  className="icon-button subtle"
                  aria-label="重置图布局"
                  onClick={() => showToast("布局已恢复到当前锚点")}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-button subtle"
                  aria-label="最大化图区域"
                  onClick={() => showToast("图区域聚焦模式将在下一版开放")}
                >
                  <Maximize2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="graph-stage">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={(_, node) => selectGraphNode(node.id)}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                nodesConnectable={false}
                minZoom={0.5}
                maxZoom={1.5}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={22}
                  size={1}
                  color="#273348"
                />
                <Controls showInteractive={false} position="bottom-right" />
                <MiniMap
                  pannable
                  zoomable
                  nodeColor={(node) => {
                    const kind = (node.data as GraphNodeData | undefined)?.kind;
                    return kind === "concept"
                      ? "#a78bfa"
                      : kind === "evidence"
                        ? "#f6b94c"
                        : kind === "question"
                          ? "#fb923c"
                          : "#38bdf8";
                  }}
                  maskColor="rgba(10, 15, 24, 0.72)"
                  position="bottom-left"
                />
              </ReactFlow>
              <div className="graph-status">
                <span className="graph-status-dot" /> showing {nodes.length} of
                1,284 nodes <span>·</span> local projection
              </div>
              <div className="graph-legend" aria-label="图例">
                <span>
                  <i className="legend-dot symbol" /> Code fact
                </span>
                <span>
                  <i className="legend-dot concept" /> Concept
                </span>
                <span>
                  <i className="legend-dot evidence" /> Evidence
                </span>
                <span>
                  <i className="legend-dot question" /> Open question
                </span>
              </div>
            </div>
          </section>

          <section
            className="panel source-panel"
            aria-labelledby="source-title"
          >
            <div className="panel-heading source-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line cyan" /> EVIDENCE CONTEXT
                </div>
                <div className="heading-line">
                  <h2 id="source-title">
                    {sourceMode === "code" ? "源码片段" : "探索轨迹"}
                  </h2>
                  <span className="file-pill">
                    <FileCode2 size={13} aria-hidden="true" />{" "}
                    {sourceMode === "code"
                      ? "CoreAgentClient.cs"
                      : "branch / current"}
                  </span>
                </div>
              </div>
              <div
                className="segmented-control"
                role="tablist"
                aria-label="证据上下文"
              >
                <button
                  type="button"
                  className={sourceMode === "code" ? "is-active" : ""}
                  onClick={() => setSourceMode("code")}
                  role="tab"
                  aria-selected={sourceMode === "code"}
                >
                  Code
                </button>
                <button
                  type="button"
                  className={sourceMode === "trail" ? "is-active" : ""}
                  onClick={() => setSourceMode("trail")}
                  role="tab"
                  aria-selected={sourceMode === "trail"}
                >
                  Trail
                </button>
              </div>
            </div>
            {sourceMode === "code" ? (
              <div className="code-view" role="region" aria-label="源码证据">
                <div className="code-gutter">
                  {sourceLines.map((line) => (
                    <span key={line.line}>{line.line}</span>
                  ))}
                </div>
                <pre>
                  {sourceLines.map((line) => (
                    <code
                      className={line.emphasis ? "is-emphasis" : ""}
                      key={line.line}
                    >
                      {line.text}
                      {"\n"}
                    </code>
                  ))}
                </pre>
                <div className="code-file-status">
                  <span className="status-dot" /> indexed at d50c7c0{" "}
                  <button
                    type="button"
                    onClick={() => showToast("已打开完整源码引用")}
                  >
                    open file <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="trail-view">
                <div className="trail-summary">
                  <span className="trail-index">03</span>
                  <div>
                    <strong>从代码锚点到生命周期</strong>
                    <p>
                      当前分支保留父问题和返回位置，下一步可以回到
                      CoreAgentClient。
                    </p>
                  </div>
                </div>
                <div className="trail-list">
                  {trail.map((step, index) => (
                    <button
                      type="button"
                      className={classNames(
                        "trail-item",
                        index === trail.length - 1 && "is-current",
                      )}
                      key={step.id}
                      onClick={() =>
                        step.id !== "project" && selectGraphNode(step.id)
                      }
                    >
                      <span className="trail-step-number">0{index + 1}</span>
                      <span className="trail-item-dot" />
                      <span>{step.label}</span>
                      {index < trail.length - 1 ? (
                        <ArrowUpRight size={12} aria-hidden="true" />
                      ) : (
                        <span className="trail-current">current</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      <aside className="inspector" aria-label="节点解释面板">
        <div className="inspector-header">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line violet" /> UNDERSTAND THIS NODE
            </div>
            <div className="inspector-title">
              <span
                className={classNames(
                  "inspector-kind-icon",
                  selectedNodeId === "lifecycle" ? "violet" : "cyan",
                )}
              >
                <Code2 size={16} aria-hidden="true" />
              </span>
              <div>
                <h2>{detail.title}</h2>
                <p>{detail.path}</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="icon-button subtle"
            aria-label="关闭解释面板"
            onClick={() => setInspectorOpen(false)}
          >
            <PanelRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="inspector-scroll">
          <div className="node-status-row">
            <span className="verified-pill">
              <Check size={12} aria-hidden="true" /> {detail.status}
            </span>
            <span className="confidence">
              <span className="confidence-ring" /> confidence{" "}
              {detail.confidence}
            </span>
          </div>
          <p className="node-description">{detail.description}</p>
          <div className="inspector-tabs" role="tablist" aria-label="节点详情">
            <button
              type="button"
              className={inspectorTab === "overview" ? "is-active" : ""}
              onClick={() => setInspectorTab("overview")}
              role="tab"
              aria-selected={inspectorTab === "overview"}
            >
              Overview
            </button>
            <button
              type="button"
              className={inspectorTab === "evidence" ? "is-active" : ""}
              onClick={() => setInspectorTab("evidence")}
              role="tab"
              aria-selected={inspectorTab === "evidence"}
            >
              Evidence <span>{detail.evidence.length}</span>
            </button>
            <button
              type="button"
              className={inspectorTab === "trail" ? "is-active" : ""}
              onClick={() => setInspectorTab("trail")}
              role="tab"
              aria-selected={inspectorTab === "trail"}
            >
              Trail <span>{trail.length}</span>
            </button>
          </div>
          {inspectorTab === "overview" ? (
            <>
              <div className="section-label-row">
                <span className="section-label">STRUCTURED EXPLANATION</span>
                <button
                  type="button"
                  className="tiny-action"
                  onClick={() => showToast("已复制结构化解释")}
                >
                  <FileText size={12} aria-hidden="true" /> copy
                </button>
              </div>
              <div className="claim-stack">
                {detail.claims.map((claim, index) => (
                  <motion.article
                    className={classNames("claim-card", claim.kind)}
                    key={claim.text}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: index * 0.04 }}
                  >
                    <div className="claim-topline">
                      <span className={classNames("claim-badge", claim.kind)}>
                        {claim.kind === "fact"
                          ? "FACT"
                          : claim.kind === "inference"
                            ? "INFERENCE"
                            : "OPEN"}
                      </span>
                      <span className="claim-confidence">
                        {claim.confidence}
                      </span>
                    </div>
                    <p>{claim.text}</p>
                    <button
                      type="button"
                      className="claim-evidence"
                      onClick={() => {
                        setInspectorTab("evidence");
                        showToast("已定位到证据 " + claim.evidence);
                      }}
                    >
                      <FileCode2 size={12} aria-hidden="true" />{" "}
                      {claim.evidence}
                      <ArrowUpRight size={11} aria-hidden="true" />
                    </button>
                  </motion.article>
                ))}
              </div>
              <div className="section-label-row terms-label">
                <span className="section-label">继续探索</span>
                <span className="term-hint">hover preview · click branch</span>
              </div>
              <div className="term-chips">
                {detail.terms.map((term) => (
                  <button
                    type="button"
                    key={term}
                    className="term-chip"
                    title={"打开 " + term + " 的预览"}
                    onClick={() => handleTermClick(term)}
                  >
                    <span className="term-chip-dot" />
                    {term}
                    <ArrowUpRight size={11} aria-hidden="true" />
                  </button>
                ))}
              </div>
              <div className="section-label-row actions-label">
                <span className="section-label">下一步动作</span>
                <span className="term-hint">keeps this branch connected</span>
              </div>
              <div className="action-grid">
                {actionItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      type="button"
                      className={classNames("action-card", item.tone)}
                      key={item.id}
                      onClick={() => runAction(item.id)}
                    >
                      <span className="action-icon">
                        <Icon size={15} aria-hidden="true" />
                      </span>
                      <span>
                        <strong>{item.label}</strong>
                        <small>{item.description}</small>
                      </span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              {conceptSaved ? (
                <div className="saved-concept">
                  <BookmarkCheck size={15} aria-hidden="true" />
                  <span>
                    <strong>概念候选已保存</strong>
                    <small>生命周期管理 · 等待审核</small>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConceptSaved(false);
                      showToast("已撤销概念候选");
                    }}
                    aria-label="撤销概念保存"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="save-concept-button"
                  onClick={() => runAction("concept")}
                >
                  <Bookmark size={15} aria-hidden="true" /> 保存为概念候选{" "}
                  <span>⌘ S</span>
                </button>
              )}
            </>
          ) : null}
          {inspectorTab === "evidence" ? (
            <div className="evidence-stack">
              {detail.evidence.map((item) => {
                const Icon =
                  item.kind === "source"
                    ? FileCode2
                    : item.kind === "commit"
                      ? GitCommit
                      : ShieldCheck;
                return (
                  <article
                    className="evidence-card"
                    key={item.title + item.locator}
                  >
                    <div className={classNames("evidence-icon", item.kind)}>
                      <Icon size={15} aria-hidden="true" />
                    </div>
                    <div>
                      <div className="evidence-title-row">
                        <strong>{item.title}</strong>
                        <span>{item.kind}</span>
                      </div>
                      <p className="evidence-locator">{item.locator}</p>
                      <p>{item.detail}</p>
                      <button
                        type="button"
                        onClick={() => showToast("已打开 " + item.locator)}
                      >
                        查看证据 <ArrowUpRight size={11} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
              <div className="manifest-card">
                <div className="manifest-top">
                  <Database size={14} aria-hidden="true" />
                  <strong>Context Manifest</strong>
                  <span>ready</span>
                </div>
                <div className="manifest-grid">
                  <span>12 nodes</span>
                  <span>19 edges</span>
                  <span>3 sources</span>
                  <span>6.2k tokens</span>
                </div>
                <p>本轮回答只读取当前锚点、两跳邻域和选中的提交。</p>
              </div>
            </div>
          ) : null}
          {inspectorTab === "trail" ? (
            <div className="trail-detail">
              <div className="trail-detail-head">
                <div>
                  <span className="section-label">EXPLORATION TRAIL</span>
                  <h3>保持主线，随时返回</h3>
                </div>
                <span className="trail-counter">{trail.length} steps</span>
              </div>
              <div className="trail-detail-list">
                {trail.map((step, index) => (
                  <div
                    className={classNames(
                      "trail-detail-item",
                      index === trail.length - 1 && "is-current",
                    )}
                    key={step.id}
                  >
                    <span className="trail-detail-index">0{index + 1}</span>
                    <span className="trail-detail-rail" />
                    <div>
                      <strong>{step.label}</strong>
                      <small>
                        {step.kind === "question"
                          ? "branch question"
                          : step.kind === "concept"
                            ? "concept bridge"
                            : step.kind === "project"
                              ? "project anchor"
                              : "code anchor"}
                      </small>
                    </div>
                    {index === trail.length - 1 ? (
                      <span className="trail-current">CURRENT</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          step.id !== "project" && selectGraphNode(step.id)
                        }
                        aria-label={"返回 " + step.label}
                      >
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="return-button"
                onClick={() => {
                  selectGraphNode("core-agent");
                  showToast("已返回 CoreAgentClient 主线");
                }}
              >
                <RotateCcw size={14} aria-hidden="true" /> 返回主线
              </button>
            </div>
          ) : null}
          {messages.length > 0 ? (
            <div className="conversation-stack">
              <div className="section-label-row">
                <span className="section-label">THIS BRANCH</span>
                <span className="term-hint">candidate answer</span>
              </div>
              {messages.map((message) => (
                <div
                  className={classNames("conversation-message", message.role)}
                  key={message.id}
                >
                  <span className="message-avatar">
                    {message.role === "user" ? (
                      "S"
                    ) : (
                      <Sparkles size={12} aria-hidden="true" />
                    )}
                  </span>
                  <div>
                    <p>{message.text}</p>
                    {message.evidence ? (
                      <div className="message-evidence">
                        {message.evidence.map((item) => (
                          <button
                            type="button"
                            key={item}
                            onClick={() => showToast("已定位到 " + item)}
                          >
                            <FileCode2 size={11} aria-hidden="true" />
                            {item}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <form className="ask-composer" onSubmit={handleAsk}>
          <div className="composer-topline">
            <span className="composer-label">
              <MessageCircleQuestion size={14} aria-hidden="true" /> Ask this
              node
            </span>
            <span className="composer-scope">scope: current + 2 hops</span>
          </div>
          <div className="composer-input-row">
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={handlePromptKeyDown}
              placeholder="追问一个机制、路径或设计取舍…"
              aria-label="向当前节点提问"
              rows={1}
              disabled={isThinking}
            />
            <button
              type="submit"
              className="composer-send"
              disabled={!prompt.trim() || isThinking}
              aria-label="发送问题"
            >
              {isThinking ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <Send size={16} aria-hidden="true" />
              )}
            </button>
          </div>
          <div className="composer-footer">
            <span>
              <CornerDownLeft size={12} aria-hidden="true" /> Enter 发送
            </span>
            <span>Shift + Enter 换行</span>
            <button
              type="button"
              onClick={() => showToast("本轮仅使用本地证据")}
            >
              <LockKeyhole size={11} aria-hidden="true" /> local evidence
            </button>
          </div>
        </form>
      </aside>

      <div className="mobile-menu">
        <button
          type="button"
          className="icon-button"
          aria-label="打开项目导航"
          onClick={() => setSidebarCollapsed(false)}
        >
          <Menu size={18} aria-hidden="true" />
        </button>
      </div>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {liveStatus}
      </div>
      <AnimatePresence>
        {toast ? (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2 }}
          >
            <span className="toast-icon">
              <Check size={14} aria-hidden="true" />
            </span>
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        <CommandPalette
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          onRun={handleCommand}
        />
      </AnimatePresence>
    </div>
  );
}

function App() {
  const [surface, setSurface] = useState<"forks" | "evidence">("forks");

  if (surface === "forks") {
    return <ForkExplorer onOpenEvidence={() => setSurface("evidence")} />;
  }

  return <EvidenceWorkspace onOpenForks={() => setSurface("forks")} />;
}

export default App;
