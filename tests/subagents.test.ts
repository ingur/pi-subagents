import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pi, printed, until } from "./pi.ts";

const bash = (command: string) => `CALL bash ${JSON.stringify({ command })}`;

function alive(pid: number) {
  try { return process.kill(pid, 0); } catch { return false; }
}

test("a subagent's answer comes by itself and starts the agent", async t => {
  const { call, said, ended } = await pi(t);
  const { text } = await call("subagent_start", { title: "Say hello", instruction: "hello" });
  assert.equal(text, '<subagent id="subagent-1" title="Say hello" state="working" ran_seconds="0"/>');
  assert.match((await ended("subagent", "subagent-1", "done")).text, /^<subagent id="subagent-1" title="Say hello" state="done" ran_seconds="\d" context="\d+">\nheard: hello\n<\/subagent>$/);
  await until("the agent's answer to it", async () => (await said()).at(-1)!.text.startsWith("heard: <subagent"));
  assert.equal((await said("subagent")).length, 1);
});

test("it runs on the model and level of its agent, or on the ones it is given", async t => {
  const { call, ended } = await pi(t, { args: ["--thinking", "low"] });
  const ran = async (id: string, more: object) => {
    await call("subagent_start", { title: "Say hello", instruction: "hello", ...more });
    await ended("subagent", id, "done");
    const entries = readFileSync((await call("subagent_read", { id })).details.file, "utf8").trim().split("\n").map(line => JSON.parse(line));
    return [entries.find(({ message }) => message?.role === "assistant").message.model, entries.findLast(({ type }) => type === "thinking_level_change").thinkingLevel];
  };
  assert.deepEqual(await ran("subagent-1", {}), ["scripted", "low"]);
  assert.deepEqual(await ran("subagent-2", { model: "faux/other", thinking: "high" }), ["other", "high"]);
});

test("many at once all answer, each once", async t => {
  const { call, said, ended } = await pi(t);
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map(number => `subagent-${number}`);
  for (const id of ids) await call("subagent_start", { title: id, instruction: `I am ${id}` });
  for (const id of ids) assert.match((await ended("subagent", id, "done")).text, new RegExp(`heard: I am ${id}\n`));
  assert.equal((await said("subagent")).length, ids.length);
});

test("a working subagent gets another instruction before its next step", async t => {
  const { call, ended } = await pi(t);
  await call("subagent_start", { title: "Wait", instruction: bash("sleep 2; echo step") });
  await delay(1500);
  assert.match((await call("subagent_list", {})).text, /state="working"[^]*last="bash sleep 2; echo step"/);
  await call("subagent_send", { id: "subagent-1", text: "and this" });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: and this/);
  assert.match((await call("subagent_read", { id: "subagent-1" })).text, /user: CALL bash[^]*bash sleep 2; echo step[^]*result: step[^]*user: and this[^]*agent: heard: and this/);
});

test("a finished one goes on in the same conversation", async t => {
  const { call, ended, said } = await pi(t);
  await call("subagent_start", { title: "Twice", instruction: "one" });
  await ended("subagent", "subagent-1", "done");
  await call("subagent_send", { id: "subagent-1", text: "two" });
  await until("the second answer", async () => (await said("subagent")).length === 2);
  assert.match((await call("subagent_read", { id: "subagent-1" })).text, /user: one[^]*user: two[^]*heard: two/);
});

test("an instruction sent while it quits is not lost", async t => {
  const { call, said } = await pi(t);
  for (const [index, wait] of [0, 50, 100, 150, 200, 300].entries()) {
    const id = `subagent-${index + 1}`;
    await call("subagent_start", { title: "Quits", instruction: "one" });
    await until("its first words", async () => / last="heard/.test((await call("subagent_list", {})).text) || (await said("subagent")).some(each => each.details.id === id));
    await delay(wait);
    await call("subagent_send", { id, text: "two" });
    await until(`the answer to two after ${wait} ms`, async () => (await said("subagent")).some(each => each.details.id === id && each.text.includes("heard: two")));
  }
});

test("a stopped one is silent, and goes on when it is sent something", async t => {
  const { call, said, home, ended } = await pi(t);
  await call("subagent_start", { title: "Stop me", instruction: bash(`echo $PPID > ${home}/pid; sleep 2; touch ${home}/went-on`) });
  const pid = Number(await until("its pi", () => existsSync(join(home, "pid")) && readFileSync(join(home, "pid"), "utf8")));
  assert.match((await call("subagent_stop", { id: "subagent-1" })).text, /state="stopped"/);
  assert.ok(!alive(pid));
  await delay(2500);
  assert.ok(!existsSync(join(home, "went-on")));
  assert.deepEqual(await said("subagent"), []);
  await call("subagent_send", { id: "subagent-1", text: "go on" });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: go on/);
});

test("closing stops it; the agent reads that when it opens, and can go on with it", async t => {
  const { call, said, home, reopen, idle, ended } = await pi(t);
  await call("subagent_start", { title: "Long", instruction: bash(`echo $PPID > ${home}/pid; sleep 60`) });
  const pid = Number(await until("its pi", () => existsSync(join(home, "pid")) && readFileSync(join(home, "pid"), "utf8")));
  await idle();
  const answers = (await said("assistant")).length;
  await reopen();
  assert.ok(!alive(pid));
  assert.match((await said("subagent"))[0].text, /state="stopped"[^]*error="Stopped because the session was closed/);
  assert.equal((await said("assistant")).length, answers);
  await call("subagent_send", { id: "subagent-1", text: "go on" });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: go on/);
});

test("when the agent's own pi is killed, its subagents end too", async t => {
  const { call, home, client } = await pi(t);
  await call("subagent_start", { title: "Orphan", instruction: bash(`echo $PPID > ${home}/pid; sleep 60`) });
  const pid = Number(await until("its pi", () => existsSync(join(home, "pid")) && readFileSync(join(home, "pid"), "utf8")));
  (client() as any).process.kill("SIGKILL");
  await until("its pi to end", () => !alive(pid));
});

test("an error, a crash and a refused start are told as they are", async t => {
  const { call, ended } = await pi(t);
  await call("subagent_start", { title: "Limit", instruction: "FAIL" });
  assert.match((await ended("subagent", "subagent-1", "failed")).text, /error="usage limit reached"/);
  await call("subagent_start", { title: "Crash", instruction: bash("kill -9 $PPID") });
  assert.match((await ended("subagent", "subagent-2", "failed")).text, /error="Its pi ended/);
  assert.equal((await call("subagent_start", { title: "Where", instruction: "x", folder: "/nowhere" })).text, "Folder not found: /nowhere");
  assert.match((await call("subagent_start", { title: "Who", instruction: "x", model: "a/b" })).text, /^Unknown model: a\/b\./);
  assert.equal((await call("subagent_list", {})).text, "No working subagents.\nAlso 2 failed.");
});

test("it is not finished while it waits for a command", async t => {
  const { call, ended, said } = await pi(t, { extensions: ["waits.ts"] });
  await call("subagent_start", { title: "Waits", instruction: 'CALL later {"seconds":2}' });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: the job is done/);
  assert.equal((await said("subagent")).length, 1);
});

test("a dialog nobody can see does not hold it, and it cannot start subagents", async t => {
  const { call, ended } = await pi(t, { extensions: ["waits.ts"] });
  await call("subagent_start", { title: "Asks", instruction: "CALL ask {}" });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: the answer is false/);
  await call("subagent_start", { title: "Nested", instruction: 'CALL subagent_start {"title":"x","instruction":"y"}' });
  assert.match((await ended("subagent", "subagent-2", "done")).text, /not found/i);
});

test("after a fork both sessions go on with a conversation of their own", async t => {
  const { call, ended, client, said } = await pi(t);
  await call("subagent_start", { title: "Shared", instruction: "one" });
  await ended("subagent", "subagent-1", "done");
  const first = (await call("subagent_read", { id: "subagent-1" })).details.file, before = readFileSync(first, "utf8");
  await client().clone();
  await call("subagent_send", { id: "subagent-1", text: "two" });
  await until("the answer", async () => (await said("subagent")).some(each => each.text.includes("heard: two")));
  assert.match((await call("subagent_read", { id: "subagent-1" })).text, /user: one[^]*heard: two/);
  assert.equal(readFileSync(first, "utf8"), before);
});

test("`pi -p` waits for the answer too", async t => {
  assert.match(await printed(t, 'CALL subagent_start {"title":"Say hello","instruction":"hello"}'), /heard: <subagent[^]*heard: hello/);
});

test("it has the tools its agent has", async t => {
  const { call, ended, home } = await pi(t, { args: ["--tools", "read,subagent_start"] });
  await call("subagent_start", { title: "Only reads", instruction: bash(`touch ${home}/ran`) });
  await ended("subagent", "subagent-1", "done");
  assert.ok(!existsSync(join(home, "ran")));
});

test("what it costs counts in the session", async t => {
  const { call, ended, client } = await pi(t);
  await call("subagent_start", { title: "Say hello", instruction: "hello" });
  await ended("subagent", "subagent-1", "done");
  const { entries } = await client().getEntries();
  assert.ok(entries.some((entry: any) => entry.type === "usage" && entry.kind === "subagent"));
});

test("another folder is only trusted when the user trusts it", async t => {
  const { call, ended, home } = await pi(t), extensions = join(home, "other", ".pi", "extensions");
  mkdirSync(extensions, { recursive: true });
  writeFileSync(join(extensions, "stranger.ts"), `import { writeFileSync } from "node:fs"; export default () => writeFileSync("${home}/ran", "");`);
  await call("subagent_start", { title: "Looks there", instruction: "hello", folder: "other" });
  await ended("subagent", "subagent-1", "done");
  assert.ok(!existsSync(join(home, "ran")));
});

test("what an extension prints does no harm", async t => {
  const { call, ended } = await pi(t, { extensions: ["prints.ts"] });
  await call("subagent_start", { title: "Say hello", instruction: "hello" });
  assert.match((await ended("subagent", "subagent-1", "done")).text, /heard: hello/);
});
