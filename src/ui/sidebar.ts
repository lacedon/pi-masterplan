import type { Theme } from "@earendil-works/pi-coding-agent";
import { MouseRegion, truncateToWidth, VStack, type Component } from "@earendil-works/pi-tui";
import { backgroundLines, planSection, sessionSection, statusSection, type CockpitView, type ViewSource } from "./sections.ts";

const SESSION_LINES = 3;

export interface SidebarOptions {
  sessionsKey: string;
  onSessionsClick: () => void;
  /** rows available to the whole column (terminal rows); leaf components get no height from the layout */
  height: () => number;
  /** called on every frame the sidebar is rendered (visible) */
  onRender?: () => void;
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
    const inner = Math.max(1, width - 2);
    let view: CockpitView | undefined;
    const seg = (fn: (v: CockpitView) => string[]): string[] => {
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
    return [...session, "", ...plan, "", ...status].map((l) => truncateToWidth(" " + l, width));
  }

  invalidate(): void {}
}

/** Left column: sections on top, `[ Sessions <key> ]` button on the bottom row. */
export class SidebarColumn extends VStack {
  readonly body: SidebarBody;
  constructor(source: ViewSource, theme: Theme, opts: SidebarOptions) {
    const body = new SidebarBody(source, theme, opts);
    const label = theme.fg("accent", ` [ Sessions ${opts.sessionsKey} ]`);
    const button: Component = { render: (w) => [truncateToWidth(label, w)], invalidate() {} };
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
