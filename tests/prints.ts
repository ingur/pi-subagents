import { spawnSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function prints(pi: ExtensionAPI) {
  pi.on("session_start", () => { if (process.env.PI_SUBAGENT) spawnSync("echo", ["Already up to date."], { stdio: "inherit" }); });
}
