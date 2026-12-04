import { copyFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export class ArchiveStore {
  warning?: string;
  private archived: Record<string, string> = {};

  private file: string;

  constructor(file: string) {
    this.file = file;
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.warning = `${file}: cannot read state (${(e as Error).message})`;
      return;
    }
    try {
      const raw = JSON.parse(text);
      const a = raw?.archived;
      if (typeof a !== "object" || a === null || Array.isArray(a) || !Object.values(a).every((v) => typeof v === "string")) throw new Error("wrong shape");
      this.archived = a;
    } catch {
      this.warning = `${file}: corrupt state, starting empty (old copy in ${file}.bak)`;
      try {
        copyFileSync(file, `${file}.bak`);
      } catch {}
    }
  }

  isArchived(id: string): boolean {
    return Object.hasOwn(this.archived, id);
  }

  setArchived(id: string, archived: boolean): void {
    if (archived) this.archived[id] = new Date().toISOString();
    else delete this.archived[id];
    this.save();
  }

  remove(id: string): void {
    this.setArchived(id, false);
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ archived: this.archived }, null, 2));
      renameSync(tmp, this.file);
    } catch (e) {
      this.warning = `${this.file}: cannot write state (${(e as Error).message})`;
    }
  }
}
