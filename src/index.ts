import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig } from "./config.ts";
import { nameSession } from "./naming.ts";

const SYSTEM_PROMPT = "Summarize the user's request as one line, max 120 characters. Output only the line.";

export default function (pi: ExtensionAPI): void {
  let namingModel: string | undefined;
  let lastInput: string | undefined;
  let named = false;

  pi.on("session_start", () => {
    lastInput = undefined;
    named = false;
    try {
      namingModel = loadConfig().config.namingModel;
    } catch {
      namingModel = undefined;
    }
  });

  pi.on("input", (event) => {
    if (!named && !pi.getSessionName()) lastInput = event.text;
  });

  pi.on("agent_start", (_event, ctx) => {
    if (named) return;
    named = true;
    const text = lastInput;
    if (!text) return;
    const slash = namingModel?.indexOf("/") ?? -1;
    const model = slash > 0 ? ctx.modelRegistry.find(namingModel!.slice(0, slash), namingModel!.slice(slash + 1)) : undefined;
    void nameSession(text, {
      getName: () => pi.getSessionName(),
      setName: (n) => pi.setSessionName(n),
      summarize: model
        ? async (t, signal) => {
            const msg = await ctx.modelRegistry.complete(
              model,
              { systemPrompt: SYSTEM_PROMPT, messages: [{ role: "user", content: t, timestamp: Date.now() }] },
              { signal },
            );
            return msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
          }
        : undefined,
    });
  });
}
