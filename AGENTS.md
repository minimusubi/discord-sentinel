# Repository guidance

## Lead agent

The top-level agent handling the user’s request is the lead agent by default. An agent spawned by another agent is never the lead agent, even if it delegates work of its own.

As lead agent, read the instructions required to delegate, then assign the work to a subagent before running any repository command. Delegate all investigation, file reads, searches, Git commands, edits, and verification, including one-off checks and follow-up commands.

Coordinate the work and review the evidence subagents return. Request any additional checks through a subagent. If delegation is unavailable, report the blocker.

## Coding

Write readable, maintainable code with descriptive names and focused files. For detailed conventions, read [coding guidance](instructions/CODING.md) when writing or reviewing code.

Consult the relevant sections of [PROJECT.md](PROJECT.md) when locating where a behavior is implemented, changing behavior that spans multiple scorecards, or choosing how to verify a change.

## Acceptance

Use the success criteria and scorecards in `scorecards/features` and `scorecards/user-journeys` to assign checks, review handoffs, and verify the integrated app before handoff.

When creating or changing scorecards, follow [scorecard authoring guidance](instructions/SCORECARDS.md).

## Commits

When making commits, follow [commit guidance](instructions/COMMITS.md).

## Model routing

Agents responsible for selecting subagent models must read [model routing guidance](instructions/MODEL_ROUTING.md) before delegating. Other agents should not load it.
