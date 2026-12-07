import type { KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { ArchiveStore } from "../archive-store.ts";
import { canDelete, type SessionRow } from "../sessions.ts";

export type ModalResult = { action: "switch"; path: string } | undefined;

interface Deps {
  load: (showArchived: boolean) => Promise<SessionRow[]>;
  archive: ArchiveStore;
  deleteFile: (path: string) => Promise<void>;
  notify: (msg: string) => void;
  done: (r: ModalResult) => void;
  requestRender: () => void;
  theme: Theme;
  keybindings: KeybindingsManager;
}

const MAX_VISIBLE = 10;
const HINTS = "enter switch · a archive · d delete · h archived · esc close";

export class SessionsModal implements Component {
  ready: Promise<void>;
  private deps: Deps;
  private rows: SessionRow[] = [];
  private sel = 0;
  private showArchived = false;
  private confirming?: SessionRow;

  constructor(deps: Deps) {
    this.deps = deps;
    this.ready = this.reload();
  }

  private reload(): Promise<void> {
    const mine = this.deps.load(this.showArchived).then((rows) => {
      this.rows = rows;
      this.sel = Math.max(0, Math.min(this.sel, rows.length - 1));
    }, (e) => this.deps.notify(`Cannot list sessions: ${(e as Error).message}`));
    return mine.then(() => this.deps.requestRender());
  }

  private removeSelected(): void {
    this.rows.splice(this.sel, 1);
    this.sel = Math.min(this.sel, Math.max(0, this.rows.length - 1));
  }

  handleInput(data: string): void {
    const { keybindings: kb } = this.deps;
    const row = this.rows[this.sel];
    if (this.confirming) {
      const target = this.confirming;
      this.confirming = undefined;
      if (data === "y") void this.remove(target);
      this.deps.requestRender();
      return;
    }
    if (kb.matches(data, "tui.select.cancel")) return this.deps.done(undefined);
    if (kb.matches(data, "tui.select.up")) this.sel = Math.max(0, this.sel - 1);
    else if (kb.matches(data, "tui.select.down")) this.sel = Math.max(0, Math.min(this.rows.length - 1, this.sel + 1));
    else if (kb.matches(data, "tui.select.confirm")) { if (row) this.deps.done({ action: "switch", path: row.path }); return; }
    else if (data === "h") { this.showArchived = !this.showArchived; this.ready = this.reload(); }
    else if (data === "a" && row) {
      this.deps.archive.setArchived(row.id, !row.archived);
      if (!row.current) this.removeSelected();
      else row.archived = !row.archived;
    } else if (data === "d" && row) {
      if (canDelete(row)) this.confirming = row;
      else this.deps.notify("The current session cannot be deleted");
    }
    this.deps.requestRender();
  }

  private async remove(row: SessionRow): Promise<void> {
    try {
      await this.deps.deleteFile(row.path);
      this.deps.archive.remove(row.id);
      const i = this.rows.indexOf(row);
      if (i >= 0) { this.sel = i; this.removeSelected(); }
    } catch (e) {
      this.deps.notify(`Cannot delete session: ${(e as Error).message}`);
    }
    this.deps.requestRender();
  }

  render(width: number): string[] {
    const { theme } = this.deps;
    const inner = Math.max(1, width - 4);
    const line = (s: string) => {
      const t = truncateToWidth(s, inner, "…");
      return `│ ${t}${" ".repeat(Math.max(0, inner - visibleWidth(t)))} │`;
    };
    const out = [`╭${"─".repeat(Math.max(0, width - 2))}╮`, line(theme.fg("dim", HINTS))];
    if (this.rows.length === 0) out.push(line("No sessions"));
    const start = Math.max(0, Math.min(this.sel - MAX_VISIBLE + 1, this.rows.length - MAX_VISIBLE));
    this.rows.slice(start, start + MAX_VISIBLE).forEach((r, i) => {
      const flags = (r.current ? " · current" : "") + (r.archived ? " · archived" : "");
      const indent = r.depth > 0 ? `${" ".repeat(2 * r.depth - 1)}↳ ` : ""; // sub-agent / forked sessions
      const text = indent + (r.current ? `● ${r.title}${flags}` : `${r.title}${flags} · ${r.ago} · ${r.messageCount} msgs`);
      const s = `${start + i === this.sel ? "▸" : " "} ${text}`;
      out.push(line(start + i === this.sel ? theme.bold(s) : s));
    });
    if (this.confirming) out.push(line(theme.fg("warning", `Delete "${this.confirming.title}"? This cannot be undone. y/n`)));
    out.push(`╰${"─".repeat(Math.max(0, width - 2))}╯`);
    return out.map((l) => truncateToWidth(l, width));
  }

  invalidate(): void {}
}
