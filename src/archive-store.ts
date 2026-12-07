import { copyFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/** Throws on a missing/unreadable file or a wrong shape. */
function readArchived(file: string): Record<string, string> {
  const text = readFileSync(file, "utf8");
  let a: unknown;
  try {
    a = JSON.parse(text)?.archived;
  } catch {
    throw new SyntaxError("corrupt");
  }
  if (typeof a !== "object" || a === null || Array.isArray(a) || !Object.values(a).every((v) => typeof v === "string")) throw new SyntaxError("corrupt");
  return a as Record<string, string>;
}

export class ArchiveStore {
  warning?: string;
  private archived: Record<string, string> = {};

  private file: string;

  constructor(file: string) {
    this.file = file;
    try {
      this.archived = readArchived(file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      if (!(e instanceof SyntaxError)) {
        this.warning = `${file}: cannot read state (${(e as Error).message})`;
        return;
      }
      try {
        copyFileSync(file, `${file}.bak`);
        this.warning = `${file}: corrupt state, starting empty (old copy in ${file}.bak)`;
      } catch (c) {
        this.warning = `${file}: corrupt state, starting empty (no backup: ${(c as Error).message})`;
      }
    }
  }

  isArchived(id: string): boolean {
    return Object.hasOwn(this.archived, id);
  }

  setArchived(id: string, archived: boolean): void {
    // another Pi process may have written since: start from the file, not from our copy
    try {
      this.archived = readArchived(this.file);
    } catch {
      // missing or unreadable: keep what we have
    }
    if (archived) this.archived[id] = new Date().toISOString();
    else delete this.archived[id];
    this.save();
  }

  remove(id: string): void {
    this.setArchived(id, false);
  }

  private save(): void {
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ archived: this.archived }, null, 2));
      renameSync(tmp, this.file);
    } catch (e) {
      this.warning = `${this.file}: cannot write state (${(e as Error).message})`;
    }
  }
}
