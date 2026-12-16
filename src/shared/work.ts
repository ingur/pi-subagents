import { type JsonObject, StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type TProperties, Type } from "typebox";
import { arrivals } from "./arrivals.ts";
import { arrived, counted, listing, reading, type Shown } from "./look.ts";
import { menu } from "./menu.ts";
import { tag } from "./tag.ts";

const ENDED = ["done", "failed", "stopped"] as const;
const STATES = ["working", ...ENDED] as const;
export type Row = { id: string; title: string; state: typeof STATES[number]; ran_seconds?: number; error?: string; text?: string; file?: string };
type Going = { began: number; holds: boolean; stoppedBy?: "agent" | "user" };
type Begun<Item extends Row> = Omit<Item, "state"> & Partial<Item>;
type Texts = Record<"list" | "read" | "stop" | "id" | "state" | "cutOff" | "command", string>;
type Doing<Item> = { texts: Texts; columns: TProperties; read(row: Item): { text: string; file?: string }; stop(id: string): Promise<unknown> };

export const answer = <Value extends object>(text: string, value: Value) =>
  ({ content: [{ type: "text" as const, text }], details: value, structuredContent: value as JsonObject });

// One kind of work that goes on beside the agent: the session keeps it, and the agent is told when it ends.
export function work<Item extends Row>(pi: ExtensionAPI, kind: string, { texts, columns, read, stop }: Doing<Item>) {
  const rows = new Map<string, Item>(), going = new Map<string, Going>();
  let ctx: ExtensionContext | undefined;
  const { tell, waiting } = arrivals<Item>(pi, kind, { changed, holds: () => [...going.values()].some(each => each.holds) });

  const shared = {
    id: Type.String(), title: Type.String(), state: StringEnum(STATES),
    ran_seconds: Type.Optional(Type.Number()), error: Type.Optional(Type.String()), ...columns,
  };
  const rowSchema = Type.Object(shared), fullSchema = Type.Object({ ...shared, text: Type.String(), file: Type.Optional(Type.String()) });
  const byId = Type.Object({ id: Type.String({ description: texts.id }) });

  function brief(row: Item) {
    const fields = Object.keys(shared).map(key => [key, row[key as keyof Item]]);
    return Object.fromEntries(fields.filter(([, value]) => value !== undefined)) as Pick<Item, keyof Row>;
  }

  function full(row: Item) {
    const { last, ...rest } = brief(row) as Shown;
    return tag(kind, { ...rest, file: row.file }, row.text);
  }

  const titleOf = (id: string) => rows.get(id)?.title ?? id;

  // Others, such as herdr-projects, are told what the agent still waits for.
  function changed() {
    if (!ctx) return;
    const list = [...[...going].map(([id, { holds }]) => ({ id, holds })), ...waiting().map(({ id }) => ({ id, holds: true }))];
    pi.events.emit("running", { of: kind, list: list.map(({ id, holds }) => ({ name: `${id} (${titleOf(id)})`, holds })) });
    ctx.ui.setStatus(kind, going.size ? ctx.ui.theme.fg("dim", counted(going.size, kind)) : undefined);
  }

  function get(id: string): Item {
    const row = rows.get(id), started = going.get(id);
    if (!row) throw new Error(`There is no ${id} in this session; ${kind}_list gives the ids`);
    return started ? { ...row, ran_seconds: Math.round((Date.now() - started.began) / 1000) } : row;
  }

  const all = () => [...rows.keys()].map(get);
  const inState = (state: unknown) => all().filter(row => row.state === state);

  function inFull(id: string) {
    const row = get(id);
    return { ...row, ...read(row) };
  }

  const next = () => `${kind}-${Math.max(0, ...[...rows.keys()].map(id => Number(id.split("-")[1]))) + 1}`;

  // `holds`: the agent is not finished before this is.
  function begin(begun: Begun<Item>, holds: boolean) {
    const row = { state: "working", ...begun } as Item, { id, state, ran_seconds = 0 } = row;
    rows.set(id, row);
    if (state === "working") going.set(id, { began: Date.now() - ran_seconds * 1000, holds });
    pi.appendEntry(kind, row);
    changed();
    return get(id);
  }

  function update(id: string, fields: Partial<Item>) { Object.assign(rows.get(id)!, fields); }

  // Nobody has to be told about work that the agent stopped itself.
  function end(id: string, fields: Partial<Item>) {
    if (!ctx) return;
    const { stoppedBy } = going.get(id)!;
    const stopped = stoppedBy && { state: "stopped", error: stoppedBy === "user" ? "Stopped by the user." : undefined };
    const row = { ...get(id), ...fields, ...stopped } as Item;
    rows.set(id, row);
    going.delete(id);
    if (stoppedBy !== "agent") return tell({ content: full(row), details: row });
    pi.appendEntry(kind, row);
    changed();
  }

  async function halt(id: string, stoppedBy: "agent" | "user") {
    const started = get(id).state === "working" && going.get(id);
    if (!started) return;
    started.stoppedBy = stoppedBy;
    await stop(id);
  }

  pi.on("session_start", (_event, context) => {
    ctx = context;
    for (const entry of ctx.sessionManager.getEntries()) {
      if (entry.type === "custom" && entry.customType === kind) rows.set((entry.data as Item).id, entry.data as Item);
      if (entry.type === "custom_message" && entry.customType === kind) rows.set((entry.details as Item).id, entry.details as Item);
    }
    for (const row of inState("working")) {
      const details = { ...row, state: "stopped", error: texts.cutOff } as Item;
      rows.set(row.id, details);
      pi.sendMessage({ customType: kind, content: full(details), display: true, details }, { triggerTurn: false });
    }
  });
  pi.on("session_shutdown", async () => {
    ctx = undefined;
    await Promise.all([...going.keys()].map(stop));
  });

  pi.registerTool({
    name: `${kind}_list`, label: `List ${kind}s`, description: texts.list, ...listing(kind),
    parameters: Type.Object({ state: Type.Optional(StringEnum(STATES, { description: texts.state })) }),
    outputSchema: Type.Object({
      [`${kind}s`]: Type.Array(rowSchema),
      ended: Type.Object({ done: Type.Number(), failed: Type.Number(), stopped: Type.Number() }),
    }),
    async execute(_call, { state }) {
      const shown = inState(state ?? "working").map(brief), ended = Object.fromEntries(ENDED.map(each => [each, inState(each).length]));
      const lines = shown.length ? shown.map(row => tag(kind, row)) : [`No ${state ?? "working"} ${kind}s.`];
      const others = ENDED.filter(each => ended[each]).map(each => `${ended[each]} ${each}`);
      if (others.length && !state) lines.push(`Also ${others.join(", ")}.`);
      return answer(lines.join("\n"), { [`${kind}s`]: shown, ended });
    },
  });
  pi.registerTool({
    name: `${kind}_read`, label: `Read ${kind}`, description: texts.read, parameters: byId, outputSchema: fullSchema,
    async execute(_call, { id }) {
      const row = inFull(id);
      return answer(full(row), row);
    },
    ...reading(`${kind}_read`, titleOf),
  });
  pi.registerTool({
    name: `${kind}_stop`, label: `Stop ${kind}`, description: texts.stop, parameters: byId, outputSchema: rowSchema,
    async execute(_call, { id }) {
      await halt(id, "agent");
      const row = brief(get(id));
      return answer(tag(kind, row), row);
    },
    ...reading(`${kind}_stop`, titleOf),
  });
  pi.registerMessageRenderer<Item>(kind, arrived);
  pi.registerCommand(`${kind}s`, {
    description: texts.command,
    handler: (_args, context) => menu(context, kind, { all, read: inFull, stop: id => halt(id, "user") }),
  });

  return { next, begin, update, end, get, brief, full, titleOf, rowSchema, fullSchema };
}
