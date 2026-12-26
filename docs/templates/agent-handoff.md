# Development handoff

Copy this structure into the task's OpenSpec evidence, the pull request description or a working note. Keep only relevant fields. Do not commit credentials, signed URLs or raw private payloads. See [the workflow guide](../agent-workflows.md).

## Task and checkout

- Requested outcome and scope:
- Repository, branch/worktree and base/current revision:
- OpenSpec change / issue / PR:
- Unrelated existing edits to preserve:

## Changes and ownership

- Reproduction or acceptance criteria:
- Implemented behavior and affected layers/platforms:
- Owned paths and concurrent contributors still working:
- Shared outputs/manifests reserved by a contributor:

## Validation evidence

| Command or case | Revision/build and environment | Observed result | Evidence |
| --- | --- | --- | --- |
| Record the exact command or stable case ID | Identify dirty changes if uncommitted | PASS / FAIL / BLOCKED / NOT RUN, with reason | Link or concise output |

Record failed attempts and relevant fixes, not just the final green summary. Keep automated and build evidence separate from acceptance on a running target. A check that needs a deployment or a device goes under "Deferred checks" in the pull request.

## Remaining work and handback

- Unresolved findings and prerequisites, with the next concrete command/action:
- Latest PR head/check state if merging is in scope:
- Temporary processes, fixtures, accounts or configuration touched:
- Restoration verified, or exact cleanup still outstanding:
- What another contributor must know before resuming:
