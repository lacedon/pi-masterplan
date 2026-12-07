// ANSI line transforms for dialog styling: dim the background, give popups a solid background.
import { colorToRgb, mixColors, rgbColor, visibleWidth, type RgbColor, type TUI } from "@earendil-works/pi-tui";

export type RGB = RgbColor;
export interface DialogColors { base: RGB; popup: RGB }

const SGR = /\x1b\[([0-9;]*)m/g;
const CUBE = [0, 95, 135, 175, 215, 255];

const mix = (c: RGB, to: RGB, amount: number): RGB => {
  const m = colorToRgb(mixColors(rgbColor(c.r, c.g, c.b), rgbColor(to.r, to.g, to.b), amount, "srgb"));
  return { r: Math.round(m.r), g: Math.round(m.g), b: Math.round(m.b) };
};

/** xterm 256-colour index → RGB; undefined for 0–15 (palette unknown). */
function rgb256(n: number): RGB | undefined {
  if (n < 16) return undefined;
  if (n >= 232) { const v = 8 + (n - 232) * 10; return { r: v, g: v, b: v }; }
  n -= 16;
  return { r: CUBE[Math.floor(n / 36)], g: CUBE[Math.floor(n / 6) % 6], b: CUBE[n % 6] };
}

/**
 * 50% opacity emulation: truecolor/256 colours are mixed toward `bg`; default and basic 16-colour
 * foregrounds get faint (SGR 2), which is dropped while a mixed foreground is active.
 * Without truecolor nothing is mixed and the whole line is faint.
 */
export function dimLine(line: string, bg: RGB, amount = 0.5, truecolor = true): string {
  let faint = false; // our faint is active
  let bold = false;
  let mixedFg = false;
  const fix = () => {
    if (!mixedFg && !faint) { faint = true; return "\x1b[2m"; }
    if (mixedFg && faint) { faint = false; return `\x1b[22m${bold ? "\x1b[1m" : ""}`; }
    return "";
  };
  if (!truecolor) return "\x1b[2m" + line.replace(SGR, (m, p: string) => (p === "" || p.split(";").some((x) => x === "0" || x === "22") ? m + "\x1b[2m" : m));
  const prefix = fix(); // line start: default fg
  const body = line.replace(SGR, (_m, p: string) => {
    const a = p === "" ? ["0"] : p.split(";");
    const out: (string | number)[] = [];
    for (let i = 0; i < a.length; i++) {
      const n = Number(a[i]);
      if ((n === 38 || n === 48) && (a[i + 1] === "2" || a[i + 1] === "5")) {
        const c = a[i + 1] === "2" ? { r: +a[i + 2], g: +a[i + 3], b: +a[i + 4] } : rgb256(+a[i + 2]);
        if (c) {
          const m = mix(c, bg, amount);
          out.push(n, 2, m.r, m.g, m.b);
        } else out.push(n, 5, a[i + 2]);
        if (n === 38) mixedFg = !!c;
        i += a[i + 1] === "2" ? 4 : 2;
        continue;
      }
      if (n === 0) faint = bold = mixedFg = false;
      else if (n === 22) faint = bold = false;
      else if (n === 1) bold = true;
      else if (n === 2) faint = true;
      else if (n === 39 || (n >= 30 && n <= 37) || (n >= 90 && n <= 97)) mixedFg = false;
      out.push(a[i]);
    }
    return `\x1b[${out.join(";")}m${fix()}`;
  });
  return prefix + body;
}

/** Solid popup background: re-applied after every reset, padded to `width`. */
export function popupBgLine(line: string, bg: RGB, width: number): string {
  const BG = `\x1b[48;2;${bg.r};${bg.g};${bg.b}m`;
  const body = line.replace(SGR, (m, p: string) => {
    const a = p.split(";");
    return p === "" || a.includes("0") || a.includes("49") ? m + BG : m;
  });
  return BG + body + " ".repeat(Math.max(0, width - visibleWidth(line))) + "\x1b[49m";
}

export function appearanceColors(appearance: string | undefined): DialogColors {
  return withPopup(appearance === "light" ? { r: 255, g: 255, b: 255 } : { r: 30, g: 30, b: 30 });
}

function withPopup(base: RGB): DialogColors {
  const dark = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b < 128;
  return { base, popup: dark ? mix(base, { r: 255, g: 255, b: 255 }, 0.08) : mix(base, { r: 0, g: 0, b: 0 }, 0.06) };
}

/** Terminal background when reported, else the theme appearance guess. Never rejects. */
export async function resolveColors(tui: TUI, theme: { appearance?: string }): Promise<DialogColors> {
  try {
    const bg = (await tui.queryTerminalColors({ timeoutMs: 200 })).background;
    if (bg) return withPopup(bg);
  } catch {
    // fall through to the guess
  }
  return appearanceColors(theme.appearance);
}
