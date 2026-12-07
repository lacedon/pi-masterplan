import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSummarize, decideName, fallbackName, cleanModelOutput, nameSession } from "../src/naming.ts";

test("decideName", () => {
  assert.deepEqual(decideName("Fix login redirect"), { kind: "direct", name: "Fix login redirect" });
  assert.deepEqual(decideName("x".repeat(121)), { kind: "model" });
  assert.deepEqual(decideName("/skill:debug foo"), { kind: "model" });
  assert.deepEqual(decideName("line1\nline2"), { kind: "direct", name: "line1 line2" });
});

test("fallbackName / cleanModelOutput", () => {
  assert.equal(fallbackName("a\n  b"), "a b");
  const f = fallbackName("x".repeat(300));
  assert.equal(f.length, 120);
  assert.ok(f.endsWith("…"));
  assert.equal(cleanModelOutput('\n\n"Hi there"\nmore'), "Hi there");
  assert.equal(cleanModelOutput("  \n "), undefined);
  assert.equal(cleanModelOutput("y".repeat(200))!.length, 120);
});

const long = "z".repeat(200);
function deps(o: { name?: string; summarize?: (t: string, s: AbortSignal) => Promise<string> }) {
  const set: string[] = [];
  return { set, d: { getName: () => o.name, setName: (n: string) => set.push(n), summarize: o.summarize } };
}

test("existing name kept", async () => {
  const { set, d } = deps({ name: "Mine" });
  await nameSession("hello", d);
  assert.deepEqual(set, []);
});

test("direct name", async () => {
  const { set, d } = deps({});
  await nameSession("hello", d);
  assert.deepEqual(set, ["hello"]);
});

test("model path", async () => {
  const { set, d } = deps({ summarize: async () => '"Fix Auth0 redirect"\nextra' });
  await nameSession(long, d);
  assert.deepEqual(set, ["Fix Auth0 redirect"]);
});

test("fallbacks", async () => {
  for (const summarize of [undefined, async () => { throw new Error("x"); }, () => new Promise<string>(() => {}), async () => ""]) {
    const { set, d } = deps({ summarize });
    await nameSession(long, d, 10);
    assert.deepEqual(set, [fallbackName(long)]);
  }
});

test("setName throwing is swallowed", async () => {
  await nameSession("hi", { getName: () => undefined, setName: () => { throw new Error("x"); } });
});

test("user name wins race", async () => {
  let name: string | undefined;
  const set: string[] = [];
  await nameSession(long, {
    getName: () => name,
    setName: (n) => set.push(n),
    summarize: async () => { name = "Mine"; return "Model"; },
  });
  assert.deepEqual(set, []);
});

test("resolveSummarize", async () => {
  const find = () => { throw new Error("x"); };
  assert.equal(resolveSummarize("a/b", { find, complete: async () => ({ content: [] }) }), undefined);
  assert.equal(resolveSummarize(undefined, { find, complete: async () => ({ content: [] }) }), undefined);
  assert.equal(resolveSummarize("a/b", { find: () => undefined, complete: async () => ({ content: [] }) }), undefined);
  let seen: unknown[] = [];
  const s = resolveSummarize("p/m/x", {
    find: (...a: unknown[]) => (seen = a, {}),
    complete: async () => ({ content: [{ type: "text", text: "hi" }, { type: "thinking" }] }),
  })!;
  assert.deepEqual(seen, ["p", "m/x"]);
  assert.equal(await s("t", new AbortController().signal), "hi");
});
