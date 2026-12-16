import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import { calculateContextTokens } from "@earendil-works/pi-coding-agent";
import { did, short } from "./shared/conversation.ts";
import type { Row } from "./shared/work.ts";
import { inSubagent } from "./texts.ts";

export type Subagent = Row & { folder: string; model: string; thinking: string; session: string; context?: number; last?: string };
type Outcome = Partial<Subagent>;
type Options = { model: Model<Api>; tools: string[]; trusted?: boolean; changed(fields: Outcome): void; used(message: AssistantMessage): void };

const INSIDE = fileURLToPath(new URL("inside.ts", import.meta.url));
const QUIT_WAIT = 5000;

function parsed(line: string) {
  try { return JSON.parse(line); } catch {}
}

// A pi of its own for one subagent. It quits when it is finished, or when this pi is gone.
export function start({ session, folder, thinking }: Subagent, { model, tools, trusted, changed, used }: Options) {
  // pi itself knows whether another folder is trusted.
  const trust = trusted === undefined ? [] : [trusted ? "--approve" : "--no-approve"];
  const child = spawn(process.execPath, [
    ...process.execArgv, process.argv[1], "--mode", "rpc", "--session", session, "--extension", INSIDE,
    "--provider", model.provider, "--model", model.id, "--thinking", thinking, "--tools", tools.join(","),
    ...trust, "--append-system-prompt", inSubagent,
  // The terminal is its parent's.
  ], { cwd: folder, env: { ...process.env, PI_SUBAGENT: "1", HC_TERMINAL_ID: undefined } });
  const unread = new Map<string, string>();
  let outcome: Outcome = {};
  let refused = "", errors = "", rest = "", stopped = false;

  const write = (command: object) => child.stdin.write(`${JSON.stringify(command)}\n`);

  function send(text: string) {
    const id = randomUUID();
    unread.set(id, text);
    write({ id, type: "prompt", message: text, streamingBehavior: "steer" });
  }

  function said(message: AssistantMessage) {
    const { content, stopReason, errorMessage, usage } = message;
    const text = content.map(part => part.type === "text" ? part.text : "").join("").trim();
    outcome = { state: stopReason === "error" ? "failed" : "done", error: errorMessage, text };
    changed({ ...(text && { last: short(text) }), context: Math.round(100 * calculateContextTokens(usage) / model.contextWindow) });
    used(message);
  }

  function answered({ id, command, success, error }: { id: string; command: string; success: boolean; error: string }) {
    unread.delete(id);
    if (command !== "prompt" || success) return;
    refused = error;
    child.stdin.end();
  }

  function hear(event: any) {
    if (!event) return;
    if (event.type === "message_end" && event.message.role === "assistant") said(event.message);
    if (event.type === "tool_execution_start") changed({ last: did(event.toolName, event.args) });
    if (event.type === "extension_ui_request") write({ type: "extension_ui_response", id: event.id, cancelled: true });
    if (event.type === "response") answered(event);
  }

  // An extension may print there too.
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    for (const line of lines) hear(parsed(line));
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { errors = (errors + chunk).slice(-2000); });
  child.stdin.on("error", () => {});

  // What it was sent but never read is for another pi.
  const over = new Promise<{ outcome: Outcome; unread: string[] }>(resolve => {
    const failed = (error: string) => resolve({ outcome: { ...outcome, state: "failed", error }, unread: [] });
    child.on("error", error => failed(error.message));
    child.on("close", code => {
      if (stopped) resolve({ outcome: {}, unread: [] });
      else if (refused) failed(refused);
      else if (code !== 0 || !outcome.state) failed(errors.trim() || `Its pi ended with code ${code}.`);
      else resolve({ outcome, unread: [...unread.values()] });
    });
  });

  function stop() {
    stopped = true;
    child.stdin.end();
    const timer = setTimeout(() => child.kill("SIGKILL"), QUIT_WAIT);
    return over.finally(() => clearTimeout(timer));
  }

  return { send, stop, over };
}
