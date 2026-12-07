import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { dimLine, popupBgLine, resolveColors } from "../src/dim.ts";

const black = { r: 0, g: 0, b: 0 };

test("dimLine mixes truecolor fg toward bg and keeps text", () => {
  const out = dimLine("\x1b[38;2;200;200;200mhi\x1b[0m", black);
  assert.match(out, /38;2;100;100;100/);
  assert.equal(stripTerminalSequences(out), "hi");
});

test("dimLine: basic colour gets faint before the text and after the reset", () => {
  const out = dimLine("\x1b[31mred\x1b[0m x", black);
  assert.ok(/\x1b\[2m[^]*red/.test(out), JSON.stringify(out));
  assert.ok(/\x1b\[0m\x1b\[2m x/.test(out), JSON.stringify(out));
  assert.equal(stripTerminalSequences(out), "red x");
});

test("dimLine: default fg is faint", () => {
  const out = dimLine("abc", black);
  assert.equal(out, "\x1b[2mabc");
});

test("dimLine: 256-colour fg is mixed, low indexes go faint", () => {
  assert.match(dimLine("\x1b[38;5;231mw", black), /38;2;128;128;128/);
  assert.equal(dimLine("\x1b[38;5;1mr", black), "\x1b[2m\x1b[38;5;1mr");
});

test("popupBgLine: bg after every reset, padded to width", () => {
  const bg = { r: 48, g: 48, b: 56 };
  const BG = "\x1b[48;2;48;48;56m";
  const out = popupBgLine("\x1b[1ma\x1b[0mb\x1b[49mc", bg, 10);
  assert.ok(out.startsWith(BG));
  assert.ok(out.includes(`\x1b[0m${BG}b`) && out.includes(`\x1b[49m${BG}c`), JSON.stringify(out));
  assert.equal(visibleWidth(out), 10);
});

test("resolveColors: terminal background, popup lighter on dark", async () => {
  const tui = { queryTerminalColors: async () => ({ background: { r: 10, g: 10, b: 10 } }) } as never;
  const c = await resolveColors(tui, { appearance: "light" } as never);
  assert.deepEqual(c.base, { r: 10, g: 10, b: 10 });
  assert.ok(c.popup.r > 10);
});

test("resolveColors: appearance fallback, popup darker on light", async () => {
  const tui = { queryTerminalColors: async () => ({}) } as never;
  const c = await resolveColors(tui, { appearance: "light" } as never);
  assert.deepEqual(c.base, { r: 255, g: 255, b: 255 });
  assert.ok(c.popup.r < 255);
  const d = await resolveColors({ queryTerminalColors: () => Promise.reject(new Error("x")) } as never, { appearance: "dark" } as never);
  assert.deepEqual(d.base, { r: 30, g: 30, b: 30 });
});

test("dimLine without truecolor: colours kept, everything faint", () => {
  const out = dimLine("\x1b[38;2;200;200;200mhi\x1b[0m x", black, 0.5, false);
  assert.ok(!out.includes("100;100;100") && !out.includes("\x1b[22m"), JSON.stringify(out));
  assert.ok(out.startsWith("\x1b[2m\x1b[38;2;200;200;200m") && out.includes("\x1b[0m\x1b[2m x"), JSON.stringify(out));
});

test("dimLine: default-fg text before a truecolor code is faint", () => {
  const out = dimLine("abc\x1b[38;2;200;200;200mx", black);
  assert.ok(out.startsWith("\x1b[2mabc"), JSON.stringify(out));
});
