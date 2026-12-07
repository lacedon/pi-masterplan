import { spawnSync } from "node:child_process";
import { unlink } from "node:fs/promises";
import type { SessionInfo } from "@earendil-works/pi-coding-agent";
import { formatAgo } from "./format.ts";

export interface SessionRow {
  id: string;
  path: string;
  title: string;
  ago: string;
  messageCount: number;
  current: boolean;
  archived: boolean;
  /** 0 for top-level sessions, 1+ for sub-agent/forked sessions listed under their parent */
  depth: number;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function buildRows(
  sessions: SessionInfo[],
  opts: { currentId: string; isArchived: (id: string) => boolean; showArchived: boolean; now: Date },
): SessionRow[] {
  const visible = [...sessions]
    .sort((a, b) => b.modified.getTime() - a.modified.getTime())
    .map((s) => ({ s, row: {
      id: s.id,
      path: s.path,
      title: oneLine(s.name ?? "") || oneLine(s.firstMessage ?? "") || "New session",
      ago: formatAgo(s.modified, opts.now),
      messageCount: s.messageCount,
      current: s.id === opts.currentId,
      archived: opts.isArchived(s.id),
      depth: 0,
    } satisfies SessionRow }))
    .filter(({ row: r }) => opts.showArchived || !r.archived || r.current);
  // Children (sessions whose parentSessionPath is a listed session) go right after their parent, newest first.
  const byPath = new Map(visible.map((v) => [v.s.path, v]));
  const kids = new Map<string, typeof visible>();
  for (const v of visible) {
    const parent = v.s.parentSessionPath;
    if (parent && parent !== v.s.path && byPath.has(parent)) kids.set(parent, [...(kids.get(parent) ?? []), v]);
  }
  const out: SessionRow[] = [];
  const seen = new Set<string>();
  const walk = (v: (typeof visible)[number], depth: number) => {
    if (seen.has(v.s.path)) return;
    seen.add(v.s.path);
    out.push({ ...v.row, depth });
    for (const k of kids.get(v.s.path) ?? []) walk(k, depth + 1);
  };
  for (const v of visible) if (!v.s.parentSessionPath || !byPath.has(v.s.parentSessionPath)) walk(v, 0);
  for (const v of visible) walk(v, 0); // parent cycles: whatever is left, top-level
  return out;
}

export const canDelete = (row: SessionRow): boolean => !row.current;

// trashCommand is injectable so tests never touch the real Trash.
export async function deleteSessionFile(path: string, trashCommand = "trash"): Promise<void> {
  const r = spawnSync(trashCommand, path.startsWith("-") ? ["--", path] : [path]);
  if (r.status === 0) return;
  await unlink(path);
}
