import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const textOf = (content: unknown) => typeof content === "string" ? content : (content as { text?: string }[]).map(part => part.text ?? "").join("\n");

// A model that does what the last message says: `CALL tool {json}` calls that tool, `FAIL` fails, anything else is echoed.
export default function scripted(pi: ExtensionAPI) {
  const faux = fauxProvider({ models: ["scripted", "other"].map(id => ({ id, reasoning: true, contextWindow: 200_000 })) });
  faux.setResponses(Array.from({ length: 1000 }, () => ({ messages }) => {
    const last = messages.at(-1)!, text = textOf(last.content), calls = last.role === "user" ? [...text.matchAll(/^CALL (\w+) (.+)$/gm)] : [];
    if (calls.length) return fauxAssistantMessage(calls.map(([, tool, args]) => fauxToolCall(tool, JSON.parse(args))), { stopReason: "toolUse" });
    if (text === "FAIL") return fauxAssistantMessage([], { stopReason: "error", errorMessage: "usage limit reached" });
    return fauxAssistantMessage([fauxText(`heard: ${text}`)], { stopReason: "stop" });
  }));
  pi.registerProvider(faux.provider);
}
