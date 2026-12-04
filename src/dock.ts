export const DOCK_KEY = Symbol.for("shariq-pi-extensions/activity-dock/v1");

export interface DockItem {
  id: string;
  kind: "subagent" | "terminal";
  title: string;
  activity?: string;
  since: number;
}

const KINDS: Record<string, DockItem["kind"]> = { Subagent: "subagent", Terminal: "terminal" };

export class DockReader {
  private firstSeen = new Map<string, number>();

  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  read(ui: object): DockItem[] {
    try {
      const registry = (globalThis as Record<symbol, unknown>)[DOCK_KEY];
      if (!(registry instanceof WeakMap)) return this.prune([]);
      const sources = registry.get(ui);
      if (!(sources instanceof Map)) return this.prune([]);
      const out: DockItem[] = [];
      for (const list of sources.values()) {
        if (!Array.isArray(list)) continue;
        for (const it of list) {
          const kind = KINDS[it?.label];
          if (!kind || typeof it.id !== "string" || !it.id || typeof it.title !== "string") continue;
          const key = `${kind}:${it.id}`;
          let since = this.firstSeen.get(key);
          if (since === undefined) this.firstSeen.set(key, (since = this.now()));
          const item: DockItem = { id: it.id, kind, title: it.title, since };
          if (kind === "subagent" && typeof it.detail === "string") {
            const a = it.detail.split(" · ")[0];
            if (a) item.activity = a;
          }
          out.push(item);
        }
      }
      return this.prune(out);
    } catch {
      return [];
    }
  }

  // forget items that disappeared so a returning item gets a fresh `since`
  private prune(items: DockItem[]): DockItem[] {
    const live = new Set(items.map((i) => `${i.kind}:${i.id}`));
    for (const k of this.firstSeen.keys()) if (!live.has(k)) this.firstSeen.delete(k);
    return items;
  }
}
