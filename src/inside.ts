import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Runs in the subagent's own pi, which is finished when the agent stops and waits for nothing.
export default function inside(pi: ExtensionAPI) {
  const running = new Map<string, { holds: boolean }[]>();
  pi.events.on("running", data => {
    const { of, list } = data as { of: string; list: { holds: boolean }[] };
    running.set(of, list);
  });
  pi.on("agent_settled", (_event, ctx) => { if (![...running.values()].flat().some(each => each.holds)) ctx.shutdown(); });
}
