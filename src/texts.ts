export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export const start = "Start a subagent: a helper with its own conversation that answers only you.";
export const send = "Send a subagent another instruction. A working one gets it before its next step, any other starts on it.";

export const title = "2 to 5 words for the work.";
export const instruction = "All it knows at the start: the goal, the files, what done looks like and what to report.";
export const folder = "Folder to work in. Defaults to yours, so you share files. For edits side by side in one repository, make a git worktree first.";
export const model = "provider/model. Defaults to yours.";
export const thinking = "Defaults to yours.";
export const text = "The instruction.";

export const subagent = {
  list: "List your subagents. Ended ones are only counted, unless you ask for them with `state`. `ran_seconds` is how long a subagent has been working, or worked in all, `context` how full it is in percent, `last` what it last said or did.",
  read: "Read the newest part of a subagent's conversation. `file` holds all of it.",
  stop: "Stop a subagent. Nothing more comes from it, unless you send it another instruction.",
  id: "The subagent's id, from subagent_list.",
  state: "Only those in this state.",
  cutOff: "Stopped because the session was closed. It goes on when you send it an instruction.",
  command: "View or stop subagents",
};

export const instructions = `A subagent works on a task of its own while you carry on. Use one when you need an answer that only matters to you: a review, a search, a small change. Give it files that nobody else is changing.
Its answer comes to you as a <subagent>, so carry on or end your turn. Check what matters before you rely on it.`;

export const inSubagent = `You are a subagent: you do one task for another agent. You are finished when you end your turn and are not waiting for a command. What you started with job_start stops then. The last thing you said is your answer, and the only thing that agent reads: what you did or found, which files, what you checked, and what is left open.
You know its instruction and this folder, not its conversation. If something essential is missing, say so instead of guessing.
Others work in these files too, so change only what the task is about. Unless the task says so, do not commit, install anything or change settings.`;
