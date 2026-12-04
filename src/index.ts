import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { MouseRegion, type KeyId, type TUI } from "@earendil-works/pi-tui";
import { loadConfig, type CockpitConfig } from "./config.ts";
import { DialogTracker } from "./dialogs.ts";
import { DockReader } from "./dock.ts";
import { nameSession, resolveSummarize } from "./naming.ts";
import { planSummary, readPlan } from "./plan.ts";
import { StatusTracker } from "./status.ts";
import { BarComponent } from "./ui/bar.ts";
import { countsText, type CockpitView } from "./ui/sections.ts";

const WIDGET = "pi-sidebar-cockpit";

interface UiState {
  config: CockpitConfig;
  ctx: ExtensionContext;
  status: StatusTracker;
  dialogs: DialogTracker;
  dock: DockReader;
  bar?: BarComponent;
  tui?: TUI;
  timer?: ReturnType<typeof setInterval>;
}

export default function (pi: ExtensionAPI): void {
  let namingModel: string | undefined;
  let lastInput: string | undefined;
  let named = false;
  let ui: UiState | undefined;

  const render = () => {
    try {
      ui?.tui?.requestRender();
    } catch {
      // never throw into Pi
    }
  };
  const openSessions = () => ui?.ctx.ui.notify("Sessions: coming soon", "info"); // Task 7 supplies the real handler

  const view = (s: UiState): CockpitView => ({
    sessionName: pi.getSessionName() ?? "",
    plan: readPlan(s.ctx.sessionManager.getBranch()),
    primary: s.status.primary(s.dialogs.isOpen()),
    background: s.dock.read(s.ctx.ui),
    now: Date.now(),
  });
  const signature = (v: CockpitView) =>
    JSON.stringify([v.sessionName, planSummary(v.plan), v.primary.label, Math.floor((v.now - v.primary.since) / 1000),
      countsText(v.background), v.background.map((b) => [b.id, Math.floor((v.now - b.since) / 1000)])]);

  const stop = () => {
    if (!ui) return;
    clearInterval(ui.timer);
    ui.dialogs.reset();
    try {
      ui.ctx.ui.setWidget(WIDGET, undefined);
    } catch {
      // ctx may be stale after reload
    }
    ui = undefined;
  };

  // Shortcuts are registered once per extension load; handlers act on the current session's state.
  const keys = loadConfig().config;
  pi.registerShortcut(keys.toggleSidebarKey as KeyId, {
    description: "Toggle cockpit bar",
    handler: () => {
      if (!ui?.bar) return;
      ui.bar.expanded = !ui.bar.expanded;
      render();
    },
  });
  pi.registerShortcut(keys.sessionsKey as KeyId, { description: "Open sessions", handler: openSessions });

  pi.on("session_start", (_event, ctx) => {
    lastInput = undefined;
    named = false;
    stop();
    let config: CockpitConfig;
    let warnings: string[] = [];
    try {
      ({ config, warnings } = loadConfig());
    } catch {
      config = keys;
    }
    namingModel = config.namingModel;
    if (!(ctx.hasUI && ctx.mode === "tui")) return;
    try {
      for (const w of warnings) ctx.ui.notify(w, "warning");
      const s: UiState = { config, ctx, status: new StatusTracker(), dialogs: new DialogTracker(), dock: new DockReader() };
      ui = s;
      ctx.ui.setWidget(WIDGET, (tui, theme) => {
        s.tui = tui;
        s.bar = new BarComponent(() => view(s), theme, { sessionsKey: config.sessionsKey, onSessionsClick: openSessions });
        const bar = s.bar;
        return new MouseRegion(bar, (e) => bar.handleMouse(e));
      }, { placement: "aboveEditor" });
      let last = "";
      s.timer = setInterval(() => {
        try {
          const sig = signature(view(s));
          if (sig !== last) { last = sig; render(); }
        } catch {
          // never throw into Pi
        }
      }, 1000);
    } catch {
      // never throw into Pi
    }
  });

  pi.on("session_shutdown", () => stop());

  pi.on("input", (event) => {
    try {
      if (event.source !== "extension" && !named && !pi.getSessionName()) lastInput = event.text;
    } catch {
      // never throw into Pi
    }
  });

  pi.on("agent_start", (_event, ctx) => {
    ui?.status.agentStart();
    render();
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

  pi.on("agent_end", () => { ui?.status.agentEnd(); render(); });
  pi.on("tool_execution_start", (e) => { ui?.status.toolStart(e.toolName); render(); });
  pi.on("tool_execution_end", (e) => { ui?.status.toolEnd(e.toolName); render(); });
  pi.on("ui_prompt_start", (e) => { ui?.dialogs.promptStart(e.kind); render(); });
  pi.on("ui_prompt_end", (e) => { ui?.dialogs.promptEnd(e.kind); render(); });
  pi.on("session_info_changed", () => render());
  pi.on("turn_end", () => render());
}
