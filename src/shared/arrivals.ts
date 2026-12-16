import { setTimeout as delay } from "node:timers/promises";
import type { BoundaryState, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type Arrival<Item> = { content: string; details: Item };
type Options = { changed(): void; holds(): boolean };

// Hands the agent what ended. An idle one starts on it, a working one gets it before its next step.
export function arrivals<Item>(pi: ExtensionAPI, customType: string, { changed, holds }: Options) {
  let ctx: ExtensionContext | undefined;
  let again: ReturnType<typeof setTimeout>;
  let waiting: Arrival<Item>[] = [];
  let given: Arrival<Item> | undefined;
  const message = (arrival: Arrival<Item>) => ({ customType, display: true, ...arrival });

  function keep(rest: Arrival<Item>[]) {
    waiting = rest;
    changed();
  }

  // What pi cannot take yet, such as while it compacts, is tried again every second.
  function give() {
    clearTimeout(again);
    if (!ctx || !waiting.length) return;
    if (ctx.isIdle() && waiting[0] !== given) {
      given = waiting[0];
      pi.sendMessage(message(given), { triggerTurn: true });
    }
    again = setTimeout(give, 1000);
  }

  function handOver(event: BoundaryState, { signal }: ExtensionContext) {
    if (event.outcome !== "completed" || signal?.aborted || !waiting.length) return;
    const entries = waiting.map(each => ({ type: "custom_message" as const, ...message(each) }));
    keep([]);
    return { entries: [...event.entries, ...entries], continue: true };
  }

  pi.on("session_start", (_event, context) => { ctx = context; });
  pi.on("session_shutdown", () => {
    for (const each of waiting) pi.sendMessage(message(each));
    ctx = undefined;
  });
  pi.on("message_start", ({ message }) => {
    if (message.role === "custom" && message.customType === customType) keep(waiting.filter(each => each.content !== message.content));
  });
  pi.on("turn_end", handOver);
  // `pi -p` quits when the agent has settled.
  pi.on("agent_before_settle", async (event, context) => {
    while (!context.hasUI && holds()) await delay(100);
    return handOver(event, context);
  });
  // After Esc the user goes first: what ended before it is there to read, and starts nothing.
  // A timer, so one extension starts the agent and the others see that it works.
  pi.on("agent_settled", ({ aborted }) => {
    clearTimeout(again);
    if (!aborted) again = setTimeout(give);
    else if (waiting.length) {
      for (const each of waiting) pi.sendMessage(message(each));
      keep([]);
    }
  });

  return {
    tell(arrival: Arrival<Item>) {
      keep([...waiting, arrival]);
      give();
    },
    waiting: () => waiting.map(each => each.details),
  };
}
