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
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function buildRows(
  sessions: SessionInfo[],
  opts: { currentId: string; isArchived: (id: string) => boolean; showArchived: boolean; now: Date },
): SessionRow[] {
  return [...sessions]
    .sort((a, b) => b.modified.getTime() - a.modified.getTime())
    .map((s): SessionRow => ({
      id: s.id,
      path: s.path,
      title: oneLine(s.name ?? "") || oneLine(s.firstMessage ?? "") || "New session",
      ago: formatAgo(s.modified, opts.now),
      messageCount: s.messageCount,
      current: s.id === opts.currentId,
      archived: opts.isArchived(s.id),
    }))
    .filter((r) => opts.showArchived || !r.archived || r.current);
}

export const canDelete = (row: SessionRow): boolean => !row.current;

// trashCommand is injectable so tests never touch the real Trash.
export async function deleteSessionFile(path: string, trashCommand = "trash"): Promise<void> {
  const r = spawnSync(trashCommand, path.startsWith("-") ? ["--", path] : [path]);
  if (r.status === 0) return;
  await unlink(path);
}
