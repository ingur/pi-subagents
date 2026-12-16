<p align="center">
  <h1 align="center">pi-subagents</h1>
</p>

![pi-subagents](preview.png)

<p align="center">
  A small <a href="https://pi.dev">pi</a> extension for running subagents in the background.
</p>

## Features

- Run one or more subagents at the same time
- Send a subagent more instructions, or continue with it later
- Same model and tools as your agent, or pick another model
- List, read and stop subagents with `/subagents`

## Install

Requires pi 1.10+, Node 22.19+ and a [Nerd Font](https://www.nerdfonts.com) on Linux or macOS.

```sh
pi install git:github.com/ingur/pi-subagents
```

For example, ask pi to "review this in a subagent".

## Good to know

- A subagent doesn't see your conversation, only the task it gets.
- It works on the same files as your agent, unless it gets another folder.
- Subagents stop when you quit pi or use `/reload`, `/new`, `/resume` or `/fork`. Your agent can continue them when you come back.

## Development

```sh
dev/try-pi  # pi with this checkout, separate from your own setup
npm test
```
