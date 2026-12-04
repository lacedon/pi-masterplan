const MAX = 120;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string) => (s.length > MAX ? s.slice(0, MAX - 1) + "…" : s);

export function decideName(firstMessage: string): { kind: "direct"; name: string } | { kind: "model" } {
  const t = firstMessage.trim();
  const line = oneLine(t);
  if (t.length <= MAX && line.length <= MAX && !t.startsWith("/")) return { kind: "direct", name: line };
  return { kind: "model" };
}

export function fallbackName(text: string): string {
  return cut(oneLine(text));
}

export function cleanModelOutput(text: string): string | undefined {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean);
  if (!line) return undefined;
  const out = line.replace(/^["'`]+|["'`]+$/g, "").trim();
  return out ? cut(out) : undefined;
}

export interface NamingDeps {
  getName(): string | undefined;
  setName(name: string): void;
  summarize?: (text: string, signal: AbortSignal) => Promise<string>;
}

export async function nameSession(firstMessage: string, deps: NamingDeps, timeoutMs = 15_000): Promise<void> {
  try {
    if (deps.getName()) return;
    const decision = decideName(firstMessage);
    let name = decision.kind === "direct" ? decision.name : undefined;
    if (decision.kind === "model") {
      if (deps.summarize) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const aborted = new Promise<never>((_, rej) =>
            ctrl.signal.addEventListener("abort", () => rej(new Error("timeout"))));
          const p = deps.summarize(firstMessage, ctrl.signal);
          p.catch(() => {});
          name = cleanModelOutput(await Promise.race([p, aborted]));
        } catch {
          // fall through to fallback
        } finally {
          clearTimeout(timer);
        }
      }
      name ??= fallbackName(firstMessage);
    }
    if (name && !deps.getName()) deps.setName(name);
  } catch {
    // never throw into Pi
  }
}

const SYSTEM_PROMPT = "Summarize the user's request as one line, max 120 characters. Output only the line.";

interface Registry {
  find(provider: string, id: string): unknown;
  complete(model: any, context: any, options?: any): Promise<{ content: { type: string; text?: string }[] }>;
}

/** Returns a summarizer for "provider/model-id", or undefined if unset/unresolvable. Never throws. */
export function resolveSummarize(namingModel: string | undefined, registry: Registry): NamingDeps["summarize"] {
  try {
    const slash = namingModel?.indexOf("/") ?? -1;
    if (!namingModel || slash <= 0) return undefined;
    const model = registry.find(namingModel.slice(0, slash), namingModel.slice(slash + 1));
    if (!model) return undefined;
    return async (text, signal) => {
      const msg = await registry.complete(
        model,
        { systemPrompt: SYSTEM_PROMPT, messages: [{ role: "user", content: text, timestamp: Date.now() }] },
        { signal },
      );
      return msg.content.map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
    };
  } catch {
    return undefined;
  }
}
