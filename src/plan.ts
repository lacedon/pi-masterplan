import type { SessionEntry } from "@earendil-works/pi-coding-agent";

export type TaskStatus = "pending" | "in_progress" | "completed" | "blocked" | "cancelled";
export interface PlanTask {
  id: string;
  content: string;
  status: TaskStatus;
}

const STATUSES: readonly string[] = ["pending", "in_progress", "completed", "blocked", "cancelled"];
const GLYPH: Record<TaskStatus, string> = {
  completed: "✓",
  in_progress: "▸",
  pending: "○",
  blocked: "✗",
  cancelled: "✗",
};

function tasksOf(state: unknown): PlanTask[] | undefined {
  const raw = (state as { tasks?: unknown } | undefined)?.tasks;
  if (!Array.isArray(raw)) return undefined;
  const out: PlanTask[] = [];
  raw.forEach((t, i) => {
    if (!t || typeof t.content !== "string" || !STATUSES.includes(t.status)) return;
    out.push({ id: typeof t.id === "string" ? t.id : String(i), content: t.content, status: t.status });
  });
  return out;
}

export function readPlan(entries: readonly SessionEntry[]): PlanTask[] | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type === "custom" && e.customType === "task-list-state") {
      const t = tasksOf((e.data as { state?: unknown } | undefined)?.state);
      if (t) return t;
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type === "message" && e.message.role === "toolResult" && e.message.toolName === "task_list") {
      const t = tasksOf((e.message.details as { state?: unknown } | undefined)?.state);
      if (t) return t;
    }
  }
  return undefined;
}

export function planSummary(tasks: PlanTask[] | undefined): string {
  if (!tasks?.length) return "no plan";
  const done = tasks.filter((t) => t.status === "completed").length;
  if (done === tasks.length) return `${done}/${done} ✓`;
  const cur = tasks.find((t) => t.status === "in_progress") ?? tasks.find((t) => t.status === "pending");
  return cur ? `${done}/${tasks.length} ▸ ${cur.content}` : `${done}/${tasks.length}`;
}

export function planLines(tasks: PlanTask[] | undefined, maxLines: number): string[] {
  if (!tasks?.length || maxLines < 1) return [];
  const line = (t: PlanTask) => `${GLYPH[t.status]} ${t.content}`;
  if (tasks.length <= maxLines) return tasks.map(line);
  const k = Math.max(0, maxLines - 1);
  let focus = tasks.findIndex((t) => t.status === "in_progress");
  if (focus < 0) focus = Math.max(0, tasks.findIndex((t) => t.status === "pending"));
  const start = Math.min(Math.max(0, focus - Math.floor(k / 2)), tasks.length - k);
  return [...tasks.slice(start, start + k).map(line), `+${tasks.length - k} more`];
}
