import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// Stands in for pi-background and for an extension that asks something.
export default function waits(pi: ExtensionAPI) {
  const result = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });
  const running = (list: object[]) => pi.events.emit("running", { of: "job", list });
  pi.registerTool({
    name: "later", label: "Later", description: "", parameters: Type.Object({ seconds: Type.Number() }),
    async execute(_call, { seconds }) {
      running([{ name: "job-1", holds: true }]);
      setTimeout(() => { pi.sendMessage({ customType: "job", content: "the job is done", display: true, details: { title: "npm test", state: "done", text: "the job is done" } }, { triggerTurn: true }); running([]); }, seconds * 1000);
      return result("runs on");
    },
  });
  pi.registerTool({
    name: "ask", label: "Ask", description: "", parameters: Type.Object({}),
    async execute(_call, _args, _signal, _update, ctx) { return result(`the answer is ${await ctx.ui.confirm("Sure?", "")}`); },
  });
}
