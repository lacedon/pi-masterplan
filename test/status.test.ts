import { test } from "node:test";
import assert from "node:assert/strict";
import { StatusTracker, endsWithQuestion, lastAssistantText } from "../src/status.ts";

test("status transitions and since", () => {
  let t = 100;
  const s = new StatusTracker(() => t);
  assert.deepEqual(s.primary(false), { kind: "idle", label: "Done", since: 100 });
  t = 200; s.agentStart();
  assert.deepEqual(s.primary(false), { kind: "thinking", label: "Thinking", since: 200 });
  t = 300;
  assert.equal(s.primary(false).since, 200);
  s.toolStart("bash");
  assert.deepEqual(s.primary(false), { kind: "tool", label: "Running bash", since: 300 });
  t = 400; s.toolEnd("bash");
  assert.deepEqual(s.primary(false), { kind: "thinking", label: "Thinking", since: 400 });
  t = 500;
  assert.deepEqual(s.primary(true), { kind: "dialog", label: "Waiting for you", since: 500 });
  t = 600;
  assert.equal(s.primary(true).since, 500);
  assert.equal(s.primary(false).kind, "thinking");
  t = 700; s.agentEnd();
  assert.deepEqual(s.primary(false), { kind: "idle", label: "Done", since: 700 });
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

test("idle after a run that ended with a question: Waiting for you; next run clears it", () => {
  let t = 0;
  const s = new StatusTracker(() => t);
  s.agentStart(); t = 10; s.agentEnd(true);
  assert.deepEqual(s.primary(false), { kind: "question", label: "Waiting for you", since: 10 });
  t = 20; s.agentStart(); t = 30; s.agentEnd(false);
  assert.deepEqual(s.primary(false), { kind: "idle", label: "Done", since: 30 });
});

test("endsWithQuestion: last non-empty line ends with ?, markdown and spaces ignored", () => {
  assert.equal(endsWithQuestion("Done.\n\nShall I go ahead?"), true);
  assert.equal(endsWithQuestion("Which one do you want?**  \n\n"), true);
  assert.equal(endsWithQuestion("Is it A? I picked B."), false);
  assert.equal(endsWithQuestion("Why?\n\nAll done."), false);
  assert.equal(endsWithQuestion(""), false);
});

test("lastAssistantText: text parts of the last assistant message", () => {
  const msgs = [
    { role: "user", content: "hi" },
    { role: "assistant", content: [{ type: "text", text: "First?" }] },
    { role: "toolResult", content: [] },
    { role: "assistant", content: [{ type: "thinking", thinking: "hmm" }, { type: "text", text: "Pick one?" }] },
  ];
  assert.equal(lastAssistantText(msgs), "Pick one?");
  assert.equal(lastAssistantText([{ role: "user", content: "x" }]), "");
  assert.equal(lastAssistantText([null, 3]), "");
});

test("idle while sub-agents run: Running <first title> (+N); dialog wins; own work wins", () => {
  let t = 0;
  const s = new StatusTracker(() => t);
  t = 5;
  assert.deepEqual(s.primary(false, ["explore-auth"]), { kind: "subagent", label: "Running explore-auth", since: 5 });
  assert.equal(s.primary(false, ["a", "b", "c"]).label, "Running a +2");
  s.agentEnd(true);
  assert.equal(s.primary(false, ["a"]).label, "Running a");
  assert.equal(s.primary(true, ["a"]).label, "Waiting for you");
  s.agentStart();
  assert.equal(s.primary(false, ["a"]).label, "Thinking");
  s.agentEnd();
  t = 9;
  assert.deepEqual(s.primary(false, []), { kind: "idle", label: "Done", since: 9 });
});
