# F5 — Ban reason, failure, and recovery

| Check | Pass when                                                                                                                                                                                                                                                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F5.1  | Every auto-ban request supplies `Auto ban: User posted in #CHANNEL_NAME` as its reason, substituting the triggering channel's name without changing case, punctuation, or spacing in the fixed portion. For `honeypot`, the exact reason is `Auto ban: User posted in #honeypot`. The reason uses the channel name, not its ID or mention markup. |
| F5.2  | A successful ban appears in Discord with the same reason.                                                                                                                                                                                                                                                                                         |
| F5.3  | When Discord rejects the action (including missing permissions or role hierarchy) or the request fails, operator logs record the server ID, channel ID, author ID, and failure without recording message content or claiming success.                                                                                                             |
| F5.4  | An authorized moderator can unban the member using Discord's native moderation tools. `/honeypot remove` stops future triggers but does not undo an existing ban.                                                                                                                                                                                 |

## Planned evidence

Mocked ban payloads for multiple channel names and failure cases via `npm test`. Live: exact audit-log reason in [J2](../user-journeys/J2-trigger-and-verify-ban.md), native unban in [J3](../user-journeys/J3-move-restart-and-disable.md), and denied enforcement in [J4](../user-journeys/J4-handle-permission-loss.md).

## Result

**Automated: Verified with substitute** — `immediately requests a guild ban with 60 seconds of message cleanup` and `bans a staff author without reading content or attachments` checked exact reasons. `logs a denied Discord ban once with only safe fields` and `awaits asynchronous failure logging and contains logger rejection` checked safe diagnostics. `J2 — trigger and verify a ban (mocked Discord)`, `J3 — move, restart, and disable (mocked Discord)`, and `J4 — handle permission loss (mocked Discord)` checked the fake audit entry, retained ban after disable, and unchanged membership after failed enforcement.

**Unverified (live)** — no Discord connection was made; actual audit-log display and native unban were not exercised.
