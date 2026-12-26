# Sprints

Work on Yify runs in one-week sprints that start and end when the weekly usage limit resets, on Thursdays at 11:30 IST. [The Scrum skill](../../.agents/skills/yify-scrum/SKILL.md) is the process: roles, ceremonies, the Definitions of Ready and Done, and the budget. This folder is its record.

The backlog and the records change on the `sprints` branch and reach `main` at each sprint close, in a pull request that the owner approves. Between closes this folder on `main` is behind the open sprint.

| File | What it holds |
| --- | --- |
| [backlog.md](backlog.md) | The product backlog in the Product Owner's order: ready items sized in agent runs, and items missing something |
| [\_template.md](_template.md) | The shape of a sprint record, with the first budget and run sizes |
| `YYYY-MM-DD-sprint-NN.md` | One record per sprint, named for its start day: budget, run sizes, plan, daily scrum, review and retro |

## Commands

Each ceremony starts with one command, and none of them needs an agent:

| Command | What it prints |
| --- | --- |
| `node scripts/agents/sprint.mts candidates` | OpenSpec changes by open tasks, to refine the backlog from |
| `node scripts/agents/sprint.mts plan` | The next sprint, drawn from the backlog; `--write` creates its record |
| `node scripts/agents/sprint.mts daily --write` | Today's line: item states and tokens read against the budget |
| `node scripts/agents/sprint.mts review` | What finished, shipped and landed in the window |
| `node scripts/agents/sprint.mts retro` | Planned against used, per item and per agent type |
| `node scripts/agents/sprint.mts check` | The format and size rules below; `yarn test` runs them too |

## What the numbers mean

- **Read tokens** are what the models read: input, cache writes and cache reads, summed over every model call. A call reads its whole context again, so this is calls times context, the cost that grows when an agent runs long. Output tokens are small beside it and aren't budgeted.
- **A run** is one agent from its brief to its report. A run that names an item of the plan in its description, such as `PB012 Fix the header`, or in the first lines of its brief is paid from the Plan line. Every other agent run is paid from the Reserve. Main sessions have their own line.
- **One percent of the week** turns read tokens into a share of the weekly limit. The first value is a seed taken from another repository's measurement. Each close replaces it with a measured one, from the limit that the usage page shows.
- The meter reads the Claude Code transcripts under `~/.claude/projects` on this machine: the sessions started in this repository's checkouts for the budget lines, and every session for the total that measures one percent. A session started in a worktree that has since been removed counts only in that total. Work on another machine or in another tool uses the same limit and isn't counted, so the usage page is the truth and the meter is the daily estimate.
- Transcripts don't last: Claude Code removes old ones. The daily line keeps each day's numbers in the record: write it every day, and run `retro` before the reset.

## Rules the tests enforce

`node scripts/agents/sprint.mts check` fails, and so does `yarn test`, when the backlog or a record breaks one of these:

- A record or the backlog is at most 12,000 bytes. A sprint plans at most 10 items, within its Plan line, with at most 3 in `doing`.
- The backlog holds at most 15 ready items and 25 that are not ready. Every item has an ID such as `PB001`, used once, and a source. A ready item has its runs; another says what it is missing.
- Item states are `todo`, `doing`, `blocked`, `done`, `shipped` and `dropped`. A `done` or `shipped` item names its evidence: the pull request, the commit or the version.
- The four budget lines add up to 100% and each is its share of the week. Runs name agent types that have a row under Run sizes, and an open sprint's types exist in `.claude/agents`.
- The daily scrum has at most 24 lines, the review 20 and the retro 12. At most 6 questions wait for the Product Owner. A closed sprint has its review and its retro.
- One sprint is open at a time, and an item is in the backlog or in the open sprint, not both.

## What a record never holds

Credentials, signed addresses, a user's private data or the text of a private message. Name an issue by its ID and a report by its date.
