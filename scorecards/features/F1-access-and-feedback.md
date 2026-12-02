# F1 — Access and feedback

| Check | Pass when                                                                                                                                                                                                                                                |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1.1  | The guild-only `/honeypot` command offers argument-free `set` and `remove` actions and the [audit command group](F6-audit-channel-configuration.md). `/honeypot set` targets the channel where it was invoked. Neither watch action is available in DMs. |
| F1.2  | Both actions check server administrator permission at runtime. A non-admin cannot change the setting, even if Discord allows the interaction to reach the bot.                                                                                           |
| F1.3  | Success, no-op, and error results use the Discord interaction reply (`interaction.reply`) with ephemeral visibility: only the invoking user sees the response, linked to the slash command. No public setup warning is posted.                           |

## Planned evidence

Mocked command registration, permission, reply, and no-write checks via `npm test`. Live: [J1](../user-journeys/J1-install-and-arm.md), [J3](../user-journeys/J3-move-restart-and-disable.md), and [J4](../user-journeys/J4-handle-permission-loss.md).

## Result

**Automated: Verified with substitute** — `registers argument-free watch and audit commands for guild administrators`, `denies the command outside a guild`, and `denies both subcommands without runtime Administrator permission` checked the command payload and runtime access. `J1 — install and arm (mocked Discord)` checked private success, no-op, and denial replies without a public setup warning.

**Unverified (live)** — no Discord connection was made.
