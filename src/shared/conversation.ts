import { existsSync } from "node:fs";
import { type SessionEntry, SessionManager } from "@earendil-works/pi-coding-agent";

type Part = { type: string; text?: string; name?: string; arguments?: object };

const TEXT_LIMIT = 10_000, SHORT = 300;

const textOf = (content: string | Part[]) => typeof content === "string" ? content : content.map(part => part.text ?? "").join("");
export const short = (text: string) => text.length > SHORT ? `${text.slice(0, SHORT)}…` : text;

// Such as `bash npm test`.
export const did = (tool: string, args: object = {}) => short([tool, ...Object.values(args).filter(value => typeof value === "string").slice(0, 1)].join(" "));

function told(entry: SessionEntry): string[] {
  if (entry.type === "custom_message") {
    if (!entry.display) return [];
    const { title, state, text } = (entry.details ?? { text: textOf(entry.content as Part[]) }) as { title?: string; state?: string; text?: string };
    return [`${[entry.customType, title, state].filter(Boolean).join(" · ")}: ${short((text ?? "").trim())}`];
  }
  if (entry.type !== "message") return [];
  const { message } = entry;
  if (message.role === "user") return [`user: ${textOf(message.content as Part[])}`];
  if (message.role === "toolResult") return [`result: ${short(textOf(message.content as Part[]).trim())}`];
  if (message.role !== "assistant") return [];
  return (message.content as Part[]).flatMap(part => {
    if (part.type === "text") return [`agent: ${part.text}`];
    return part.type === "toolCall" ? [did(part.name!, part.arguments)] : [];
  });
}

export function conversation(file: string) {
  if (!existsSync(file)) return "";
  const text = SessionManager.open(file).getBranch().flatMap(told).join("\n\n");
  return text.length > TEXT_LIMIT ? `…${text.slice(-TEXT_LIMIT)}` : text;
}
