# J2 — Trigger and verify a ban

**Setup:** Disposable Discord server with an administrator, a consenting test member below the bot in the role hierarchy, and two ordinary text channels. Channel A is named `honeypot`; B is not watched. Give the bot **Manage Messages** in A. Have the test member post a control in A more than 60 seconds before the trigger. Before arming A, have the admin post another control there. Have the test member post a control in a second disposable server with no watch configured. Record the message links; keep the other-author and other-server controls within 60 seconds of the trigger. Then arm A. The admin can view the ban list and audit log. Do not run this journey in production.

| Step | Actor and action                                                                       | Pass when                                                                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| J2.1 | Test member posts in B.                                                                | Posting in B does not trigger a ban or deletion.                                                                                                                                   |
| J2.2 | Within 60 seconds of posting in B, the test member posts once directly in `#honeypot`. | The bot bans that member without another command or confirmation. The ban list shows the correct account.                                                                          |
| J2.3 | Admin checks the matching ban entry in Discord's audit log.                            | The bot is the actor, the test member is the target, and the reason is exactly `Auto ban: User posted in #honeypot`.                                                               |
| J2.4 | Admin checks the trigger and recorded control links after the ban.                     | The new watched message and the banned member's recent message in B are gone. The older message, the admin's message, and the banned member's message in the second server remain. |
| J2.5 | A test bot posts directly in `#honeypot`.                                              | The bot's message is gone and no ban is recorded for the test bot.                                                                                                                 |

**Features:** [F4 — Exact trigger](../features/F4-exact-trigger.md), [F5 — Ban reason, failure, and recovery](../features/F5-failure-and-recovery.md).

## Result

**Automated: Verified with substitute** — `J2 — trigger and verify a ban (mocked Discord)` confirmed no attempt in B, one attempt targeting the test member in A, and a matching fake ban and audit entry with `Auto ban: User posted in #honeypot`.

**Automated deletion: Verified with substitute** — the same journey checked the exact `deleteMessageSeconds: 60` option and modeled removal of the banned member's recent unwatched message while preserving the older, other-author, and other-server controls. The bot attempted targeted deletion only for the new human and bot messages in A, did not fetch history, and did not attempt to ban the bot. Handler tests verified that targeted deletion starts while an eligible ban is still pending.

**Unverified (live)** — no Discord ban list, audit log, or channel messages were checked.
