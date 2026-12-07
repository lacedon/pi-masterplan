import { TuiAltScreen } from "@earendil-works/pi-tui";

const ANSI = /\x1b\[[0-9;]*m|\x1b\]8;;\x07/g;

class FakeTerm {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  onInput: (d: string) => void = () => {};
  onResize: () => void = () => {};
  constructor(columns: number, rows: number) { this.columns = columns; this.rows = rows; }
  start(onInput: (d: string) => void, onResize: () => void) { this.onInput = onInput; this.onResize = onResize; }
  stop() {}
  drainInput() { return Promise.resolve(); }
  write() {}
  moveBy() {}
  hideCursor() {}
  showCursor() {}
  clearLine() {}
  clearFromCursor() {}
  clearScreen() {}
  setTitle() {}
  setProgress() {}
  setProgramStatus() {}
}

/** Real pi-tui TuiAltScreen over a fake Terminal (port of the spike harness). */
export function createFakeTui(cols: number, rows: number) {
  const term = new FakeTerm(cols, rows);
  const tui = new TuiAltScreen(term as never, false, undefined, {});
  return {
    tui,
    /** screen lines with ANSI stripped, 1 string per row */
    screen(): string[] {
      tui.renderNow(true);
      return tui.getScreenLines().map((l: string) => l.replace(ANSI, ""));
    },
    resize(c: number, r: number) { term.columns = c; term.rows = r; term.onResize(); },
    /** left click (press+release), 1-based terminal coordinates */
    mouse(col: number, row: number) {
      term.onInput(`\x1b[<0;${col};${row}M`);
      term.onInput(`\x1b[<0;${col};${row}m`);
    },
  };
}
