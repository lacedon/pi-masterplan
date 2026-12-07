import { test } from "node:test";
import assert from "node:assert/strict";
import { planLines, planSummary, readPlan, type PlanTask, type TaskStatus } from "../src/plan.ts";

const t = (content: string, status: TaskStatus): PlanTask => ({ id: content, content, status });
const custom = (tasks: unknown[]) => ({ type: "custom", customType: "task-list-state", data: { state: { tasks } } }) as any;
const result = (tasks: unknown[]) =>
  ({ type: "message", message: { role: "toolResult", toolName: "task_list", details: { state: { tasks } } } }) as any;

test("readPlan prefers latest custom entry", () => {
  const e = [custom([{ id: "a", content: "old", status: "pending" }]), custom([{ id: "b", content: "new", status: "pending" }]), result([{ id: "c", content: "x", status: "pending" }])];
  assert.deepEqual(readPlan(e), [{ id: "b", content: "new", status: "pending" }]);
});

test("readPlan falls back to toolResult, undefined when none", () => {
  assert.equal(readPlan([]), undefined);
  assert.equal(readPlan([{ type: "custom", customType: "other", data: {} } as any]), undefined);
  assert.equal(readPlan([result([{ id: "c", content: "x", status: "blocked" }])])?.[0].content, "x");
});

test("readPlan ignores invalid tasks", () => {
  const p = readPlan([custom([{ id: "1", content: "ok", status: "pending" }, { id: "2", content: "bad", status: "weird" }, { id: "3", content: 5, status: "pending" }])]);
  assert.deepEqual(p?.map((x) => x.id), ["1"]);
});

test("planSummary", () => {
  const tasks = [...Array(3).fill(0).map((_, i) => t(`d${i}`, "completed")), t("Add tests", "in_progress"), t("p1", "pending"), t("p2", "pending"), t("p3", "pending")];
  assert.equal(planSummary(tasks), "3/7 ▸ Add tests");
  assert.equal(planSummary(Array(7).fill(t("x", "completed"))), "7/7 ✓");
  assert.equal(planSummary([t("a", "completed"), t("next", "pending")]), "1/2 ▸ next");
  assert.equal(planSummary(undefined), "no plan");
  assert.equal(planSummary([]), "no plan");
});

test("planLines windows around in-progress", () => {
  const tasks = Array.from({ length: 10 }, (_, i) => t(`t${i}`, i < 6 ? "completed" : i === 6 ? "in_progress" : "pending"));
  const lines = planLines(tasks, 5);
  assert.equal(lines.length, 5);
  assert.ok(lines.includes("▸ t6"));
  assert.equal(lines[4], "+6 more");
  assert.deepEqual(planLines(tasks.slice(0, 2), 5), ["✓ t0", "✓ t1"]);
});
