import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig } from "./config.ts";
import { nameSession, resolveSummarize } from "./naming.ts";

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
    try {
      if (event.source !== "extension" && !named && !pi.getSessionName()) lastInput = event.text;
    } catch {
      // never throw into Pi
    }
  });

  pi.on("agent_start", (_event, ctx) => {
    if (named) return;
    named = true;
    try {
      const text = lastInput;
      if (!text) return;
      void nameSession(text, {
        getName: () => pi.getSessionName(),
        setName: (n) => pi.setSessionName(n),
        summarize: resolveSummarize(namingModel, ctx.modelRegistry),
      });
    } catch {
      // never throw into Pi
    }
  });
}
