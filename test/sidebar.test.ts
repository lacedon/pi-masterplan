import { test } from "node:test";
import assert from "node:assert/strict";
import { Text, VStack, type Component } from "@earendil-works/pi-tui";
import { SidebarColumn } from "../src/ui/sidebar.ts";
import { BarComponent } from "../src/ui/bar.ts";
import { sessionSection, type MasterplanView } from "../src/ui/sections.ts";
import { currentRoot, selfCheck, unwrapLayoutRoot, wrapLayoutRoot } from "../src/pi-internals.ts";
import { createFakeTui } from "./helpers/fake-terminal.ts";

const theme = { fg: (_c: string, s: string) => s, bold: (s: string) => s } as never;
const view = (over: Partial<MasterplanView> = {}): MasterplanView => ({
  sessionName: "",
  plan: [
    { id: "1", content: "first", status: "completed" },
    { id: "2", content: "second", status: "in_progress" },
  ],
  primary: { label: "Thinking", since: 0 },
  background: [],
  now: 3000,
  ...over,
});

/** Renders one full-width row of "R" so the screen shows where and how wide the root column is. */
const probe: Component = { render: (w) => ["R".repeat(w)], invalidate() {} };

function setup(cols = 140, rows = 40, v: MasterplanView = view()) {
  const fake = createFakeTui(cols, rows);
  const root = new VStack([{ component: new Text("", 0, 0), basis: 0, grow: 1, minSize: 0 }, { component: probe, basis: "auto" }]);
  fake.tui.setLayoutRoot(root);
  let clicks = 0;
  let visible = true;
  const sidebar = new SidebarColumn(() => v, theme, { sessionsKey: "alt+o", onSessionsClick: () => clicks++, height: () => fake.tui.terminal.rows });
  const handle = wrapLayoutRoot(fake.tui, sidebar, { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => visible });
  fake.tui.start();
  const rootRow = () => fake.screen().find((l) => l.includes("R"))!;
  return { ...fake, root, handle, rootRow, clicks: () => clicks, setVisible: (b: boolean) => { visible = b; } };
}

test("wrap at 140: sidebar in cols 0–31, root at col 32 with width 108", () => {
  const { screen, rootRow, handle } = setup();
  assert.ok(!("error" in handle));
  const s = screen();
  assert.equal(s.length, 40);
  assert.ok(s.some((l) => l.slice(0, 32).includes("New session")));
  assert.equal(s[39].slice(0, 31).trim(), "[ Sessions alt+o ]");
  const r = rootRow();
  assert.equal(r.indexOf("R"), 32);
  assert.equal(r.trimEnd().length - 32, 108);
});

test("wrap at 200: root capped at 120, cols 152–199 empty", () => {
  const { screen, rootRow } = setup(200);
  const r = rootRow();
  assert.equal(r.indexOf("R"), 32);
  assert.equal(r.trimEnd().length, 152);
  for (const l of screen()) assert.equal(l.slice(152).trim(), "");
});

test("resize below sidebarMinTerminalWidth hides the sidebar; root at col 0, width 90", () => {
  const { screen, rootRow, resize } = setup();
  resize(90, 40);
  const r = rootRow();
  assert.equal(r.indexOf("R"), 0);
  assert.equal(r.trimEnd().length, 90);
  assert.ok(!screen().some((l) => l.includes("Sessions")));
});

test("toggled off: sidebar hidden, root still capped", () => {
  const { rootRow, setVisible, tui } = setup(200);
  setVisible(false);
  tui.requestRender(true);
  const r = rootRow();
  assert.equal(r.indexOf("R"), 0);
  assert.equal(r.trimEnd().length, 120);
});

test("click on the button row calls onClick once; elsewhere not", () => {
  const { screen, mouse, clicks } = setup();
  screen();
  mouse(5, 40);
  assert.equal(clicks(), 1);
  mouse(5, 10);
  mouse(60, 40);
  assert.equal(clicks(), 1);
});

test("sidebar sections: plan uses the remaining height, status after it, button at the bottom", () => {
  const plan = Array.from({ length: 50 }, (_, i) => ({ id: `${i}`, content: `task${i}`, status: i === 20 ? "in_progress" as const : "pending" as const }));
  const v = view({ sessionName: "Name", plan, background: [{ id: "a", kind: "subagent", title: "job", since: 0 }] });
  const lines = new SidebarColumn(() => v, theme, { sessionsKey: "alt+o", onSessionsClick() {}, height: () => 20 }).body.render(32);
  assert.ok(lines.length <= 19);
  assert.match(lines[0], /Name/);
  assert.ok(lines.some((l) => /▸ task20/.test(l)));
  assert.ok(lines.some((l) => /\+\d+ more/.test(l)));
  const status = lines.findIndex((l) => /Thinking 3s/.test(l));
  assert.ok(status > lines.findIndex((l) => /task20/.test(l)));
  assert.match(lines[status + 1], /job/);
});

test("session name wraps to at most 3 lines", () => {
  const name = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda";
  const l = sessionSection(view({ sessionName: name }), 12, theme, 3);
  assert.equal(l.length, 3);
  assert.match(l[2].replace(/\x1b\[[0-9;]*m/g, ""), /^epsilon zet…$/);
  assert.equal(sessionSection(view({ sessionName: name }), 12, theme, 1).length, 1);
});

test("isViewportTUI false or root without layout-node symbol → error", () => {
  const sb = new Text("x", 0, 0);
  const opts = { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => true };
  assert.deepEqual(wrapLayoutRoot({} as never, sb, opts), { error: "regular mode" });
  const { tui } = createFakeTui(140, 40);
  tui.setLayoutRoot(new Text("leaf", 0, 0));
  assert.ok("error" in wrapLayoutRoot(tui, sb, opts));
});

test("unwrap restores the original; after a foreign setLayoutRoot it leaves it alone", () => {
  const { tui, root, handle } = setup();
  assert.ok(!("error" in handle));
  unwrapLayoutRoot(tui, handle);
  assert.equal(currentRoot(tui), root);
  const again = wrapLayoutRoot(tui, new Text("s", 0, 0), { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => true });
  assert.ok(!("error" in again));
  const foreign = new VStack([]);
  tui.setLayoutRoot(foreign);
  unwrapLayoutRoot(tui, again);
  assert.equal(currentRoot(tui), foreign);
});

test("selfCheck passes with the sidebar rendered, fails without it", () => {
  const { tui, screen } = setup();
  screen();
  assert.equal(selfCheck(tui, 32), true);
  const plain = createFakeTui(140, 40);
  plain.tui.setLayoutRoot(new VStack([{ component: probe, basis: "auto" }]));
  plain.tui.start();
  plain.screen();
  assert.equal(selfCheck(plain.tui, 32), false);
});

test("bar renders [] while hidden() is true", () => {
  let hidden = true;
  const b = new BarComponent(() => view(), theme, { sessionsKey: "alt+o", onSessionsClick() {}, hidden: () => hidden });
  assert.deepEqual(b.render(100), []);
  hidden = false;
  assert.equal(b.render(100).length, 4);
});

test("bar layout wrap (sidebar never visible): root at col 0 capped at transcriptMaxWidth, no sidebar", () => {
  const fake = createFakeTui(200, 40);
  fake.tui.setLayoutRoot(new VStack([{ component: probe, basis: "auto" }]));
  const sidebar = new SidebarColumn(() => view(), theme, { sessionsKey: "alt+o", onSessionsClick() {}, height: () => 40 });
  const handle = wrapLayoutRoot(fake.tui, sidebar, { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => false });
  assert.ok(!("error" in handle));
  fake.tui.start();
  const s = fake.screen();
  const r = s.find((l) => l.includes("R"))!;
  assert.equal(r.indexOf("R"), 0);
  assert.equal(r.trimEnd().length, 120);
  assert.ok(!s.some((l) => l.includes("Sessions") || l.includes("New session")));
});

test("no layout root set: wrap errors instead of wrapping the first child", () => {
  const { tui } = createFakeTui(140, 40);
  tui.addChild(new VStack([{ component: probe, basis: "auto" }]));
  const r = wrapLayoutRoot(tui, new Text("s", 0, 0), { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => true });
  assert.deepEqual(r, { error: "layout root unavailable" });
  assert.equal(currentRoot(tui), undefined);
});

function setupRight(cols: number, rows = 40) {
  const fake = createFakeTui(cols, rows);
  const root = new VStack([{ component: new Text("", 0, 0), basis: 0, grow: 1, minSize: 0 }, { component: probe, basis: "auto" }]);
  fake.tui.setLayoutRoot(root);
  let visible = true;
  const sidebar = new SidebarColumn(() => view(), theme, { sessionsKey: "alt+o", onSessionsClick: () => {}, height: () => fake.tui.terminal.rows, position: "right" });
  const handle = wrapLayoutRoot(fake.tui, sidebar, { sidebarWidth: 32, maxWidth: 120, minTerminalWidth: 100, isVisible: () => visible, position: "right" });
  fake.tui.start();
  const rootRow = () => fake.screen().find((l) => l.includes("R"))!;
  return { ...fake, handle, rootRow, setVisible: (b: boolean) => { visible = b; } };
}

test("right at 200: root cols 0–119, empty 120–167, sidebar pinned to cols 168–199", () => {
  const { screen, rootRow, tui } = setupRight(200);
  const r = rootRow();
  assert.equal(r.indexOf("R"), 0);
  assert.equal(r.slice(0, 120), "R".repeat(120));
  const s = screen();
  for (const l of s) assert.equal(l.slice(120, 168).trim(), "");
  assert.ok(s.some((l) => l.slice(168).includes("New session")));
  assert.equal(s[39].slice(169).trim(), "[ Sessions alt+o ]");
  assert.equal(selfCheck(tui, 32, "right"), true);
  assert.equal(selfCheck(tui, 32, "left"), false);
});

test("right at 140: root cols 0–107, sidebar cols 108–139", () => {
  const { screen, rootRow } = setupRight(140);
  const r = rootRow();
  assert.equal(r.slice(0, 108), "R".repeat(108));
  assert.equal(r[108], "│"); // sidebar border
  assert.equal(screen()[39].slice(109).trim(), "[ Sessions alt+o ]");
});

test("right, toggled off: root at col 0 capped at 120, nothing on the right", () => {
  const { screen, rootRow, setVisible, tui } = setupRight(200);
  setVisible(false);
  tui.requestRender(true);
  assert.equal(rootRow().trimEnd().length, 120);
  for (const l of screen()) assert.equal(l.slice(120).trim(), "");
});

test("border: left sidebar has │ in its last column on every row", () => {
  const { screen } = setup(140);
  for (const l of screen()) assert.equal(l[31], "│", JSON.stringify(l));
});

test("border: right sidebar has │ in its first column on every row", () => {
  const { screen } = setupRight(200);
  for (const l of screen()) assert.equal(l[168], "│", JSON.stringify(l));
});
