import { test } from "node:test";
import assert from "node:assert/strict";
import { StatusTracker } from "../src/status.ts";

test("status transitions and since", () => {
  let t = 100;
  const s = new StatusTracker(() => t);
  assert.deepEqual(s.primary(false), { kind: "idle", label: "Waiting for you", since: 100 });
  t = 200; s.agentStart();
  assert.deepEqual(s.primary(false), { kind: "thinking", label: "Thinking", since: 200 });
  t = 300;
  assert.equal(s.primary(false).since, 200);
  s.toolStart("bash");
  assert.deepEqual(s.primary(false), { kind: "tool", label: "Running bash", since: 300 });
  t = 400; s.toolEnd("bash");
  assert.deepEqual(s.primary(false), { kind: "thinking", label: "Thinking", since: 400 });
  t = 500;
  assert.deepEqual(s.primary(true), { kind: "dialog", label: "Waiting for your answer", since: 500 });
  t = 600;
  assert.equal(s.primary(true).since, 500);
  assert.equal(s.primary(false).kind, "thinking");
  t = 700; s.agentEnd();
  assert.deepEqual(s.primary(false), { kind: "idle", label: "Waiting for you", since: 700 });
});

test("overlapping tools", () => {
  const s = new StatusTracker(() => 0);
  s.agentStart(); s.toolStart("a"); s.toolStart("b");
  assert.equal(s.primary(false).label, "Running b");
  s.toolEnd("b");
  assert.equal(s.primary(false).label, "Running a");
  s.toolEnd("a");
  assert.equal(s.primary(false).label, "Thinking");
});

test("dialog since survives events while open", () => {
  let t = 0;
  const s = new StatusTracker(() => t);
  s.agentStart();
  t = 500; s.primary(true);
  t = 600; s.toolStart("a"); s.toolEnd("a");
  assert.equal(s.primary(true).since, 500);
});
