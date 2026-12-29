export type NodeKind = "root" | "question" | "answer" | "concept" | "evidence";
export type NodeStatus = "open" | "working" | "answered" | "mastered";
export type MessageRole = "user" | "assistant" | "tool";

export type ConversationMessage = {
  id: string;
  role: MessageRole;
  text: string;
  turnId?: string;
  createdAt: number;
};

export type ProjectScope = {
  projectId: string;
  projectIds?: string[];
  cwd: string;
  allowedRoots: string[];
  branch?: string;
  revision?: string;
  mode: "workspace" | "read-only" | "comparison";
};

export type ConceptCandidate = {
  id: string;
  label: string;
  excerpt: string;
  sourceNodeId: string;
  projectId: string;
  createdAt: number;
  state: "candidate" | "linked" | "dismissed";
  globalConceptId?: string;
};

export type GlobalConceptInstance = {
  projectId: string;
  nodeId: string;
  excerpt: string;
};

export type GlobalConcept = {
  id: string;
  label: string;
  aliases: string[];
  createdAt: number;
  updatedAt: number;
  instances: GlobalConceptInstance[];
};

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
  globalConceptId?: string;
  createdAt: number;
  childrenCount: number;
  mainline?: boolean;
  messages: ConversationMessage[];
  scope: ProjectScope;
};

export type ConversationEdge = { id: string; source: string; target: string; label: string };

export type ProjectRecord = { id: string; title: string; cwd: string; createdAt: number; updatedAt: number };

export type ConversationRecord = { id: string; projectId: string; title: string; updatedAt: number; workspace: WorkspaceState };

export type WorkspaceState = {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  runtime: "codex" | "offline";
  activeThreadId: string;
  nodes: ConversationNode[];
  edges: ConversationEdge[];
  activeNodeId: string;
  scope: ProjectScope | null;
  conceptCandidates: ConceptCandidate[];
};

export function createEmptyWorkspace(projectId: string, title: string, cwd: string): WorkspaceState {
  const scope = { projectId, cwd, allowedRoots: cwd ? [cwd] : [], mode: "workspace" as const };
  return { id: "workspace-" + Date.now(), projectId, title, cwd, runtime: "offline", activeThreadId: "", nodes: [], edges: [], activeNodeId: "", scope, conceptCandidates: [] };
}

export function getNode(nodes: ConversationNode[], id: string): ConversationNode | undefined { return nodes.find((node) => node.id === id); }

export function getPath(nodes: ConversationNode[], id: string): ConversationNode[] {
  const path: ConversationNode[] = [];
  let current = getNode(nodes, id);
  while (current) { path.unshift(current); current = current.parentId ? getNode(nodes, current.parentId) : undefined; }
  return path;
}

export function getChildren(nodes: ConversationNode[], id: string): ConversationNode[] { return nodes.filter((node) => node.parentId === id); }
