// All non-public Pi / pi-tui access lives here. Everything is feature-detected; nothing throws.
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { HStack, isViewportTUI, type Component, type TUI } from "@earendil-works/pi-tui";

const LAYOUT_NODE = Symbol.for("@earendil-works/pi-tui/layout-node");
const PROBE = "pi-sidebar-cockpit-probe";
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export type WrapHandle = { wrapper: Component; original: Component };
export interface WrapOptions { sidebarWidth: number; maxWidth: number; minTerminalWidth: number; isVisible: () => boolean }

// Members of TuiAltScreen missing from the TUI type (pi-tui 1.8: getMountedRoots() protected, layoutRoot private,
// getScreenLines() public on TuiAltScreen only).
type Internal = { getScreenLines?: () => string[]; getMountedRoots?: () => Component[]; layoutRoot?: Component; setLayoutRoot?: (c: Component) => void };
const internal = (tui: TUI) => tui as unknown as Internal;

export function currentRoot(tui: TUI): Component | undefined {
  try {
    const t = internal(tui);
    return t.getMountedRoots?.()[0] ?? t.layoutRoot;
  } catch {
    return undefined;
  }
}

/** The widget factory runs synchronously and receives Pi's tui proxy. */
export function captureTui(ctx: ExtensionContext): TUI | undefined {
  let captured: TUI | undefined;
  try {
    ctx.ui.setWidget(PROBE, (tui) => {
      captured = tui;
      return { render: () => [], invalidate() {} };
    });
    ctx.ui.setWidget(PROBE, undefined);
  } catch {
    // no UI
  }
  return captured;
}

export function wrapLayoutRoot(tui: TUI, sidebar: Component, opts: WrapOptions): WrapHandle | { error: string } {
  try {
    if (!isViewportTUI(tui)) return { error: "regular mode" };
    const original = currentRoot(tui);
    if (!original || typeof (original as unknown as Record<symbol, unknown>)[LAYOUT_NODE] !== "function") return { error: "layout root unavailable" };
    const wrapper = new HStack([
      { component: sidebar, basis: opts.sidebarWidth, grow: 0, shrink: 0, visible: (v) => opts.isVisible() && v.width >= opts.minTerminalWidth },
      { component: original, basis: 0, grow: 1, shrink: 1, maxSize: opts.maxWidth },
    ]);
    tui.setLayoutRoot(wrapper);
    return { wrapper, original };
  } catch {
    return { error: "layout root unavailable" };
  }
}

export function unwrapLayoutRoot(tui: TUI, handle: WrapHandle): void {
  try {
    if (currentRoot(tui) === handle.wrapper && isViewportTUI(tui)) tui.setLayoutRoot(handle.original);
  } catch {
    // never throw into Pi
  }
}

/** After a rendered frame: one screen line per terminal row and the sidebar button inside cols 0..sidebarWidth. */
export function selfCheck(tui: TUI, sidebarWidth: number): boolean {
  try {
    if (!isViewportTUI(tui)) return false;
    const lines = internal(tui).getScreenLines?.() ?? [];
    if (lines.length !== tui.terminal.rows) return false;
    return lines.some((l) => l.replace(ANSI, "").slice(0, sidebarWidth).includes("[ Sessions "));
  } catch {
    return false;
  }
}
