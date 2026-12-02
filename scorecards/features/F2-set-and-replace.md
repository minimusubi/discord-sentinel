# F2 — Set and replace the honeypot

| Check | Pass when                                                                                                                                                                                                                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F2.1  | With no watched channel, `/honeypot set` in an ordinary server text channel makes that channel the only honeypot. Before saving, the bot checks **View Channel** and **Manage Messages** in the target channel, taking permission overrides into account, and **Ban Members** on the server. |
| F2.2  | The private success reply names the channel and says that posting there triggers a ban. Success is reported only after the setting is saved.                                                                                                                                                 |
| F2.3  | If the setup permissions are still in place, running `/honeypot set` in the already-watched channel changes nothing and privately says that the channel is already set as the honeypot.                                                                                                      |
| F2.4  | Running `/honeypot set` in a different eligible channel replaces the old channel without asking for confirmation. The private success reply names the new channel; only that channel is watched.                                                                                             |
| F2.5  | An unsupported channel type, missing setup permission, or failed save returns a private error and leaves the previous setting intact. When a permission is missing, the reply names it and says whether the bot needs it in the channel or on the server.                                    |

## Planned evidence

Mocked first set, repeat set, replacement, invalid channel, denied permissions, and failed persistence via `npm test`. Live: [J1](../user-journeys/J1-install-and-arm.md), [J3](../user-journeys/J3-move-restart-and-disable.md), and [J4](../user-journeys/J4-handle-permission-loss.md).

## Result

**Automated: Verified with substitute** — `J1 — install and arm (mocked Discord)` reopened the real state file during the reply to verify that the save happened first. `setting a different eligible channel replaces the active channel`, `repeating set trusts the serialized no-op result without reading the store`, and `an overlapping set of the former channel waits for removal and then restores it` covered the watch transitions. `set rejects non-GuildText, inaccessible, or unbannable channels without store access` and `save failures do not confirm a change, disclose error details, or block a retry` covered private rejection and preservation of the prior watch.

`a channel-level Manage Messages denial leaves the active watch in place` modeled a server-level grant with the permission denied in the target channel. The command replied privately and kept the existing watch without writing a new setting.

**Unverified (live)** — no Discord connection was made.
