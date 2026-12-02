# F6 — Configure the audit channel

| Check | Pass when                                                                                                                                                                                                                                                                                                                        |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F6.1  | The server-only `/honeypot` command adds `audit set` and `audit remove` with no arguments. Both require **Administrator** at runtime. Success, no-op, and error replies are private and linked to the interaction.                                                                                                               |
| F6.2  | A server starts with no audit channel configured. `/honeypot audit set` assigns the ordinary text channel where the admin runs it. The bot checks its effective **View Channel** and **Send Messages** in that channel, including overrides. It names the channel in the confirmation after saving.                              |
| F6.3  | Running `/honeypot audit set` in a different eligible channel replaces the previous audit channel. Repeating it in the assigned channel changes nothing and privately confirms that the channel is already set if setup permissions are still in place. The saved assignment survives a restart and applies only to that server. |
| F6.4  | An unsupported channel, missing permissions, or failed save produces a private explanation and preserves the previous assignment. Either set command rejects an attempt to use the same channel for both the honeypot and its audit messages. The reply tells the admin to choose a different channel.                           |
| F6.5  | An admin can run `/honeypot audit remove` from any server channel where the command is available, even if the bot has lost access to the audit channel. The private reply confirms removal or says that no audit channel is configured. Existing audit messages and the honeypot assignment remain in place.                     |
| F6.6  | Existing saved honeypots continue to work after upgrading, with audit delivery disabled until an admin sets an audit channel. Setting or removing an audit channel leaves the honeypot assignment intact.                                                                                                                        |

## Exact command replies

`{channelId}` is replaced with the Discord channel ID so `<#{channelId}>` renders as a channel mention. Every reply below is private.

Check the server context, administrator permission, and command action before inspecting the channel. For audit set, check channel type, **View Channel**, and **Send Messages** before checking for an overlapping assignment and saving. The existing permissions for `/honeypot set` still apply before checking for an overlap.

| When                                                                                   | Reply                                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Audit channel set for the first time or replaced                                       | `Honeypot audit messages will be sent to <#{channelId}>.`                                                                 |
| Audit set repeated in the current audit channel, with setup permissions still in place | `<#{channelId}> is already set as the audit channel.`                                                                     |
| Audit set in the watched honeypot channel                                              | `This channel is the honeypot. Run /honeypot audit set in a different channel.`                                           |
| Honeypot set in the configured audit channel                                           | `This is the audit channel. Run /honeypot set in a different channel, or run /honeypot audit remove to use this channel.` |
| Audit set in an unsupported channel type                                               | `Use /honeypot audit set in an ordinary server text channel.`                                                             |
| Audit set without effective **View Channel**                                           | `I need View Channel permission in this channel.`                                                                         |
| Audit set without effective **Send Messages**                                          | `I need Send Messages permission in this channel.`                                                                        |
| Audit channel removed                                                                  | `The audit channel was removed.`                                                                                          |
| Audit remove with no active assignment                                                 | `There is no audit channel configured.`                                                                                   |
| Audit set or remove cannot save the setting                                            | `Could not save the audit channel setting. Try again or contact the bot operator.`                                        |
| Audit command reaches the handler outside a server                                     | `This command can only be used in a server.`                                                                              |
| Audit command reaches the handler without **Administrator**                            | `You need the Administrator permission to configure the honeypot.`                                                        |
| Unsupported command group or action reaches the handler                                | `Unknown honeypot action. Run /honeypot to see the available commands.`                                                   |

## Planned evidence

Verify the command shape, runtime access, private replies, setup checks, failed saves, restart persistence, removal, and existing state compatibility in local tests. Test both overlap directions, including simultaneous set commands. Use the [audit channel journey](../user-journeys/J5-configure-and-read-audit.md) for a disposable Discord server check.

## Result

**Automated: Verified with substitute** — Command tests checked the registered command shape, authorization, permission order, and exact private replies. They covered first set, repeat set, replacement, conflicting channel assignments, removal, and storage errors.

**Local persistence: Pass** — Store tests reopened legacy and updated files, checked assignment isolation by server, verified concurrent overlap rejection and no-op behavior, and confirmed both assignments survived failed writes.

**Unverified (live)** — No Discord connection was made.
