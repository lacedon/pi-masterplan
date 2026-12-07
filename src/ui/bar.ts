import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { backgroundLines, countsText, planSection, sessionSection, statusSection, type MasterplanView, type ViewSource } from "./sections.ts";

const MAX_EXTRA = 2;
const FULL_BUTTON_MIN_WIDTH = 60;
const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - visibleWidth(s)));

export interface BarOptions {
  sessionsKey: string;
  onSessionsClick: () => void;
  /** read per render so the state survives Pi re-invoking the widget factory */
  expanded?: () => boolean;
  /** true while the sidebar is active and visible at the current width */
  hidden?: () => boolean;
}

export class BarComponent implements Component {
  private buttonCols: [number, number] = [0, 0]; // [start, end) of the button on content row 1
  private source: ViewSource;
  private theme: Theme;
  private opts: BarOptions;

  constructor(source: ViewSource, theme: Theme, opts: BarOptions) {
    this.source = source;
    this.theme = theme;
    this.opts = opts;
  }

  render(width: number): string[] {
    try {
      if (this.opts.hidden?.()) return [];
    } catch {
      // fall through to the bar
    }
    const t = this.theme;
    const border = (s: string) => t.fg("dim", s);
    const inner = Math.max(0, width - 4);
    let view: MasterplanView | undefined;
    const get = () => (view ??= this.source()); // a throwing source is retried (and fails) per segment
    const seg = (fn: (v: MasterplanView) => string[] | string): string[] => {
      try {
        const r = fn(get());
        return typeof r === "string" ? [r] : r;
      } catch {
        return [t.fg("dim", "—")];
      }
    };
    const row = (content: string) => border("│ ") + pad(truncateToWidth(content, inner), inner) + border(" │");

    const label = inner >= FULL_BUTTON_MIN_WIDTH - 4 ? `[Sessions ${this.opts.sessionsKey}]` : `[${this.opts.sessionsKey}]`;
    const button = t.fg("accent", label);
    const status = seg((v) => statusSection(v, inner, t)[0]);
    const nameW = inner - label.length - visibleWidth(status[0]) - 4;
    const name = seg((v) => sessionSection(v, Math.max(1, nameW), t, 1)[0]);
    const left = `${name[0]}  ${status[0]}`;
    const line1 = pad(truncateToWidth(left, inner - label.length - 1), inner - label.length) + button;
    this.buttonCols = [2 + inner - label.length, 2 + inner];

    const counts = seg((v) => countsText(v.background));
    const countsStr = counts[0];
    const plan = seg((v) => planSection(v, Math.max(1, inner - visibleWidth(countsStr) - 2), t, 1)[0]);
    const line2 = countsStr
      ? pad(truncateToWidth(plan[0], inner - visibleWidth(countsStr) - 1), inner - visibleWidth(countsStr)) + t.fg("muted", countsStr)
      : plan[0];

    const extra = this.opts.expanded?.() ? seg((v) => backgroundLines(v, inner, t, MAX_EXTRA)).filter((l) => l !== "") : [];
    const top = border("╭" + "─".repeat(Math.max(0, width - 2)) + "╮");
    const bottom = border("╰" + "─".repeat(Math.max(0, width - 2)) + "╯");
    return [top, row(line1), row(line2), ...extra.map(row), bottom].map((l) => truncateToWidth(l, width, "", true));
  }

  /** Click on the button's columns of the first content row (row index 1) opens sessions. */
  handleMouse(ev: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (ev.type !== "click" || ev.button !== "left" || ev.y !== 1) return undefined;
    if (ev.x < this.buttonCols[0] || ev.x >= this.buttonCols[1]) return undefined;
    this.opts.onSessionsClick();
    return { handled: true };
  }

  invalidate(): void {}
}
