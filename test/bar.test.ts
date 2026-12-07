import { test } from "node:test";
import assert from "node:assert/strict";
import { Text, VStack, MouseRegion, visibleWidth } from "@earendil-works/pi-tui";
import { BarComponent } from "../src/ui/bar.ts";
import type { MasterplanView } from "../src/ui/sections.ts";
import type { DockItem } from "../src/dock.ts";
import { createFakeTui } from "./helpers/fake-terminal.ts";

const theme = { fg: (_c: string, s: string) => s, bold: (s: string) => s } as never;
const item = (i: number, kind: DockItem["kind"] = "subagent"): DockItem => ({ id: `${i}`, kind, title: `job${i}`, since: 0 });
const view = (over: Partial<MasterplanView> = {}): MasterplanView => ({
  sessionName: "My session",
  plan: [
    { id: "1", content: "a", status: "completed" },
    { id: "2", content: "b", status: "completed" },
    { id: "3", content: "c", status: "completed" },
    { id: "4", content: "doing", status: "in_progress" },
    { id: "5", content: "e", status: "pending" },
    { id: "6", content: "f", status: "pending" },
    { id: "7", content: "g", status: "pending" },
  ],
  primary: { label: "Thinking", since: 0 },
  background: [item(1), item(2), item(3, "terminal")],
  now: 12_000,
  ...over,
});
const bar = (v: MasterplanView, onClick = () => {}, expanded = false) =>
  new BarComponent(() => v, theme, { sessionsKey: "alt+o", onSessionsClick: onClick, expanded: () => expanded });

test("collapsed bar: 4 lines, name/status/button, plan + counts", () => {
  const v = view({ background: [item(1), item(2), item(3, "terminal")] });
  const l = bar(v).render(100);
  assert.equal(l.length, 4);
  assert.ok(l[0].startsWith("╭") && l[3].startsWith("╰"));
  for (const x of l) assert.equal(visibleWidth(x), 100);
  assert.match(l[1], /My session.*Thinking 12s.*\[Sessions alt\+o\]/);
  assert.match(l[2], /3\/7 ▸/);
  assert.match(l[2], /2 sub-agents · 1 terminal/);
});

test("no background items: counts omitted; singular forms", () => {
  assert.doesNotMatch(bar(view({ background: [] })).render(100)[2], /sub-agent|terminal/);
  assert.match(bar(view({ background: [item(1), item(2, "terminal")] })).render(100)[2], /1 sub-agent · 1 terminal/);
});

test("unnamed session shows New session", () => {
  assert.match(bar(view({ sessionName: "" })).render(100)[1], /New session/);
});

test("expanded with 3 items: 6 lines, 1 item + '+2 more'", () => {
  const b = bar(view({ background: [item(1), item(2), item(3)] }), undefined, true);
  const l = b.render(100);
  assert.equal(l.length, 6);
  assert.match(l[3], /job1/);
  assert.match(l[4], /\+2 more/);
});

test("expanded with 2 items shows both, with none stays 4 lines", () => {
  const b = bar(view({ background: [item(1), item(2)] }), undefined, true);
  assert.equal(b.render(100).length, 6);
  assert.doesNotMatch(b.render(100).join("\n"), /more/);
  const e = bar(view({ background: [] }), undefined, true);
  assert.equal(e.render(100).length, 4);
});

test("bar at narrow width", () => {
  const l = bar(view({ sessionName: "A very long session name that cannot fit" })).render(40);
  for (const x of l) assert.equal(visibleWidth(x), 40);
  assert.match(l[1], /\[alt\+o\]/);
  assert.doesNotMatch(l[1], /Sessions/);
  assert.match(l[1], /…/);
});

test("a throwing section renders — without throwing", () => {
  const v = view();
  Object.defineProperty(v, "plan", { get() { throw new Error("boom"); } });
  const l = bar(v).render(100);
  assert.equal(l.length, 4);
  assert.match(l[2], /—/);
  const dead = new BarComponent(() => { throw new Error("x"); }, theme, { sessionsKey: "alt+o", onSessionsClick() {} });
  assert.equal(dead.render(60).length, 4);
});

test("click on the button (row 1) in a real fullscreen TUI opens sessions; elsewhere does not", () => {
  let clicks = 0;
  const b = bar(view(), () => clicks++);
  const { tui, screen, mouse } = createFakeTui(100, 10);
  tui.setLayoutRoot(new VStack([
    { component: new Text("transcript", 0, 0), basis: 0, grow: 1, minSize: 1 },
    { component: new MouseRegion(b, (e) => b.handleMouse(e)), basis: "auto" },
  ]));
  tui.start();
  const rows = screen();
  const top = rows.findIndex((r) => r.startsWith("╭")); // 0-based screen row of the bar
  assert.ok(top >= 0);
  const col = rows[top + 1].indexOf("[Sessions") + 3;
  mouse(col, top + 2); // 1-based: content row 1
  assert.equal(clicks, 1);
  mouse(5, top + 2);
  mouse(col, top + 3);
  assert.equal(clicks, 1);
});
