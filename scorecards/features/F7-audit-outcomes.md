# F7 — Report honeypot outcomes

| Check | Pass when                                                                                                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F7.1  | After the moderation attempts finish for each new watched message, the bot attempts to deliver one audit message if an audit channel is configured and still assigned under F7.5. Events ignored under [F4](F4-exact-trigger.md) produce no audit entry. With no audit channel, the bot still enforces the honeypot. |
| F7.2  | The audit message identifies the author by username and user ID when Discord supplies them. It uses a readable fallback if either is missing. It includes no message content or attachment details, escapes formatting in the username, and does not ping users or roles.                                            |
| F7.3  | The audit separately reports the direct deletion of the honeypot message, the ban, and deletion of the author's other messages from the past 60 seconds. Discord returns one result for the ban and its 60-second cleanup option. The audit reports the overall cleanup outcome for that window.                     |
| F7.4  | Report the direct deletion outcome independently of the ban and cleanup. For bot, webhook, and system messages, say that the author was ineligible and report the direct deletion outcome.                                                                                                                           |
| F7.5  | Use the audit channel assigned when enforcement starts. Skip delivery if the assignment changes or is removed before sending. A message handled before an audit channel was assigned produces no audit message.                                                                                                      |
| F7.6  | Log delivery failure with the server, watched channel, and audit channel IDs without message content or raw Discord errors. Send only to the assigned channel. Enforcement runs independently, and audit messages do not trigger further audits.                                                                     |

## Exact audit message

```text
honeypot: {messageDeletion} **{username}** (`{userId}`) {banAndCleanup}
```

Use the Discord username with Markdown escaped and the numeric user ID. If unavailable, use `unknown author` for `{username}` or `unknown ID` for `{userId}`, keeping the formatting in the template. Suppress all mentions, including user, role, and everyone mentions. Report the direct deletion first, then the author’s identity and the ban and cleanup outcome. Separate each part with one space.

| Ban and cleanup outcome                                                          | `{banAndCleanup}`                                                                                        |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Discord accepted the ban request with its 60-second cleanup option               | `was banned, and their other messages from the past 60 seconds were deleted.`                            |
| Discord definitively rejected the ban request                                    | `couldn't be banned, so their other messages from the past 60 seconds weren't deleted.`                  |
| The author was ineligible for a ban and the bot did not attempt one              | `wasn't eligible for a ban or message cleanup.`                                                          |
| Discord's ban result could not be confirmed, for example after a network timeout | `may have been banned. It's unclear whether their other messages from the past 60 seconds were deleted.` |

| Direct deletion outcome                                 | `{messageDeletion}`                                       |
| ------------------------------------------------------- | --------------------------------------------------------- |
| Discord confirmed the direct deletion                   | `Deleted the honeypot message.`                           |
| Discord returned Unknown Message                        | `The honeypot message was already gone.`                  |
| Discord definitively rejected direct deletion           | `Couldn't delete the honeypot message.`                   |
| Discord's direct deletion result could not be confirmed | `Couldn't confirm that the honeypot message was deleted.` |

These examples show a successful ban and direct deletion, a successful ban with rejected direct deletion, a rejected ban with successful direct deletion, a deletion-only message, and unconfirmed results.

```text
honeypot: Deleted the honeypot message. **riverwalk** (`142345678901234567`) was banned, and their other messages from the past 60 seconds were deleted.
honeypot: Couldn't delete the honeypot message. **riverwalk** (`142345678901234567`) was banned, and their other messages from the past 60 seconds were deleted.
honeypot: Deleted the honeypot message. **riverwalk** (`142345678901234567`) couldn't be banned, so their other messages from the past 60 seconds weren’t deleted.
honeypot: The honeypot message was already gone. **test-bot** (`142345678901234568`) wasn't eligible for a ban or message cleanup.
honeypot: Couldn't confirm that the honeypot message was deleted. **riverwalk** (`142345678901234567`) may have been banned. It's unclear whether their other messages from the past 60 seconds were deleted.
```

## Planned evidence

Use mocked Discord results to exercise successful, failed, unconfirmed, and skipped actions. Cover failed delivery, ignored or duplicate message events, and changes to the audit assignment while moderation is in progress. Use the [audit channel journey](../user-journeys/J5-configure-and-read-audit.md) to check visible wording and delivery on a disposable server.

## Result

**Automated: Verified with substitute** — Mocked Discord tests checked the exact report text for successful, rejected, unconfirmed, and skipped outcomes, plus independent deletion results. They also checked author fallback, Markdown escaping, mention suppression, delivery failure logging, and suppression after an assignment changes. Gateway tests checked that duplicate events and the bot's own audit messages do not generate further reports.

**Unverified (live)** — Discord delivery and rendering remain to be checked in [J5](../user-journeys/J5-configure-and-read-audit.md).
