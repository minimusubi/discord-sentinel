# J3 — Move, restart, and disable

**Setup:** Disposable server with A watched, B unwatched, an administrator with host restart access and Discord unban permissions, and a consenting test member previously banned by the bot. Give the bot **View Channel** and **Manage Messages** in B and **Ban Members** on the server. Do not run this journey in production.

| Step | Actor and action                                                                                               | Pass when                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| J3.1 | Admin unbans the test member in Discord; member rejoins. Admin runs `/honeypot set` in B and restarts the bot. | The private reply identifies B as the new honeypot and confirms the consequence of posting there.                                           |
| J3.2 | After restart, member posts first in A, then in B.                                                             | Posting in A does not ban the member; posting in B does.                                                                                    |
| J3.3 | Admin runs `/honeypot remove` twice.                                                                           | The first linked private reply confirms removal; the second reports there is no active watch. The member's existing ban remains in Discord. |
| J3.4 | Admin unbans the member again and restarts the bot. The member rejoins and posts in both channels.             | Neither message triggers a ban. The cleared setting survived the restart.                                                                   |

**Features:** [F2 — Set and replace](../features/F2-set-and-replace.md), [F3 — Disable and restore](../features/F3-disable-and-restore.md), [F4 — Exact trigger](../features/F4-exact-trigger.md), [F5 — Ban reason, failure, and recovery](../features/F5-failure-and-recovery.md).

## Result

**Automated: Verified with substitute** — `J3 — move, restart, and disable (mocked Discord)` confirmed a private move reply, real temporary settings reopened with only B watched, private removal and repeat no-op, a fake ban retained until simulated native unban, and neither channel watched after reopening cleared settings.

**Unverified (live)** — native unban, rejoin, and restart against Discord were not exercised.
