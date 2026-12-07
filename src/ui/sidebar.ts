import type { Theme } from "@earendil-works/pi-coding-agent";
import { MouseRegion, truncateToWidth, VStack, type Component } from "@earendil-works/pi-tui";
import { backgroundLines, planSection, sessionSection, statusSection, type MasterplanView, type ViewSource } from "./sections.ts";

const SESSION_LINES = 3;

export interface SidebarOptions {
  sessionsKey: string;
  onSessionsClick: () => void;
  /** rows available to the whole column (terminal rows); leaf components get no height from the layout */
  height: () => number;
  /** called on every frame the sidebar is rendered (visible) */
  onRender?: () => void;
  /** which terminal edge the sidebar sits on; the border is drawn on the edge facing the transcript */
  position?: "left" | "right";
}

/** Pads/cuts a line to `width - 1` columns and adds the border column on the transcript side. */
function bordered(line: string, width: number, theme: Theme, position: "left" | "right" = "left"): string {
  if (width < 2) return truncateToWidth(line, width);
  const bar = theme.fg("border", "│");
  const body = truncateToWidth(line, width - 1, "", true);
  return position === "right" ? bar + body : body + bar;
}

class SidebarBody implements Component {
  private source: ViewSource;
  private theme: Theme;
  private opts: SidebarOptions;
  constructor(source: ViewSource, theme: Theme, opts: SidebarOptions) {
    this.source = source;
    this.theme = theme;
    this.opts = opts;
  }

  render(width: number): string[] {
    try {
      this.opts.onRender?.();
    } catch {
      // never throw into Pi
    }
    const t = this.theme;
    const inner = Math.max(1, width - 3); // 1 left pad, 1 right pad, 1 border column
    let view: MasterplanView | undefined;
    const seg = (fn: (v: MasterplanView) => string[]): string[] => {
      try {
        return fn((view ??= this.source()));
      } catch {
        return [t.fg("dim", "—")];
      }
    };
    const session = seg((v) => sessionSection(v, inner, t, SESSION_LINES));
    const status = seg((v) => [statusSection(v, inner, t)[0], ...backgroundLines(v, inner, t, Math.floor(this.opts.height() / 4))]);
    // body height = column height - 1 button row; 2 blank separator rows
    const planMax = Math.max(1, this.opts.height() - 1 - session.length - status.length - 2);
    const plan = seg((v) => planSection(v, inner, t, Math.max(2, planMax)).slice(0, planMax));
    const lines = [...session, "", ...plan, "", ...status];
    // body height = column height - 1 button row; pad so the border runs the full height
    while (lines.length < this.opts.height() - 1) lines.push("");
    return lines.map((l) => bordered(" " + l, width, t, this.opts.position));
  }

  invalidate(): void {}
}

/** Sidebar column: sections on top, `[ Sessions <key> ]` button on the bottom row. */
export class SidebarColumn extends VStack {
  readonly body: SidebarBody;
  constructor(source: ViewSource, theme: Theme, opts: SidebarOptions) {
    const body = new SidebarBody(source, theme, opts);
    const label = theme.fg("accent", ` [ Sessions ${opts.sessionsKey} ]`);
    const button: Component = { render: (w) => [bordered(label, w, theme, opts.position)], invalidate() {} };
    super([
      { component: body, basis: 0, grow: 1, minSize: 0 },
      {
        component: new MouseRegion(button, (e) => {
          if (e.type !== "click" || e.button !== "left") return undefined;
          opts.onSessionsClick();
          return { handled: true };
        }),
        basis: "auto",
      },
    ]);
    this.body = body;
  }
}
