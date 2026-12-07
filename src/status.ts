export type PrimaryKind = "dialog" | "tool" | "thinking" | "subagent" | "question" | "idle";

const LABELS = { dialog: "Waiting for you", question: "Waiting for you", thinking: "Thinking", idle: "Done" } as const;

/** Guess at an open question: the last non-empty line ends with "?" (markdown emphasis and spaces ignored). */
export function endsWithQuestion(text: string): boolean {
  const last = text.split("\n").map((l) => l.replace(/[\s*_`]+$/, "")).filter(Boolean).pop();
  return last?.endsWith("?") ?? false;
}

/** Text of the last assistant message of a run (agent_end messages); "" when there is none. */
export function lastAssistantText(messages: readonly unknown[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; content?: unknown };
    if (m?.role !== "assistant") continue;
    if (typeof m.content === "string") return m.content;
    if (!Array.isArray(m.content)) return "";
    return m.content.filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text).join("\n");
  }
  return "";
}

export class StatusTracker {
  private running = false;
  private question = false; // the last run ended with an open question
  private tools: string[] = []; // started, still running, in start order
  private kind: PrimaryKind = "idle";
  private since: number;
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.since = now();
  }

  agentStart(): void { this.running = true; this.question = false; }
  agentEnd(question = false): void { this.running = false; this.tools = []; this.question = question; }
  toolStart(toolName: string): void { this.tools.push(toolName); }
  toolEnd(toolName: string): void {
    const i = this.tools.lastIndexOf(toolName);
    if (i >= 0) this.tools.splice(i, 1);
  }

  /** `subagents`: titles of running sub-agents; they become the primary state only when the agent itself is idle. */
  primary(dialogOpen: boolean, subagents: readonly string[] = []): { kind: PrimaryKind; label: string; since: number } {
    const base = this.base();
    this.touch(dialogOpen ? "dialog" : subagents.length && (base === "idle" || base === "question") ? "subagent" : base);
    const kind = this.kind;
    const label = kind === "tool" ? `Running ${this.tools[this.tools.length - 1]}`
      : kind === "subagent" ? `Running ${subagents[0]}${subagents.length > 1 ? ` +${subagents.length - 1}` : ""}`
      : LABELS[kind];
    return { kind, label, since: this.since };
  }

  private base(): PrimaryKind {
    return this.tools.length ? "tool" : this.running ? "thinking" : this.question ? "question" : "idle";
  }

  private touch(kind: PrimaryKind): void {
    if (kind !== this.kind) { this.kind = kind; this.since = this.now(); }
  }
}
