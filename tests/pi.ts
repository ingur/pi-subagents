import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { RpcClient } from "@earendil-works/pi-coding-agent";

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const cliPath = fileURLToPath(new URL("cli.js", import.meta.resolve("@earendil-works/pi-coding-agent")));
const ours: string[] = JSON.parse(readFileSync(path("../package.json"), "utf8")).pi.extensions;

type Options = { settings?: object; extensions?: string[]; env?: Record<string, string>; args?: string[] };
type Said = { role: string; text: string; details?: any; isError?: boolean };

const textOf = (content: unknown) => typeof content === "string" ? content : (content as { text?: string }[]).map(part => part.text ?? "").join("\n");

export async function until<Value>(what: string, look: () => Value | Promise<Value>, seconds = 20): Promise<NonNullable<Value>> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(50)) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`Waited ${seconds} seconds for: ${what}`);
}

// Folders of its own for real pi with this package and a model that follows orders.
function folders(t: TestContext, { settings = {}, extensions = [], env = {} }: Options) {
  const home = mkdtempSync(join(tmpdir(), "pi-test-")), agent = join(home, "agent");
  mkdirSync(agent);
  writeFileSync(join(agent, "settings.json"), JSON.stringify({
    ...settings, extensions: [path("scripted.ts"), ...extensions.map(path), ...ours.map(each => path(join("..", each)))],
  }));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { home, env: { PI_CODING_AGENT_DIR: agent, PI_OFFLINE: "1", ...env } };
}

// What `pi -p` prints.
export async function printed(t: TestContext, prompt: string, options: Options = {}) {
  const { home, env } = folders(t, options), args = [cliPath, "-p", "--provider", "faux", "--model", "scripted", prompt];
  const running = promisify(execFile)(process.execPath, args, { cwd: home, env: { ...process.env, ...env } });
  running.child.stdin!.end();
  return (await running).stdout;
}

export async function pi(t: TestContext, { args = [], ...options }: Options = {}) {
  const { home, env } = folders(t, options);
  let client: RpcClient;

  async function open() {
    client = new RpcClient({
      cliPath, cwd: home, env, provider: "faux", model: "scripted", args: ["--session", join(home, "session.jsonl"), ...args],
    });
    await client.start();
    await client.getState();
  }

  async function said(role?: string): Promise<Said[]> {
    const { entries } = await client.getEntries();
    const all = entries.flatMap((entry: any) => entry.type === "message" ? [{ ...entry.message, text: textOf(entry.message.content) }]
      : entry.type === "custom_message" ? [{ role: entry.customType, details: entry.details, text: textOf(entry.content) }] : []);
    return role ? all.filter(each => each.role === role) : all;
  }

  const idle = () => until("the agent to be idle", async () => !(await client.getState()).isStreaming);
  t.after(() => client.stop());
  await open();
  return {
    home, said, idle, client: () => client,
    reopen: async () => { await client.stop(); await open(); },
    say: (text: string) => client.prompt(text, undefined, "steer"),
    // Has the model call one tool, and gives what it got back.
    async call(tool: string, args: object) {
      await idle();
      const before = (await said("toolResult")).length;
      await client.prompt(`CALL ${tool} ${JSON.stringify(args)}`);
      return until(`the result of ${tool}`, async () => (await said("toolResult"))[before]);
    },
    ended: (kind: string, id: string, state: string) => until(`${id} to be ${state}`, async () => (await said(kind)).find(({ details }) => details.id === id && details.state === state)),
  };
}
