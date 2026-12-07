import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { DockItem } from "../dock.ts";
import { formatElapsed } from "../format.ts";
import { planLines, planSummary, type PlanTask } from "../plan.ts";

export interface MasterplanView {
  sessionName: string;
  plan: PlanTask[] | undefined;
  primary: { label: string; since: number };
  background: DockItem[];
  now: number;
}
export type ViewSource = () => MasterplanView;

const cut = (s: string, w: number) => truncateToWidth(s, Math.max(0, w), "…");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function sessionSection(view: MasterplanView, width: number, theme: Theme, maxLines = 1): string[] {
  const name = view.sessionName.trim();
  if (!name) return [theme.fg("muted", cut("New session", width))];
  if (maxLines <= 1) return [theme.fg("accent", cut(name, width))];
  const lines = wrapTextWithAnsi(name, Math.max(1, width));
  const shown = lines.slice(0, maxLines);
  // appending the next wrapped line overflows the width, so cut() ends it with "…"
  if (lines.length > maxLines) shown[maxLines - 1] = `${shown[maxLines - 1]} ${lines[maxLines]}`;
  return shown.map((l) => theme.fg("accent", cut(l, width)));
}

const GLYPH_COLOR = { "✓": "success", "▸": "accent", "○": "dim", "✗": "warning" } as const;

export function planSection(view: MasterplanView, width: number, theme: Theme, maxLines: number): string[] {
  if (maxLines <= 1) return [theme.fg("muted", cut(planSummary(view.plan), width))];
  const lines = planLines(view.plan, maxLines);
  if (!lines.length) return [theme.fg("dim", "no plan")];
  return lines.map((l) => {
    const color = GLYPH_COLOR[l[0] as keyof typeof GLYPH_COLOR] ?? "dim";
    return theme.fg(color, cut(l, width));
  });
}

export function countsText(items: DockItem[]): string {
  const sub = items.filter((i) => i.kind === "subagent").length;
  const term = items.length - sub;
  return [sub && plural(sub, "sub-agent"), term && plural(term, "terminal")].filter(Boolean).join(" · ");
}

// line 0: "<label> <elapsed>", line 1 (only when items exist): counts
export function statusSection(view: MasterplanView, width: number, theme: Theme): string[] {
  const out = [theme.fg("warning", cut(`${view.primary.label} ${formatElapsed(view.now - view.primary.since)}`, width))];
  const counts = countsText(view.background);
  if (counts) out.push(theme.fg("muted", cut(counts, width)));
  return out;
}

// one line per item; when they don't fit the last line is "+N more" (N = items not shown)
export function backgroundLines(view: MasterplanView, width: number, theme: Theme, maxLines: number): string[] {
  const items = view.background;
  const shown = items.length <= maxLines ? items : items.slice(0, Math.max(0, maxLines - 1));
  const lines = shown.map((i) => {
    const text = `${i.kind === "subagent" ? "◆" : "$"} ${i.title}${i.activity ? ` · ${i.activity}` : ""} ${formatElapsed(view.now - i.since)}`;
    return theme.fg("muted", cut(text, width));
  });
  if (shown.length < items.length && maxLines > 0) lines.push(theme.fg("dim", `+${items.length - shown.length} more`));
  return lines;
}
