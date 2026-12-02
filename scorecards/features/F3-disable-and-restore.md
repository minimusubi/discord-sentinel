# F3 — Disable and restore

| Check | Pass when                                                                                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F3.1  | The bot starts with no watch for an unconfigured server. `/honeypot remove` clears that server's watch from any server channel where the command is available and privately confirms removal. Repeating it privately reports that nothing is watched.      |
| F3.2  | Both active and cleared settings survive restart. A change in one server does not affect another server.                                                                                                                                                   |
| F3.3  | A deleted or inaccessible watched channel never causes fallback to another channel.                                                                                                                                                                        |
| F3.4  | After successful removal or replacement, new events in the former channel cannot initiate a ban. A request already sent to Discord may still finish.                                                                                                       |
| F3.5  | If the configuration cannot be saved or read, the bot does not confirm a failed change or infer a watched channel from unknown state.                                                                                                                      |
| F3.6  | Startup uses `honeypots.json` in the optional `SENTINEL_DATA_DIR` and restores the same state on restart. Only the unset default (`data`) is created automatically. Blank, invalid, missing, non-directory, or unreadable custom directories stop startup. |

## Planned evidence

Temporary persisted settings and mocked message events via `npm test`: remove, repeat remove, restart from both states, two-server isolation, deleted or unavailable channels, default and custom startup directories, and rejection of invalid configuration. Live: [J3](../user-journeys/J3-move-restart-and-disable.md) and [J4](../user-journeys/J4-handle-permission-loss.md).

## Result

**Automated: Verified with substitute** — `removes from any guild channel even when bot setup permissions are missing`, `J3 — move, restart, and disable (mocked Discord)`, `ignores a message from unavailable channel`, and `uses the watch at each event and allows an already submitted ban to finish` covered removal, restart, and no fallback. Mocked J3 verified that removal leaves the prior ban intact and that, after simulated native unban and rejoin, new messages in neither former channel initiate a ban on the same running bot after removal or after restart. `save failures do not confirm a change, disclose error details, or block a retry` verified the private failure reply.

**Local persistence: Pass** — `restores active and removed settings independently by guild`, `rejects invalid settings without altering them and can reopen after repair`, `keeps the previous watch after a failed replacement and resumes saving after repair`, and `startup provisions the default directory and the first save persists` exercised actual temporary storage.

**Startup configuration (F3.6): Verified locally except directory permissions** — fresh processes restored watches from the default file and from the fixed filename in a custom directory containing a space. Blank, invalid, missing, and non-directory custom paths were rejected; invalid existing state was left untouched. The unreadable-directory test requires unprivileged POSIX permissions and was skipped on Windows.

**Unverified (live)** — no Discord connection was made.
