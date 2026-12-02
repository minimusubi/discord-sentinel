# Discord Sentinel project brief

Discord Sentinel is a TypeScript bot that runs on Node.js and uses discord.js. A new message directly in a designated text channel triggers enforcement based on where it was posted, not what it says.

## Start here

- [AGENTS.md](AGENTS.md) governs repository workflow and coding conventions. [README.md](README.md) is the operator guide; use it for installation, environment variables, and disposable-server setup.
- [package.json](package.json) defines the supported runtime and commands; [package-lock.json](package-lock.json) pins dependencies. The entry point executes directly without a build.
- Pick the affected feature and journey checks below, then read the corresponding handler and tests before editing. If implementation and acceptance criteria disagree, report the discrepancy rather than treating a historical result as proof.

## Architecture map

- [src/index.ts](src/index.ts) validates startup configuration, opens state before login, wires the client, registers the global command on first ready, and handles shutdown. Startup state, login, and command registration failures set a nonzero exit code; login and registration failures also tear down the client.
- [src/bot.ts](src/bot.ts) configures intents, registers `/honeypot`, and routes interactions and messages. Shard readiness and same-turn raw packet matching gate message delivery; a `WeakSet` suppresses re-emission of cached message objects. Start with [test/gateway.test.ts](test/gateway.test.ts) when changing SDK dispatch or replay handling.
- [src/honeypot-command.ts](src/honeypot-command.ts) defines the server-only slash command, checks administrator and setup permissions, and reports store outcomes privately. See [test/honeypot-command.test.ts](test/honeypot-command.test.ts).
- [src/message-handler.ts](src/message-handler.ts) checks the exact watched channel, starts the ban and targeted deletion, and sanitizes Discord errors. [src/diagnostics.ts](src/diagnostics.ts) contains logger failures so they do not reject event listeners. See [test/message-handler.test.ts](test/message-handler.test.ts).
- [src/startup-state.ts](src/startup-state.ts) validates the data directory and opens the fixed state filename. [src/watch-store.ts](src/watch-store.ts) loads and validates the guild-to-channel JSON map and serializes updates. See [test/startup-state.test.ts](test/startup-state.test.ts) and [test/watch-store.test.ts](test/watch-store.test.ts).
- [test/honeypot-journeys.test.ts](test/honeypot-journeys.test.ts) connects the handlers and real temporary state to mocked Discord behavior.

## Behavior invariants and failure boundaries

- **Command and state:** Each server can have one watched channel and one audit channel, both ordinary text channels. The channels must be different. `set` checks the bot's **View Channel** and **Manage Messages** in the target channel and **Ban Members** on the server. `audit set` checks **View Channel** and **Send Messages** in the target channel. Both remove actions work when these setup permissions are missing. Replies are ephemeral, repeat actions are no-ops, and a permission denial or failed save preserves the previous assignments. The store publishes its new in-memory map only after renaming the written temporary file into place. A missing file in a valid directory starts with an empty map. Invalid or unreadable existing state fails startup.
- **Event admission:** Only a new live message directly in the configured ordinary text channel qualifies. No threads, DMs, edits, pre-ready delivery, replay, history scans, or backfill. A missing or inaccessible watched channel never falls back to another one. The handler reads the watch for each event; removal or replacement stops new actions in the old channel but does not cancel requests already sent or reverse a ban.
- **Independent enforcement:** Attempt one targeted deletion per admitted watched message, including bot, webhook, and system messages. Separately attempt a ban for an eligible human author, with no staff exemption. Send `deleteMessageSeconds: 60` and the exact reason `Auto ban: User posted in #CHANNEL_NAME`. Discord applies the same-guild, author-only cleanup on successful ban. Neither action waits for the other; failure of either does not block the other. Discord's Unknown Message means the message is already gone; other deletion failures are logged separately without a handler retry.
- **Data and diagnostics:** The handler does not inspect, log, or persist message content. Message Content intent is off, but discord.js retains its default in-memory cache, which can contain content Discord provides without the intent. Enforcement diagnostics use identifiers and optional numeric error fields, not raw SDK errors, message content, or success claims on failure.

## Verification and scorecard routing

After `npm ci`, use `npm run typecheck` to check the TypeScript source and tests, `npm test` for the Node test suite, `npm run lint` for ESLint, and `npm exec -- prettier --check <changed paths>` for formatting. For a focused regression, use `npm test --` followed by the relevant test path above. These checks run without a Discord token or live connection.

- Command access and feedback: [F1](scorecards/features/F1-access-and-feedback.md), [J1](scorecards/user-journeys/J1-install-and-arm.md).
- Set and replace: [F2](scorecards/features/F2-set-and-replace.md), J1, [J3](scorecards/user-journeys/J3-move-restart-and-disable.md), [J4](scorecards/user-journeys/J4-handle-permission-loss.md).
- Disable, persistence, and startup: [F3](scorecards/features/F3-disable-and-restore.md), J3, J4.
- Exact trigger, deletion, cleanup, and recovery: [F4](scorecards/features/F4-exact-trigger.md), [F5](scorecards/features/F5-failure-and-recovery.md), [J2](scorecards/user-journeys/J2-trigger-and-verify-ban.md), J3, J4.
- Audit channel configuration and messages: [F6](scorecards/features/F6-audit-channel-configuration.md), [F7](scorecards/features/F7-audit-outcomes.md), [J5](scorecards/user-journeys/J5-configure-and-read-audit.md).

In a handoff, cite the affected check IDs, changed files, exact commands and outcomes, and any skipped or unverified checks. Mark mocked Discord calls, dispatcher packets, and simulated moderation outcomes as **Verified with substitute**, not live passes. Report real local filesystem evidence separately; F3 records that its unreadable-directory case was skipped on Windows. Installation, Discord permissions and role hierarchy, bans and audit entries, deletion and cleanup, reconnect behavior, and native unban remain **Unverified (live)** in the existing scorecards. Use the README's disposable-server setup for any live acceptance work; never substitute production or infer a live pass from a mock.
