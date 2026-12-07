import { SessionManager, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getTerminalColorMode, isViewportTUI, MouseRegion, type KeyId, type TUI } from "@earendil-works/pi-tui";
import { ArchiveStore } from "./archive-store.ts";
import { loadConfig, statePath, type MasterplanConfig } from "./config.ts";
import { DialogTracker } from "./dialogs.ts";
import { DockReader } from "./dock.ts";
import { nameSession, resolveSummarize } from "./naming.ts";
import { planSummary, readPlan } from "./plan.ts";
import { buildRows, deleteSessionFile } from "./sessions.ts";
import { StatusTracker, endsWithQuestion, lastAssistantText } from "./status.ts";
import { currentRoot, dockHeight, installDialogPatches, selfCheck, unwrapLayoutRoot, wrapLayoutRoot, type DimMode, type WrapHandle } from "./pi-internals.ts";
import { appearanceColors, resolveColors } from "./dim.ts";
import { BarComponent } from "./ui/bar.ts";
import { SidebarColumn } from "./ui/sidebar.ts";
import { SessionsModal, type ModalResult } from "./ui/sessions-modal.ts";
import { countsText, type MasterplanView } from "./ui/sections.ts";

const WIDGET = "pi-masterplan";
const NOTIFIED = Symbol.for("pi-masterplan/notified");

/** Each distinct warning once per process (survives /reload and session switches). */
function warnOnce(ctx: ExtensionContext, msg: string): void {
  const g = globalThis as { [NOTIFIED]?: Set<string> };
  const seen = (g[NOTIFIED] ??= new Set());
  if (seen.has(msg)) return;
  seen.add(msg);
  ctx.ui.notify(msg, "warning");
}

interface UiState {
  config: MasterplanConfig;
  ctx: ExtensionContext;
  status: StatusTracker;
  dialogs: DialogTracker;
  dock: DockReader;
  archive: ArchiveStore;
  bar?: BarComponent;
  tui?: TUI;
  timer?: ReturnType<typeof setInterval>;
  // UI toggles live here, not in components: Pi may re-invoke the widget factory.
  expanded: boolean;
  sidebarVisible: boolean;
  /** sidebar layout in use (false for bar layout and after a fallback) */
  sidebarActive: boolean;
  sidebar?: SidebarColumn;
  wrap?: WrapHandle;
  checkPending?: boolean;
  rewrapPending?: boolean;
  unpatch?: () => void;
}

export default function (pi: ExtensionAPI): void {
  let namingModel: string | undefined;
  let lastInput: string | undefined;
  let named = false;
  let ui: UiState | undefined;

  const render = (force = false) => {
    try {
      ui?.tui?.requestRender(force);
    } catch {
      // never throw into Pi
    }
  };
  // switchSession only exists on command contexts, so shortcut/click dispatch the command.
  const openSessions = () => {
    try {
      pi.sendUserMessage("/masterplan-sessions", { expandPromptTemplates: true });
    } catch {
      // never throw into Pi
    }
  };

  const view = (s: UiState): MasterplanView => {
    const background = s.dock.read(s.ctx.ui);
    const subagents = background.filter((b) => b.kind === "subagent").map((b) => b.title);
    return {
      sessionName: pi.getSessionName() ?? "",
      plan: readPlan(s.ctx.sessionManager.getBranch()),
      primary: s.status.primary(s.dialogs.isOpen(), subagents),
      background,
      now: Date.now(),
    };
  };
  const signature = (v: MasterplanView) =>
    JSON.stringify([v.sessionName, planSummary(v.plan), v.primary.label, Math.floor((v.now - v.primary.since) / 1000),
      countsText(v.background), v.background.map((b) => [b.id, Math.floor((v.now - b.since) / 1000)])]);

  const stop = () => {
    if (!ui) return;
    clearInterval(ui.timer);
    ui.dialogs.reset();
    ui.unpatch?.();
    if (ui.wrap && ui.tui) unwrapLayoutRoot(ui.tui, ui.wrap);
    try {
      ui.ctx.ui.setWidget(WIDGET, undefined);
    } catch {
      // ctx may be stale after reload
    }
    ui = undefined;
  };

  /** Sidebar unusable: restore Pi's root, show the bar, tell the user once. */
  const fallback = (s: UiState, reason: string) => {
    if (s.wrap && s.tui) unwrapLayoutRoot(s.tui, s.wrap);
    s.wrap = undefined;
    s.sidebarActive = false;
    try {
      warnOnce(s.ctx, `Masterplan sidebar unavailable (${reason}); using the bar`);
    } catch {
      // ctx may be stale
    }
    render();
  };
  /** Wraps Pi's root in [sidebar | transcript capped at transcriptMaxWidth]; bar layout: the sidebar never shows. */
  const applyWrap = (s: UiState, tui: TUI) => {
    if (!s.sidebar) return;
    const c = s.config;
    const r = wrapLayoutRoot(tui, s.sidebar, {
      sidebarWidth: c.sidebarWidth, maxWidth: c.transcriptMaxWidth, minTerminalWidth: c.sidebarMinTerminalWidth,
      isVisible: () => s.sidebarActive && s.sidebarVisible, position: c.sidebarPosition,
    });
    if ("error" in r) return s.sidebarActive ? fallback(s, r.error) : undefined; // bar layout: just no width cap
    s.wrap = r;
    s.checkPending = s.sidebarActive; // the self-check looks for the sidebar button
  };
  const startSidebar = (s: UiState) => {
    const tui = s.tui; // set synchronously by the bar widget factory
    if (!tui) return fallback(s, "layout root unavailable");
    s.sidebar = new SidebarColumn(() => view(s), s.ctx.ui.theme, {
      sessionsKey: s.config.sessionsKey,
      onSessionsClick: openSessions,
      height: () => tui.terminal.rows,
      position: s.config.sidebarPosition,
      // first frame with the sidebar drawn: check the screen once the frame is written
      onRender: () => {
        if (!s.checkPending) return;
        s.checkPending = false;
        setTimeout(() => {
          if (ui === s && s.wrap && !selfCheck(tui, s.config.sidebarWidth, s.config.sidebarPosition)) fallback(s, "self-check failed");
        }, 0);
      },
    });
    applyWrap(s, tui);
  };
  /** Bar is hidden while the sidebar shows. Also re-wraps after Pi swapped its root (TUI mode switch). */
  const barHidden = (s: UiState): boolean => {
    const tui = s.tui;
    if (!tui) return false;
    if (s.wrap && currentRoot(tui) !== s.wrap.wrapper && !s.rewrapPending) {
      s.rewrapPending = true;
      setTimeout(() => { // not mid-frame
        s.rewrapPending = false;
        if (ui === s && s.wrap) applyWrap(s, tui);
      }, 0);
    }
    return sidebarShown(s);
  };
  const sidebarShown = (s: UiState): boolean =>
    !!s.tui && s.sidebarActive && s.sidebarVisible && s.tui.terminal.columns >= s.config.sidebarMinTerminalWidth;
  const dialogState = (s: UiState): { dim: DimMode; popup: boolean } =>
    !s.dialogs.isOpen() ? { dim: "none", popup: false } : s.dialogs.isOverlay() ? { dim: "all", popup: true } : { dim: "aboveDock", popup: false };
  const startDialogStyling = (s: UiState, tui: TUI) => {
    const colors = appearanceColors(s.ctx.ui.theme.appearance);
    // Dock height comes from the previous frame's layout: if this frame changed it (prompt opened), draw once more.
    const dock = () => {
      const h = dockHeight(tui);
      setTimeout(() => { if (ui === s && dockHeight(tui) !== h) render(); }, 0);
      return h;
    };
    s.unpatch = installDialogPatches(tui, {
      state: () => dialogState(s),
      colors,
      sidebarCols: () => (s.wrap && sidebarShown(s) ? s.config.sidebarWidth : 0),
      sidebarPosition: s.config.sidebarPosition,
      dimSidebar: s.config.dimSidebarOnDialog,
      dockHeight: dock,
      truecolor: getTerminalColorMode() === "truecolor",
    });
    void resolveColors(tui, s.ctx.ui.theme).then((c) => {
      if (ui !== s) return;
      Object.assign(colors, c);
      if (s.dialogs.isOpen()) render(true);
    });
  };
  /** Dialog state changed: restyle the whole frame. */
  const dialogEvent = (f: (d: DialogTracker) => void) => {
    try {
      if (!ui) return;
      const before = JSON.stringify(dialogState(ui));
      f(ui.dialogs);
      // fullscreen only: a forced render in regular mode clears the screen and replays scrollback
      render(JSON.stringify(dialogState(ui)) !== before && !!ui.tui && isViewportTUI(ui.tui));
    } catch {
      // never throw into Pi
    }
  };

  // Shortcuts are registered once per extension load; handlers act on the current session's state.
  const keys = loadConfig().config;
  pi.registerShortcut(keys.toggleSidebarKey as KeyId, {
    description: "Toggle masterplan sidebar (bar: expand)",
    handler: () => {
      const s = ui;
      if (!s) return;
      if (s.sidebarActive && s.tui && s.tui.terminal.columns >= s.config.sidebarMinTerminalWidth) s.sidebarVisible = !s.sidebarVisible;
      else s.expanded = !s.expanded;
      render();
    },
  });
  pi.registerShortcut(keys.sessionsKey as KeyId, { description: "Open sessions", handler: openSessions });

  pi.registerCommand("masterplan-sessions", {
    description: "Open the sessions list",
    handler: async (_args, ctx) => {
      const s = ui;
      if (!s || !(ctx.hasUI && ctx.mode === "tui")) return ctx.ui.notify("Sessions list needs the interactive UI", "warning");
      s.dialogs.setOwnModalOpen(true);
      let result: ModalResult;
      try {
        result = await ctx.ui.custom<ModalResult>((tui, theme, keybindings, done) => new SessionsModal({
          load: async (showArchived) => buildRows(await SessionManager.list(ctx.cwd, ctx.sessionManager.getSessionDir()), {
            currentId: ctx.sessionManager.getSessionId(), isArchived: (id) => s.archive.isArchived(id), showArchived, now: new Date(),
          }),
          archive: s.archive,
          deleteFile: deleteSessionFile,
          notify: (m) => ctx.ui.notify(m, "warning"),
          done,
          requestRender: () => tui.requestRender(),
          theme,
          keybindings,
        }), { overlay: true, overlayOptions: { anchor: "center", width: "70%", minWidth: 50, maxHeight: "80%" } });
      } finally {
        s.dialogs.setOwnModalOpen(false);
      }
      if (result?.action === "switch") await ctx.switchSession(result.path); // ctx is stale afterwards
    },
  });

  pi.on("session_start", (_event, ctx) => {
    lastInput = undefined;
    named = false;
    stop();
    let config: MasterplanConfig;
    let warnings: string[] = [];
    try {
      ({ config, warnings } = loadConfig());
    } catch {
      config = keys;
    }
    namingModel = config.namingModel;
    if (!(ctx.hasUI && ctx.mode === "tui")) return;
    try {
      for (const w of warnings) warnOnce(ctx, w);
      const s: UiState = { config, ctx, status: new StatusTracker(), dialogs: new DialogTracker(), dock: new DockReader(), archive: new ArchiveStore(statePath()),
        expanded: false, sidebarVisible: config.sidebarVisible, sidebarActive: config.layout === "sidebar" };
      if (s.archive.warning) ctx.ui.notify(s.archive.warning, "warning");
      ui = s;
      ctx.ui.setWidget(WIDGET, (tui, theme) => {
        s.tui = tui;
        s.bar = new BarComponent(() => view(s), theme, {
          sessionsKey: config.sessionsKey, onSessionsClick: openSessions, expanded: () => s.expanded, hidden: () => barHidden(s),
        });
        const bar = s.bar;
        return new MouseRegion(bar, (e) => bar.handleMouse(e));
      }, { placement: "aboveEditor" });
      // fullscreen: always wrap (transcript width cap); regular mode: only the sidebar layout tries (and falls back)
      if (s.sidebarActive || (s.tui && isViewportTUI(s.tui))) startSidebar(s);
      if (s.tui && isViewportTUI(s.tui)) startDialogStyling(s, s.tui); // regular mode: dialogs unstyled (spec §9)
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
    if (named || !lastInput) return; // first run may be extension-started: wait for user text
    named = true;
    try {
      const text = lastInput;
      void nameSession(text, {
        getName: () => pi.getSessionName(),
        setName: (n) => pi.setSessionName(n),
        summarize: resolveSummarize(namingModel, ctx.modelRegistry),
      });
    } catch {
      // never throw into Pi
    }
  });

  pi.on("agent_end", (e) => {
    try {
      ui?.status.agentEnd(endsWithQuestion(lastAssistantText(e.messages)));
    } catch {
      ui?.status.agentEnd();
    }
    render();
  });
  pi.on("tool_execution_start", (e) => {
    try {
      ui?.status.toolStart(e.toolName);
    } catch {
      // never throw into Pi
    }
    if (e.toolName === "ask_user") dialogEvent((d) => d.askUserStart()); else render();
  });
  pi.on("tool_execution_end", (e) => {
    try {
      ui?.status.toolEnd(e.toolName);
    } catch {
      // never throw into Pi
    }
    if (e.toolName === "ask_user") dialogEvent((d) => d.askUserEnd()); else render();
  });
  pi.on("ui_prompt_start", (e) => dialogEvent((d) => d.promptStart(e.kind)));
  pi.on("ui_prompt_end", (e) => dialogEvent((d) => d.promptEnd(e.kind)));
  pi.on("session_info_changed", () => render());
  pi.on("turn_end", () => render());
}
