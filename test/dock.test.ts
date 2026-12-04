import { test } from "node:test";
import assert from "node:assert/strict";
import { DOCK_KEY, DockReader } from "../src/dock.ts";

const g = globalThis as Record<symbol, unknown>;
const setup = (m: Map<string, unknown>, ui: object) => {
  const wm = new WeakMap<object, unknown>();
  wm.set(ui, m);
  g[DOCK_KEY] = wm;
};

test("reads subagents and terminals with stable since", () => {
  const ui = {};
  let t = 10;
  const sub = { id: "s1", label: "Subagent", title: "scout", detail: "bash · 4s", state: "active" };
  const term = { id: "t1", label: "Terminal", title: "npm test", detail: "0s · ok" };
  const m = new Map<string, unknown>([
    ["subagents", [sub]], ["background-terminals", [term]],
    ["task-list", [{ id: "x", label: "Task", title: "x" }]],
  ]);
  setup(m, ui);
  const r = new DockReader(() => t);
  const a = r.read(ui);
  assert.equal(a.length, 2);
  assert.equal(a[0].activity, "bash");
  assert.equal(a[0].kind, "subagent");
  assert.equal(a[1].activity, undefined);
  t = 50;
  assert.deepEqual(r.read(ui).map((i) => i.since), [10, 10]);
  m.set("subagents", []);
  assert.equal(r.read(ui).length, 1);
  m.set("subagents", [sub]);
  assert.equal(r.read(ui).find((i) => i.id === "s1")?.since, 50);
});

test("readDock tolerates garbage", () => {
  const ui = {};
  const r = new DockReader();
  delete g[DOCK_KEY];
  assert.deepEqual(r.read(ui), []);
  g[DOCK_KEY] = {};
  assert.deepEqual(r.read(ui), []);
  g[DOCK_KEY] = new WeakMap();
  assert.deepEqual(r.read(ui), []);
  setup(new Map<string, unknown>([["a", "nope"], ["b", [null, { label: "Subagent", title: "t" }, { id: "", label: "Terminal", title: "t" }, { id: "z", label: "Terminal", title: 3 }]]]), ui);
  assert.deepEqual(r.read(ui), []);
  assert.deepEqual(r.read(null as unknown as object), []);
});
