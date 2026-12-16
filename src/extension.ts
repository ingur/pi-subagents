import { cpSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { start, type Subagent } from "./child.ts";
import { conversation } from "./shared/conversation.ts";
import { sending } from "./shared/look.ts";
import { tag } from "./shared/tag.ts";
import { answer, work } from "./shared/work.ts";
import * as texts from "./texts.ts";

function modelNamed(name: string | undefined, ctx: ExtensionContext) {
  const all = ctx.modelRegistry.getAll(), model = name ? all.find(each => `${each.provider}/${each.id}` === name) : ctx.model;
  if (!model) throw new Error(`Unknown model: ${name}. Run \`pi --list-models\` to see all models.`);
  return model;
}

function folderNamed(name: string, ctx: ExtensionContext) {
  const folder = resolve(ctx.cwd, name);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Folder not found: ${folder}`);
  return folder;
}

// A subagent's conversation is kept next to that of the session that started it.
function sessionOf(id: string, { sessionManager }: ExtensionContext) {
  const own = sessionManager.getSessionFile()?.replace(/\.jsonl$/, "") ?? join(tmpdir(), `pi-${sessionManager.getSessionId()}`);
  return join(own, `${id}.jsonl`);
}

export default function subagents(pi: ExtensionAPI) {
  if (process.env.PI_SUBAGENT) return;
  const running = new Map<string, ReturnType<typeof start>>();
  const { next, begin, update, end, get, brief, titleOf, rowSchema } = work<Subagent>(pi, "subagent", {
    texts: texts.subagent,
    columns: { context: Type.Optional(Type.Number()), last: Type.Optional(Type.String()) },
    read: ({ session }) => ({ text: conversation(session), file: session }),
    stop: id => running.get(id)!.stop(),
  });

  function run(subagent: Omit<Subagent, "state">, instructions: string[], ctx: ExtensionContext) {
    const { id, title, folder } = subagent, model = modelNamed(subagent.model, ctx), session = sessionOf(id, ctx);
    // After a fork both sessions go on with a conversation of their own.
    if (subagent.session !== session && existsSync(subagent.session)) cpSync(subagent.session, session);
    const child = start(begin({ ...subagent, session }, true), {
      model,
      tools: pi.getActiveTools(),
      trusted: folder === ctx.cwd ? ctx.isProjectTrusted() : undefined,
      changed: fields => update(id, fields),
      used: ({ provider, model, usage }) => pi.appendUsage({ kind: "subagent", provider, model, usage, note: title }),
    });
    running.set(id, child);
    instructions.forEach(child.send);
    child.over.then(({ outcome, unread }) => {
      running.delete(id);
      if (unread.length) run(get(id), unread, ctx);
      else end(id, outcome);
    });
    return get(id);
  }

  const told = (subagent: Subagent) => answer(tag("subagent", brief(subagent)), brief(subagent));

  pi.on("before_agent_start", event => { event.systemPromptOptions.sections.subagents = texts.instructions; });

  pi.registerTool({
    name: "subagent_start", label: "Start subagent", description: texts.start, outputSchema: rowSchema,
    parameters: Type.Object({
      title: Type.String({ maxLength: 80, description: texts.title }),
      instruction: Type.String({ description: texts.instruction }),
      folder: Type.Optional(Type.String({ description: texts.folder })),
      model: Type.Optional(Type.String({ description: texts.model })),
      thinking: Type.Optional(StringEnum(texts.THINKING, { description: texts.thinking })),
    }),
    async execute(_call, { title, instruction, folder = ".", model, thinking = pi.getThinkingLevel() }, _signal, _update, ctx) {
      const id = next(), { provider, id: name } = modelNamed(model, ctx);
      const subagent = { id, title, folder: folderNamed(folder, ctx), model: `${provider}/${name}`, thinking: thinking as string, session: sessionOf(id, ctx) };
      return told(run(subagent, [instruction], ctx));
    },
    ...sending<{ title?: string; instruction?: string }>(args => `To ${args.title ?? ""}`, args => args.instruction, "new subagent"),
  });

  pi.registerTool({
    name: "subagent_send", label: "Send to subagent", description: texts.send, outputSchema: rowSchema,
    parameters: Type.Object({ id: Type.String({ description: texts.subagent.id }), text: Type.String({ description: texts.text }) }),
    async execute(_call, { id, text }, _signal, _update, ctx) {
      const { state, error, text: _answer, ...subagent } = get(id), child = running.get(id);
      if (!child) return told(run(subagent, [text], ctx));
      child.send(text);
      return told(get(id));
    },
    ...sending<{ id?: string; text?: string }>(args => `To ${titleOf(args.id ?? "")}`, args => args.text),
  });
}
