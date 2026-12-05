// All non-public Pi / pi-tui access lives here. Everything is feature-detected; nothing throws.
import { HStack, isViewportTUI, sliceByColumn, type Component, type TUI } from "@earendil-works/pi-tui";
import { dimLine, popupBgLine, type DialogColors } from "./dim.ts";

const LAYOUT_NODE = Symbol.for("@earendil-works/pi-tui/layout-node");
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export type WrapHandle = { wrapper: Component; original: Component };
import type { SidebarPosition } from "./config.ts";
export interface WrapOptions { sidebarWidth: number; maxWidth: number; minTerminalWidth: number; isVisible: () => boolean; position?: SidebarPosition }

// Members of TuiAltScreen missing from the TUI type (pi-tui 1.8: layoutRoot private, getScreenLines() public on
// TuiAltScreen only).
type Internal = { getScreenLines?: () => string[]; layoutRoot?: Component };
const internal = (tui: TUI) => tui as unknown as Internal;

/** The set layout root only: getMountedRoots() falls back to tui.children, whose [0] is the transcript. */
export function currentRoot(tui: TUI): Component | undefined {
  try {
    return internal(tui).layoutRoot;
  } catch {
    return undefined;
  }
}

export function wrapLayoutRoot(tui: TUI, sidebar: Component, opts: WrapOptions): WrapHandle | { error: string } {
  try {
    if (!isViewportTUI(tui)) return { error: "regular mode" };
    const original = currentRoot(tui);
    if (!original || typeof (original as unknown as Record<symbol, unknown>)[LAYOUT_NODE] !== "function") return { error: "layout root unavailable" };
    const side = { component: sidebar, basis: opts.sidebarWidth, grow: 0, shrink: 0, visible: (v: { width: number }) => opts.isVisible() && v.width >= opts.minTerminalWidth };
    const main = { component: original, basis: 0, grow: 1, shrink: 1, maxSize: opts.maxWidth };
    // An empty filler takes the space the capped transcript leaves, pinning a right sidebar to the terminal edge.
    const filler = { component: { render: () => [], invalidate() {} }, basis: 0, grow: 1, shrink: 1 };
    const right = opts.position === "right";
    // Right: the transcript asks for its cap up front and the filler gets only what is left (equal grow would split it).
    const wrapper = new HStack(right ? [{ ...main, basis: opts.maxWidth, grow: 0 }, filler, side] : [side, main]);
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

/** After a rendered frame: one screen line per terminal row and the sidebar button inside the sidebar's columns. */
export function selfCheck(tui: TUI, sidebarWidth: number, position: SidebarPosition = "left"): boolean {
  try {
    if (!isViewportTUI(tui)) return false;
    const lines = internal(tui).getScreenLines?.() ?? [];
    if (lines.length !== tui.terminal.rows) return false;
    return lines.some((l) => {
      const plain = l.replace(ANSI, "");
      return (position === "right" ? plain.slice(-sidebarWidth) : plain.slice(0, sidebarWidth)).includes("[ Sessions ");
    });
  } catch {
    return false;
  }
}

// ---- Dialog styling: instance patches of protected TuiAltScreen/TUI methods (pi-tui 1.8 tui.js compositeOverlays /
// compositeLineAt). Pi hands extensions a Proxy over the live TUI, so patches are applied to the real instance.

export type DimMode = "none" | "all" | "aboveDock";
export interface DialogPatchOptions {
  state: () => { dim: DimMode; popup: boolean };
  colors: DialogColors;
  /** columns of the sidebar at the sidebarPosition edge, 0 when not shown */
  sidebarCols: () => number;
  sidebarPosition?: SidebarPosition;
  dimSidebar: boolean;
  /** rows of Pi's input dock; undefined (unknown) → nothing dimmed in `aboveDock` */
  dockHeight: () => number | undefined;
  /** false: dim with faint only, no popup background (spec §9) */
  truecolor: boolean;
}
type Fn = (this: unknown, ...args: never[]) => unknown;
type Patchable = Record<"compositeOverlays" | "compositeLineAt", Fn | undefined>;
const IMAGE = /\x1b_G|\x1b\]1337;File=/;

/** The object behind Pi's tui reference proxy (or `tui` itself): a temporary method returns its `this`. */
function realTui(tui: TUI): Patchable | undefined {
  const key = "__piSidebarCockpitSelf";
  const t = tui as unknown as Record<string, unknown>;
  try {
    t[key] = function (this: unknown) { return this; };
    const real = (t[key] as () => Record<string, unknown>)();
    delete real[key];
    return real as unknown as Patchable;
  } catch {
    return undefined;
  }
}

function patch(t: Patchable, name: keyof Patchable, make: (orig: Fn) => Fn): () => void {
  const orig = t[name];
  if (typeof orig !== "function") return () => {};
  const hadOwn = Object.hasOwn(t, name);
  const ours = make(orig);
  t[name] = ours;
  return () => {
    if (t[name] !== ours) return; // someone patched on top: leave theirs
    if (hadOwn) t[name] = orig; else delete t[name];
  };
}

export function installDialogPatches(tui: TUI, opts: DialogPatchOptions): () => void {
  const t = realTui(tui);
  if (!t) return () => {};
  const dim = (line: string, cols: number, width: number) => {
    if (IMAGE.test(line)) return line;
    const d = (l: string) => dimLine(l, opts.colors.base, 0.5, opts.truecolor);
    if (cols <= 0) return d(line);
    if (opts.sidebarPosition === "right") {
      const main = Math.max(0, width - cols);
      return d(sliceByColumn(line, 0, main, true)) + sliceByColumn(line, main, cols, true);
    }
    return sliceByColumn(line, 0, cols, true) + d(sliceByColumn(line, cols, Math.max(0, width - cols), true));
  };
  const undoOverlays = patch(t, "compositeOverlays", (orig) => function (this: unknown, ...args: never[]) {
    const [lines, width] = args as unknown as [string[], number];
    let out = lines;
    try {
      const mode = opts.state().dim;
      if (mode !== "none") {
        const cols = opts.dimSidebar ? 0 : opts.sidebarCols();
        const dock = mode === "all" ? 0 : opts.dockHeight();
        const end = dock === undefined ? 0 : Math.max(0, lines.length - dock);
        out = lines.map((l, i) => (i < end ? dim(l, cols, width) : l));
      }
    } catch {
      out = lines; // never break Pi's frame
    }
    return orig.call(this, ...([out, ...args.slice(1)] as never[]));
  });
  const undoLineAt = patch(t, "compositeLineAt", (orig) => function (this: unknown, ...args: never[]) {
    const a = [...args] as unknown as [string, string, number, number, number];
    try {
      if (opts.truecolor && opts.state().popup) a[1] = popupBgLine(a[1], opts.colors.popup, a[3]);
    } catch {
      // unstyled popup
    }
    return orig.call(this, ...(a as unknown as never[]));
  });
  return () => { undoOverlays(); undoLineAt(); };
}

type Box = { component?: unknown; rect?: { y: number; height: number }; children?: Box[] };
/**
 * Height of Pi's input dock (tui.children[1..]: pending, status, widgets, editor, widgets, footer) from the
 * last frame's layout (TuiAltScreen.currentLayout, private). One frame old; undefined when unavailable.
 */
export function dockHeight(tui: TUI): number | undefined {
  try {
    const layout = (tui as unknown as { currentLayout?: { root?: Box; height?: number } }).currentLayout;
    if (!layout?.root || typeof layout.height !== "number") return undefined;
    const dock = new Set<unknown>(tui.children.slice(1));
    let top = Infinity;
    const visit = (b: Box) => {
      if (dock.has(b.component) && b.rect) top = Math.min(top, b.rect.y);
      for (const c of b.children ?? []) visit(c);
    };
    visit(layout.root);
    return top === Infinity ? undefined : layout.height - top;
  } catch {
    return undefined;
  }
}
