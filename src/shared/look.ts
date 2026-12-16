import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { type Component, Container, Text, truncateToWidth } from "@earendil-works/pi-tui";

export type Shown = { id: string; title?: string; state: string; state_seconds?: number; ran_seconds?: number; error?: string; last?: string; text?: string };
type Result = { content: { type: string; text?: string }[]; details?: unknown };
type Context = { expanded: boolean; isError: boolean };
type Options = { expanded: boolean };

const MARKS: Record<string, [string, ThemeColor]> = {
  working: ["●", "accent"], done: ["✓", "success"], resolved: ["✓", "dim"], failed: ["✗", "error"], blocked: ["!", "error"],
  stopped: ["■", "dim"], deleted: ["■", "dim"], idle: ["○", "dim"], closed: ["○", "dim"],
};
// cod-mail, from the Nerd Font symbols that herdr's terminal has built in. It is drawn two columns wide.
const ENVELOPE = "";
const TITLE_WIDTH = 40;

export const words = (text = "") => text.replace(/\s+/g, " ").trim();
export const mark = (state: string) => MARKS[state][0];
export const counted = (number: number, kind: string) => `${number} ${kind}${number === 1 ? "" : "s"}`;

function age(seconds: number) {
  const [unit, size] = [["d", 86_400], ["h", 3600], ["m", 60], ["s", 1]].find(([, size]) => seconds >= Number(size)) ?? ["s", 1];
  return `${Math.floor(seconds / Number(size))}${unit}`;
}

// `state_seconds` is the time in a state, `ran_seconds` how long work went on.
export function stateOf({ state, state_seconds, ran_seconds }: Shown) {
  if (ran_seconds !== undefined) return state === "working" ? `working for ${age(ran_seconds)}` : `${state} ${state === "done" ? "in" : "after"} ${age(ran_seconds)}`;
  return state_seconds === undefined ? state : `${state} for ${age(state_seconds)}`;
}

const heading = (theme: Theme, [symbol, color]: [string, ThemeColor], who: string, rest: string) =>
  `${theme.fg(color, symbol)}  ${theme.bold(who)}${rest && theme.fg("dim", ` · ${rest}`)}`;

const lastLine = (text = "") => text.trim().split("\n").findLast(line => !line.startsWith("```"));

const rowLine = (theme: Theme, row: Shown, said = row.state === "stopped" ? "" : row.error ?? row.last ?? lastLine(row.text)) =>
  heading(theme, MARKS[row.state], truncateToWidth(words(row.title ?? row.id), TITLE_WIDTH, "…"), [stateOf(row), words(said)].filter(Boolean).join(" · "));

export const mailLine = (theme: Theme, who: string, said: string) => heading(theme, [ENVELOPE, "accent"], who, words(said));

// pi's own cut would reset the background of the box it is in.
const oneLine = (theme: Theme, line: string, pad = 0): Component => ({
  invalidate() {},
  render: width => [" ".repeat(pad) + truncateToWidth(line, width - 2 * pad, theme.fg("dim", "…")).replaceAll("\x1b[0m", "\x1b[22;39m")],
});

export const folding = (theme: Theme, line: (said?: string) => string, body: string, expanded: boolean, pad = 0) =>
  expanded ? new Text([line(""), body].filter(Boolean).join("\n\n"), pad, 0) : oneLine(theme, line(), pad);

export const toolLine = (theme: Theme, name: string, object = "") =>
  oneLine(theme, `${theme.fg("toolTitle", theme.bold(name))} ${theme.fg("accent", words(object))}`);

export const plain = (theme: Theme, text: string, color: ThemeColor = "toolOutput") => new Text(text && theme.fg(color, text), 0, 0);

const result = (draw: (details: any, theme: Theme, expanded: boolean) => Component) => ({ content, details }: Result, { expanded }: Options, theme: Theme, { isError }: Context) =>
  isError ? plain(theme, content.map(part => part.text ?? "").join("\n"), "error") : draw(details, theme, expanded);

function stack(theme: Theme, rows: Shown[]) {
  const box = new Container();
  for (const row of rows) box.addChild(oneLine(theme, rowLine(theme, row)));
  return box;
}

function summary(kind: string, rows: Shown[], ended: Record<string, number>) {
  const states = { ...Object.fromEntries(rows.map(({ state }) => [state, rows.filter(row => row.state === state).length])), ...ended };
  const counts = Object.entries(states).filter(([, number]) => number), total = counts.reduce((sum, [, number]) => sum + number, 0);
  return [counted(total, kind), ...counts.map(([state, number]) => `${number} ${state}`)].join(" · ");
}

export const listing = (kind: string) => ({
  renderCall: (args: { state?: unknown }, theme: Theme) => toolLine(theme, `${kind}_list`, args.state as string),
  renderResult: result((details, theme, expanded) => expanded ? stack(theme, details[`${kind}s`]) : plain(theme, summary(kind, details[`${kind}s`], details.ended))),
});

export const reading = (name: string, titleOf: (id: string) => string) => ({
  renderCall: ({ id = "" }: { id: string }, theme: Theme) => toolLine(theme, name, titleOf(id)),
  renderResult: result((details, theme, expanded) => plain(theme, expanded ? details.text ?? "" : "")),
});

export const sending = <Args>(who: (args: Args) => string, body: (args: Args) => string | undefined, what = "") => ({
  renderCall: (args: Args, theme: Theme, { expanded }: Context) => folding(theme, (said = body(args) ?? "") => mailLine(theme, who(args), [what, words(said)].filter(Boolean).join(" · ")), body(args) ?? "", expanded),
  renderResult: result((_details, theme) => plain(theme, "")),
});

export const arrived = ({ details }: { details?: Shown }, { expanded, outputPad }: Options & { outputPad: number }, theme: Theme) =>
  folding(theme, said => rowLine(theme, details!, said), [details!.error, details!.text].filter(Boolean).join("\n\n"), expanded, outputPad);
