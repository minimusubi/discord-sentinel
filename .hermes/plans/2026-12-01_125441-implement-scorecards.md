# Implement the Discord Sentinel scorecards

## Summary

Delegate implementation and verification of F1–F5 and J1–J4. Keep application code in `src/` and run it directly as JavaScript with Node, without a TypeScript build.

## Key changes

- **Runtime:** Add `src/index.js` and `src/bot.js` to configure the Discord client, register the guild-only command, and wire interaction and message-create handlers. Use only Guilds and GuildMessages intents. Add `npm start` and `npm test` in `package.json`; keep `package-lock.json` in sync if dependency or package metadata changes. Replace the stale Nuxt-based setup in `eslint.config.mjs` with a Node configuration.
- **Administration and persistence:** Add `src/honeypot-command.js` and `src/watch-store.js`. Require Administrator at runtime; reply ephemerally for every outcome. Set or replace one ordinary text channel per guild only after checking channel visibility and Ban Members permission. Remove from any guild channel where the command is available. The bot, command handler, and message handler share the same store. Serialize updates and publish them only after a successful atomic save. Restore settings on restart and fail closed on unreadable state.
- **Enforcement:** Add `src/message-handler.js` to attempt one guild ban for a newly delivered human message directly in the watched channel, without accessing content or deleting history. Use the exact scorecard reason. Log failures with guild, channel, and author IDs; leave existing bans and native unbans to Discord. Do not fetch historical messages or fall back from an unavailable channel.
- **Evidence and setup:** Add `test/watch-store.test.js`, `test/honeypot-command.test.js`, `test/message-handler.test.js`, and `test/honeypot-journeys.test.js` for isolated checks and mocked journeys through the bot wiring. Add `README.md` for install, run, permissions, and disposable-server verification, and `.gitignore` for dependencies, local credentials, and runtime state. Record actual automated and live results separately in `scorecards/features/F1-access-and-feedback.md`, `F2-set-and-replace.md`, `F3-disable-and-restore.md`, `F4-exact-trigger.md`, `F5-failure-and-recovery.md`, and `scorecards/user-journeys/J1-install-and-arm.md`, `J2-trigger-and-verify-ban.md`, `J3-move-restart-and-disable.md`, `J4-handle-permission-loss.md`; fix J1’s broken feature links.

## Test plan

- `npm test` — run feature tests and mocked journeys, including restart, permission loss, and failure paths.
- `npx eslint src test` — check the new Node source and tests.
- `npx prettier --check src test README.md` — check formatting.
- `npm start` with no token — verify that Node launches the entry point without a build and exits with an actionable diagnostic instead of connecting.
- Run J1–J4 against Discord only if a disposable server, authorized actors, and a securely configured bot are available. Otherwise record live verification as outstanding.

## Assumptions

- One bot process owns each settings file. Automated checks never connect to Discord or apply real bans. No production deployment or testing is in scope.
