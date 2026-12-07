import { test } from "node:test";
import assert from "node:assert/strict";
import { VStack } from "@earendil-works/pi-tui";
import { dockHeight, installDialogPatches } from "../src/pi-internals.ts";
import { createFakeTui } from "./helpers/fake-terminal.ts";

const FG = "\x1b[38;2;200;200;200m";
const DIMMED = "38;2;100;100;100";
const POPUP_BG = "48;2;48;48;56";
const ROWS = 10;
type Dim = "none" | "all" | "aboveDock";

/** Every row: "S" x10 (sidebar), then "B"s, all in a truecolor fg; one centred overlay "POPUP". */
function setup(opts: { dim: Dim; popup: boolean; dimSidebar?: boolean; overlay?: boolean; truecolor?: boolean; dock?: number }) {
  const fake = createFakeTui(40, ROWS);
  fake.tui.setLayoutRoot({ render: (w: number) => Array.from({ length: ROWS }, () => `${FG}${"S".repeat(10)}${"B".repeat(w - 10)}\x1b[0m`), invalidate() {} });
  if (opts.overlay !== false) fake.tui.showOverlay({ render: () => ["POPUP"], invalidate() {} }, { width: 12, anchor: "center" });
  fake.tui.start();
  const raw = () => { fake.tui.renderNow(true); return fake.tui.getScreenLines(); };
  const before = raw();
  const uninstall = installDialogPatches(fake.tui, {
    state: () => ({ dim: opts.dim, popup: opts.popup }),
    colors: { base: { r: 0, g: 0, b: 0 }, popup: { r: 48, g: 48, b: 56 } },
    sidebarCols: () => 10,
    dimSidebar: opts.dimSidebar ?? true,
    dockHeight: () => ("dock" in opts ? opts.dock : 3),
    truecolor: opts.truecolor ?? true,
  });
  return { tui: fake.tui, raw, before, uninstall };
}
const popupRow = (lines: string[]) => lines.find((l) => l.includes("POPUP"))!;

test("overlay dialog: base rows dimmed, overlay row has popup bg and is not dimmed", () => {
  const { raw } = setup({ dim: "all", popup: true });
  const lines = raw();
  for (const l of lines.filter((l) => !l.includes("POPUP"))) assert.ok(l.includes(DIMMED), JSON.stringify(l));
  const row = popupRow(lines);
  const popupPart = row.slice(row.indexOf(POPUP_BG));
  assert.ok(row.includes(POPUP_BG), JSON.stringify(row));
  assert.ok(!/\x1b\[2m/.test(popupPart.slice(0, popupPart.indexOf("POPUP"))), JSON.stringify(row));
});

test("dimSidebar false: sidebar columns unchanged", () => {
  const { raw } = setup({ dim: "all", popup: true, dimSidebar: false });
  for (const l of raw()) {
    const side = l.slice(0, l.indexOf("S".repeat(10)) + 10);
    assert.ok(side.includes(FG) && !side.includes(DIMMED) && !side.includes("\x1b[2m"), JSON.stringify(l));
    assert.ok(l.includes(DIMMED), JSON.stringify(l));
  }
});

test("aboveDock: last dockHeight rows unchanged, rows above dimmed", () => {
  const { raw, before } = setup({ dim: "aboveDock", popup: false, overlay: false });
  const lines = raw();
  assert.deepEqual(lines.slice(-3), before.slice(-3));
  for (const l of lines.slice(0, -3)) assert.ok(l.includes(DIMMED), JSON.stringify(l));
});

test("state none: output identical to unpatched", () => {
  const { raw, before } = setup({ dim: "none", popup: false });
  assert.deepEqual(raw(), before);
});

test("uninstall restores the original methods and output", () => {
  const { tui, raw, before, uninstall } = setup({ dim: "all", popup: true });
  assert.notDeepEqual(raw(), before);
  uninstall();
  assert.ok(!Object.hasOwn(tui, "compositeOverlays") && !Object.hasOwn(tui, "compositeLineAt"));
  assert.deepEqual(raw(), before);
});

test("uninstall leaves a later patch in place", () => {
  const { tui, uninstall } = setup({ dim: "all", popup: true });
  const t = tui as unknown as { compositeOverlays: unknown };
  const theirs = function () { return []; };
  t.compositeOverlays = theirs;
  uninstall();
  assert.equal(t.compositeOverlays, theirs);
});

test("works through Pi's tui reference proxy", async () => {
  const url = new URL("../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/tui-renderer.js", import.meta.url);
  const { createInteractiveTuiReference } = await import(url.href);
  const fake = createFakeTui(40, ROWS);
  fake.tui.setLayoutRoot({ render: () => [`${FG}x\x1b[0m`], invalidate() {} });
  fake.tui.start();
  const proxy = createInteractiveTuiReference(() => fake.tui);
  const uninstall = installDialogPatches(proxy, {
    state: () => ({ dim: "all", popup: false }), colors: { base: { r: 0, g: 0, b: 0 }, popup: { r: 0, g: 0, b: 0 } },
    sidebarCols: () => 0, dimSidebar: true, dockHeight: () => 0, truecolor: true,
  });
  fake.tui.renderNow(true);
  assert.ok(fake.tui.getScreenLines()[0].includes(DIMMED));
  uninstall();
  assert.ok(!Object.hasOwn(fake.tui, "compositeOverlays") && !Object.hasOwn(fake.tui, "compositeLineAt"));
});

test("missing methods: no-op uninstall", () => {
  const uninstall = installDialogPatches({} as never, {
    state: () => ({ dim: "all", popup: true }), colors: { base: { r: 0, g: 0, b: 0 }, popup: { r: 0, g: 0, b: 0 } },
    sidebarCols: () => 0, dimSidebar: true, dockHeight: () => 0, truecolor: true,
  });
  uninstall();
});

test("no truecolor: base rows faint without mixing, overlay gets no popup bg", () => {
  const { raw } = setup({ dim: "all", popup: true, truecolor: false });
  const lines = raw();
  for (const l of lines.filter((l) => !l.includes("POPUP"))) assert.ok(l.includes("\x1b[2m") && !l.includes(DIMMED), JSON.stringify(l));
  assert.ok(!popupRow(lines).includes(POPUP_BG));
});

test("aboveDock with unknown dock height: nothing dimmed", () => {
  const { raw, before } = setup({ dim: "aboveDock", popup: false, overlay: false, dock: undefined });
  assert.deepEqual(raw(), before);
});

test("dockHeight reads Pi's last layout of tui.children[1..]", () => {
  const fake = createFakeTui(40, ROWS);
  const rows = (n: number) => ({ render: () => Array.from({ length: n }, () => "d"), invalidate() {} });
  const [transcript, a, b] = [rows(1), rows(2), rows(3)];
  for (const c of [transcript, a, b]) fake.tui.addChild(c);
  fake.tui.setLayoutRoot(new VStack([{ component: transcript, basis: 0, grow: 1, minSize: 1 }, { component: new VStack([{ component: a }, { component: b }]), basis: "auto" }]));
  assert.equal(dockHeight(fake.tui), undefined);
  fake.tui.start();
  fake.tui.renderNow(true);
  assert.equal(dockHeight(fake.tui), 5);
});

test("dimSidebar false, sidebar on the right: last sidebar columns unchanged, rest dimmed", () => {
  const fake = createFakeTui(40, ROWS);
  fake.tui.setLayoutRoot({ render: (w: number) => Array.from({ length: ROWS }, () => `${FG}${"B".repeat(w - 10)}${FG}${"S".repeat(10)}\x1b[0m`), invalidate() {} });
  fake.tui.start();
  installDialogPatches(fake.tui, {
    state: () => ({ dim: "all", popup: false }),
    colors: { base: { r: 0, g: 0, b: 0 }, popup: { r: 48, g: 48, b: 56 } },
    sidebarCols: () => 10, sidebarPosition: "right", dimSidebar: false, dockHeight: () => 0, truecolor: true,
  });
  fake.tui.renderNow(true);
  for (const l of fake.tui.getScreenLines()) {
    const side = l.slice(l.lastIndexOf(FG));
    assert.ok(side.includes("S".repeat(10)) && !side.includes(DIMMED) && !side.includes("\x1b[2m"), JSON.stringify(l));
    assert.ok(l.slice(0, l.lastIndexOf(FG)).includes(DIMMED), JSON.stringify(l));
  }
});
