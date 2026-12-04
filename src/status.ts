export type PrimaryKind = "dialog" | "tool" | "thinking" | "idle";

const LABELS = { thinking: "Thinking", idle: "Waiting for you" };

export class StatusTracker {
  private running = false;
  private tools: string[] = []; // started, still running, in start order
  private kind: PrimaryKind = "idle";
  private since: number;
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.since = now();
  }

  agentStart(): void { this.running = true; this.touch(this.base()); }
  agentEnd(): void { this.running = false; this.tools = []; this.touch(this.base()); }
  toolStart(toolName: string): void { this.tools.push(toolName); this.touch(this.base()); }
  toolEnd(toolName: string): void {
    const i = this.tools.lastIndexOf(toolName);
    if (i >= 0) this.tools.splice(i, 1);
    this.touch(this.base());
  }

  primary(dialogOpen: boolean): { kind: PrimaryKind; label: string; since: number } {
    this.touch(dialogOpen ? "dialog" : this.base());
    const kind = this.kind;
    const label = kind === "dialog" ? "Waiting for your answer"
      : kind === "tool" ? `Running ${this.tools[this.tools.length - 1]}`
      : LABELS[kind];
    return { kind, label, since: this.since };
  }

  private base(): PrimaryKind {
    return this.tools.length ? "tool" : this.running ? "thinking" : "idle";
  }

  private touch(kind: PrimaryKind): void {
    if (kind !== this.kind) { this.kind = kind; this.since = this.now(); }
  }
}
