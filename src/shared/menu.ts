import { DynamicBorder, type ExtensionCommandContext, type ThemeColor } from "@earendil-works/pi-coding-agent";
import { Container, type SelectItem, SelectList, Spacer, Text } from "@earendil-works/pi-tui";
import { mark, type Shown, stateOf, words } from "./look.ts";

type Choice = { title: string; body?: () => string; items: () => SelectItem[]; leave: string };
type Work = { all(): Shown[]; read(id: string): Shown; stop(id: string): Promise<void> };

const LINE_LIMIT = 12;

// pi's own menu look. What it shows is read again every second, since work goes on while it is open.
function choose(ctx: ExtensionCommandContext, { title, body, items, leave }: Choice) {
  return ctx.ui.custom<string | undefined>((tui, theme, keys, done) => {
    const color = (name: ThemeColor) => (text: string) => theme.fg(name, text);
    const look = { selectedPrefix: color("accent"), selectedText: color("accent"), description: color("muted"), scrollInfo: color("muted"), noMatch: color("muted") };
    const hint = (key: string, does: string) => `${theme.fg("dim", key)} ${theme.fg("muted", does)}`;
    const hints = [hint("↑↓", "navigate"), hint(keys.getKeys("tui.select.confirm")[0], "select"), hint(keys.getKeys("tui.select.cancel")[0], leave)].join("  ");
    let list: SelectList, box: Container;

    function draw(selected?: string) {
      const choices = items();
      list = new SelectList(choices, 10, look, { maxPrimaryColumnWidth: 60 });
      list.setSelectedIndex(Math.max(0, choices.findIndex(({ value }) => value === selected)));
      list.onSelect = item => done(item.value);
      list.onCancel = () => done(undefined);
      box = new Container();
      box.addChild(new DynamicBorder(color("border")));
      for (const part of [new Text(theme.fg("accent", theme.bold(title)), 1, 0), ...(body ? [new Text(body(), 1, 0)] : []), list, new Text(hints, 1, 0)]) {
        box.addChild(new Spacer(1));
        box.addChild(part);
      }
      box.addChild(new Spacer(1));
      box.addChild(new DynamicBorder(color("border")));
      tui.requestRender();
    }

    draw();
    const again = setInterval(() => draw(list.getSelectedItem()?.value), 1000);
    return {
      render: width => box.render(width),
      invalidate: () => box.invalidate(),
      handleInput: key => { list.handleInput(key); tui.requestRender(); },
      dispose: () => clearInterval(again),
    };
  });
}

export async function menu(ctx: ExtensionCommandContext, kind: string, { all, read, stop }: Work) {
  const { theme } = ctx.ui;
  const rows = () => all().toReversed().map(row => ({ value: row.id, label: `${mark(row.state)} ${words(row.title)}`, description: stateOf(row) }));
  for (;;) {
    if (!all().length) return ctx.ui.notify(`No ${kind}s yet.`, "info");
    const id = await choose(ctx, { title: `${kind[0].toUpperCase()}${kind.slice(1)}s`, items: rows, leave: "close" });
    if (!id) return;
    const body = () => {
      const row = read(id), text = (row.text ?? "").trim().split("\n"), more = text.length - LINE_LIMIT;
      return [
        theme.fg("muted", stateOf(row)), row.error && theme.fg("error", row.error), more > 0 && theme.fg("muted", `… ${more} earlier lines`),
        text.slice(-LINE_LIMIT).join("\n").trim() || theme.fg("muted", "Nothing yet."),
      ].filter(Boolean).join("\n\n");
    };
    const items = () => [...(read(id).state === "working" ? [{ value: "stop", label: "Stop" }] : []), { value: "back", label: "Back" }];
    if (await choose(ctx, { title: words(read(id).title), body, items, leave: "back" }) === "stop") await stop(id);
  }
}
