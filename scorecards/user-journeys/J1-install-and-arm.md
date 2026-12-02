# J1 — Install and arm

**Setup:** Use a disposable Discord server with no honeypot configured, an administrator, an authorized test member, and two ordinary text channels, A and B. Give the bot **View Channel** in both channels, **Manage Messages** in A, and **Ban Members** on the server. Do not run this journey in production.

| Step | Actor and action                                                            | Pass when                                                                                                        |
| ---- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| J1.1 | Admin installs the bot. The test member posts once in A and B before setup. | Neither message triggers a ban.                                                                                  |
| J1.2 | Admin runs `/honeypot set` in A.                                            | The linked, ephemeral reply names A and says that posting there triggers a ban. No public warning appears.       |
| J1.3 | Admin repeats `/honeypot set` in A.                                         | Only the admin sees that A is already set. The bot does not change the watch.                                    |
| J1.4 | Test member tries `/honeypot set` in B and `/honeypot remove`.              | Both are unavailable or denied; any bot denial is ephemeral and linked to the interaction. A remains configured. |

**Features:** [F1 — Access and feedback](../features/F1-access-and-feedback.md), [F2 — Set and replace](../features/F2-set-and-replace.md).

## Result

**Automated: Verified with substitute** — `J1 — install and arm (mocked Discord)` confirmed no initial ban attempts, a private saved-channel confirmation, a repeat no-op, and both member actions denied with A unchanged.

**Local checks: Pass** — `npm test` (46 passed, 0 failed), `npx eslint src test`, and `npx prettier --check src test README.md` passed. With `DISCORD_TOKEN` unset, `npm start` launched Node directly and exited 1 with `DISCORD_TOKEN is required.` before the four-second limit.

**Unverified (live)** — no bot installation or Discord connection was attempted.
