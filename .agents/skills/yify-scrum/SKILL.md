---
name: yify-scrum
description: Plan, run, review and close one-week sprints on Yify with the repository's agent types - backlog refinement, sprint planning, the daily scrum, review and retro, the Definitions of Ready and Done, and the weekly token budget. Use when the user asks for a sprint, a backlog, a plan for the week, progress against the plan, or a review or retro. A single fix or a release on its own goes straight to yify-development and yify-qa.
---

# Yify Scrum

Run the week as one sprint that fits inside the weekly usage limit. Scripts do the counting, the records stay small, and agents are spent on the work, not on the ceremonies. The backlog and the sprint records are in [docs/sprints](../../../docs/sprints/README.md).

## Roles

- **Product Owner: the user.** They order the backlog, accept each review, and approve outward actions under their own standing rules. This skill adds no approval and removes none: current user scope and authorization take precedence over it.
- **Scrum Master: the main session.** Only it starts agents and talks to the user. Follow the delegation rules in [CLAUDE.md](../../../CLAUDE.md): the type for each task, three agents at most, one brief with the whole scope, background commands for waits.
- **Developers:** `engineer`, `spec-writer`, `maintainer` and `docs-writer`. **QA:** `device-tester`, with `browser-operator` for exact browser chores. **Review:** `reviewer`. **Research and chores:** `investigator`, `Explore` and `command-runner`.
- There is no agent type for the Scrum Master or the Product Owner. A subagent can't start agents or reach the user, and no agent approves in the user's place.

## Cadence

- A sprint is one week, from Thursday 11:30 IST to the next: the hours at which the weekly limit resets. The budget is whole at the start and its remainder is known at the end.
- On Thursday before 11:30, review and retro close the sprint on what is left of its week. After the reset, planning opens the next one. The daily scrum runs once every IST day.
- A sprint doesn't hold a release back. A merge into `main` that changes more than documentation or the Dependabot settings deploys production, so a fix ships when the owner approves its merge, and the review lists what merged.
- The backlog and the sprint records change on one records branch, `sprints`, in its own worktree, so planning reads the last close without waiting for a merge.
- They reach `main` at each sprint close, in a squash-merged pull request of their own that the close opens. It changes documentation alone, so it needs no deploy of its own, and like every merge it needs the owner's go-ahead. After that merge the branch starts again from the latest `origin/main`.

## Where things live

| What | Where |
| --- | --- |
| The ordered backlog | [docs/sprints/backlog.md](../../../docs/sprints/backlog.md) |
| A sprint's record | One file in [docs/sprints](../../../docs/sprints/README.md), from [the template](../../../docs/sprints/_template.md) |
| Work that needs a spec | An OpenSpec change, as [the workflow guide](../../../docs/agent-workflows.md) describes; the backlog row names it |
| A decision that amends the design record | A dated section of `docs/v2/handoff.md`, as its earlier sections do |
| Checks that need a deployment or a device | "Deferred checks" in the pull request |
| Unfinished work | [The handoff template](../../../docs/templates/agent-handoff.md) |
| The user's standing rules | The session's memory. Read them there; don't copy them into the repository |

Link to these from a backlog row or a sprint record. Don't copy tasks, test cases or release notes into them.

## Capacity: agent runs and read tokens

Plan in agent runs and measure in read tokens, which [the sprint folder](../../../docs/sprints/README.md#what-the-numbers-mean) defines. Don't use story points.

- Each record has four budget lines. **Plan** pays for runs that name an item of the plan. **Reserve** pays for every other agent run: defects, the releases they force, chores. **Main session** pays for the ceremonies, orchestration and direct work. **Untouched** is never planned.
- Each record has a standard run and a cap for every agent type. An item's size is its runs, such as `engineer 1, device-tester 1`, and its cost is those runs at their standard sizes. Planning measures the standard sizes again from the last sprint's runs.
- Put the item's ID first in the agent's description, such as `PB012 Fix the header`, and `Item: PB012` on the first line of its brief. The meter finds the run by that ID. A run without one counts against the Reserve.
- Size an item at two runs of one developer type at most. Split a larger one, or give it an OpenSpec change with task groups that are items of their own.
- Keep runs inside their cap: one brief, one result, a fresh agent for the next step. Spend the cheapest type that can do the step, and no type at all where a command does it.
- Fable has its own limit. Plan two `reviewer` runs a sprint at most, for the cases CLAUDE.md names. The daily line counts Fable runs apart.
- This repository plans with 25% of the week, because other projects draw on the same limit. The meter counts the sessions started in this repository's checkouts. The daily scrum also prints what every project on this machine used, and never writes that figure into a record.

## Definition of Ready

A backlog row moves to Ready when all of these hold:

1. It says in one sentence what a user or the owner will see.
2. Its acceptance is named: the test, the script or the check that will prove it.
3. Its source is linked: an OpenSpec change, a Sentry issue ID, a record or a commit.
4. A defect is reproduced, or pinned to code by a failing test or an `investigator` finding.
5. It has an OpenSpec change that validates if it changes what users see on more than one platform, or changes the `/api/v2` contract, or needs more than two developer runs. Chores, dependency bumps and documentation need none.
6. Its targets are named, and the devices, builds and accounts its test needs are available or listed as a prerequisite.
7. It is sized in runs per agent type.
8. Nothing that only the Product Owner can answer is still open.

## Definition of Done

An item is `done` when every line that applies to it holds, and `shipped` when the fifth does too:

1. The change is on its own branch, in its own worktree, as [CLAUDE.md](../../../CLAUDE.md) asks, and a defect has a test that fails without its fix.
2. The local gates pass on that commit: `yarn verify`, and for a web-visible change `yarn export:web && yarn check:web`.
3. It is pushed, its pull request is open, and CI is green on the pull request's head, not on an older commit.
4. A change to what a user sees or does is checked on the exact build as [the QA skill](../yify-qa/SKILL.md) asks, and the pull request shows the result. A check that could not run is listed as not run.
5. It is merged with the Product Owner's word, and what users get is confirmed: the deploy workflow is green, `https://yify.expo.app` serves the new deployment and its live checks pass.
6. The records are closed: OpenSpec tasks ticked with their evidence, the sprint row carrying the pull request and the version, and a handoff for any part left unfinished.

## Ceremonies

| Ceremony | When | Inputs | Who runs it | Output | Limit |
| --- | --- | --- | --- | --- | --- |
| Refinement | Any day before planning | `candidates`, Sentry, the records, the Product Owner's asks | `investigator` pins a defect, `spec-writer` writes a spec; the Scrum Master writes the row | Backlog rows that meet the Definition of Ready | 15 ready rows, 25 others; a tenth of the Plan line |
| Planning | Thursday, after the reset | `plan`: window, budget, run sizes, rows up to the cut line | The script and the Scrum Master; the Product Owner confirms | The sprint record with its goal; its rows leave the backlog | 10 items; one message of 15 lines |
| Daily scrum | Once every IST day | `daily`: item states, tokens read against each budget line | The script; the Scrum Master follows its `Act:` lines | One line in the record | One line a day |
| Review | Thursday, before the reset | `review`: items, commits, other runs | The script and the Scrum Master; `docs-writer` only for notes that ship; the Product Owner accepts | The Review section and final item states | 20 lines; a summary of 10 |
| Retro | Straight after the review | `retro`: planned against used, breaches; the weekly limit | The script and the Scrum Master | The Retro section, the limit read at close, and the record closed | 12 lines; 3 lessons; 2 actions |

Every command is `node scripts/agents/sprint.mts <name>`, and none needs an agent.

### Planning

1. Run `plan`. It names the window, measures one percent of the week and the run sizes, and takes unfinished items first, then Ready rows from the top until the Plan line or 10 items.
2. Change the order only with the Product Owner. Run `plan --write`, then write the goal in the record's title.
3. Send the Product Owner one message: the goal, the items, the budget and the first row that didn't fit. Their reply fixes the sprint. Then set `State: active` and commit the record and the backlog together on the `sprints` branch, in its own worktree. Don't ask again for an order they already gave.

### During the sprint

- Move a row through `todo`, `doing` and `done` or `shipped`, with 3 rows in `doing` at most. Use `blocked` with the reason in Evidence, and `dropped` when the Product Owner drops it.
- Put the pull request, the commit or the version in Evidence when an agent reports. Run `node scripts/agents/sprint.mts check` after an edit.
- A question for the Product Owner goes under "Needs the Product Owner" and into the next batched message. Don't stop work that doesn't depend on it.

### Daily scrum

Run `daily --write` once a day. It prints the item states, each budget line and what to do:

| `Act:` line | Do |
| --- | --- |
| Plan is ahead of the window | Move the last `todo` row back to the top of the backlog |
| Main session is ahead | Take fewer, larger turns; leave chores to scripts and `command-runner` |
| Reserve is nearly spent | Pause `todo` rows so defects keep their budget; tell the Product Owner |
| Today used 3.75% of the week | Start no planned run before tomorrow |
| The untouched share is in use | Stop planned runs and ask the Product Owner |
| Every project together has used the week | Stop planned runs and ask the Product Owner: other projects spent it |
| Over its cap | Split what is left of that item; brief a fresh agent |
| More than 3 agents ran | Queue the next run |

The line rides in the next commit on the `sprints` branch. Add words only after `Note:` on that line; the script keeps them.

### Review and retro

1. Run `review`. Set each row's final state and Evidence, and write the Review section: what finished, what shipped, what didn't finish and why.
2. Send the Product Owner the summary and ask for the weekly limit's percentage from the usage page. Write it in `Limit used at close`.
3. Run `retro`. Write the Retro section: the numbers that matter, three lessons at most and two actions at most. An action is an edit to a skill, an agent type or a script, or a backlog row. A changed agent type or CLAUDE.md needs the user's own word.
4. Set `State: closed` and commit on the `sprints` branch. Then open a pull request from that branch into `main`, and ask the Product Owner for the go-ahead to merge it once its checks have passed: the records reach `main` at each close. Unfinished rows stay in the closed record as they are. The next `plan` takes them first, and returns one that no longer fits to the top of the backlog.

## Work nobody planned

- **A defect is fixed now.** A defect that users can see, found by a monitor, a test or a report, isn't a backlog row for a later sprint: fix it, test it and take it to a pull request from the Reserve. If the Reserve runs out, planned rows give way, lowest first.
- **A new request** goes to the backlog for the Product Owner to place. It enters the running sprint only if they say so, and a row of the same size leaves.

## Maintaining this skill

The scripts are covered by `tests/agents/sprint.test.mts`, and `tests/agents/records.test.mts` applies their format rules to the real records. This skill has had no paired skill-creator evaluation yet. Keep it short: every session that runs a ceremony reads all of it.
