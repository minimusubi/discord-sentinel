# Discord Sentinel

Discord Sentinel lets server admins choose one regular text channel to use as a honeypot. When the bot is online and ready, it tries to delete each new message posted directly in that channel and ban the member who posted it, if Discord allows the ban. The bot handles deletion and banning separately, so one can succeed even if the other fails. For messages from bots, webhooks, or Discord itself, it only tries to delete the message.

The same rules apply to staff. The bot acts on new messages it sees in the watched channel without warning members first.

**When a ban succeeds, Discord also deletes that member's messages from the previous 60 seconds across the server, including in other channels.** Older messages, messages by other members, and messages in other servers stay in place. If the ban fails, the bot still tries to delete the original message in the watched channel.

## Install the Discord bot

1. Create an application with a bot in the Discord Developer Portal. Under **Server Install**, select the `bot` and `applications.commands` scopes. Leave all privileged gateway intents off, including Message Content.
2. Install the bot in your server and give it **Ban Members** at the server level. In any channel you plan to watch, check the permission overrides to make sure the bot has **View Channel** and **Manage Messages**. You can leave **Administrator** and **Read Message History** off.
3. Move the bot's highest role above the highest role of any member it should be able to ban. Discord always prevents the bot from banning the server owner.

## Install and run

Use Node.js 22.13 or a newer 22.x release, or a supported LTS release starting with Node.js 24. In the repository directory, install the dependencies and copy [`.env.example`](.env.example) to `.env`.

```sh
npm ci
cp .env.example .env
```

In PowerShell, the copy command is `Copy-Item .env.example .env`. Set `DISCORD_TOKEN` in `.env`, then run `npm start`. Node runs the TypeScript entry point directly, so there's no build step. If your shell or hosting service already sets the environment variables, you can skip the `.env` file and run `node --experimental-strip-types src/index.ts`.

- **Required** — Set `DISCORD_TOKEN` to the bot token from the Developer Portal. Keep it out of source control, shell history, screenshots, and shared logs.
- **Optional** — Set `SENTINEL_DATA_DIR` to the path of an existing, readable directory where the bot can save `honeypots.json`. Use a stable path on writable, persistent storage and run only one bot process per state file.

    To use the default, leave the variable unset. A blank value stops the bot from starting. With the default, the bot creates `data` in its working directory as needed and saves the watched and audit channels in `data/honeypots.json`. If the state file is missing, the bot starts with no channels configured. If it can't read the file or the file contains invalid state, the bot stops at startup to avoid clearing saved settings.

## Arm, disable, and unban

- **Arm the honeypot.** As a server administrator, run `/honeypot set` **in** the regular text channel you want to watch. The bot needs **View Channel** and **Manage Messages** in that channel and **Ban Members** on the server. It confirms the watched channel in a private reply that only you can see. Messages with only an attachment count. If you want members to see a warning before they post, add one to the channel yourself.
- **Move or disable it.** To switch channels, run `/honeypot set` in the new channel. To stop watching, run `/honeypot remove` in any server channel where the command is available. Any ban or deletion request the bot already sent to Discord may still go through.
- **Undo a ban.** Existing bans stay in place when you disable the honeypot. An authorized moderator has to unban the member through Discord's moderation controls before they can rejoin. To confirm a test ban from `#honeypot`, look for `Auto ban: User posted in #honeypot` in the server's audit log.

## Send audit messages to a channel

To receive a summary when the honeypot acts on a message, run `/honeypot audit set` as a server administrator in a separate regular text channel. The bot needs **View Channel** and **Send Messages** there. Each server can have one audit channel. Run the command in a new channel to move it, or run `/honeypot audit remove` to stop sending summaries.

An audit message identifies the author and reports what happened to the honeypot message, the ban, and the request to delete messages from the previous 60 seconds. Existing honeypot settings carry over when you upgrade. Audit messages start after you configure an audit channel.

## Disposable-server checklists

Run these checks only on a disposable Discord server. Set up two regular text channels, one for the honeypot and one for comparison. Allow the bot to view both and limit access to the people taking part. Have an administrator set up the honeypot and a consenting member try posting. The member should have no administrator permissions, rank below the bot, and be someone other than the server owner.

- [J1 — Install and arm](scorecards/user-journeys/J1-install-and-arm.md)
- [J2 — Trigger and verify a ban](scorecards/user-journeys/J2-trigger-and-verify-ban.md)
- [J3 — Move, restart, and disable](scorecards/user-journeys/J3-move-restart-and-disable.md)
- [J4 — Handle permission loss](scorecards/user-journeys/J4-handle-permission-loss.md)
- [J5 — Configure and read honeypot audit messages](scorecards/user-journeys/J5-configure-and-read-audit.md)

For implementation and automated checks, see [PROJECT.md](PROJECT.md).
