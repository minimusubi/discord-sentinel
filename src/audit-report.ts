import type { AuditAssignment, WatchStore } from './watch-store.ts';
import {
	ChannelType,
	type GuildBasedChannel,
	type Message,
	type MessageCreateOptions,
	escapeMarkdown,
} from 'discord.js';
import { type Logger, logFailure, safeErrorFields } from './diagnostics.ts';

const banAndCleanupText = {
	succeeded:
		'was banned, and their other messages from the past 60 seconds were deleted.',
	rejected:
		"couldn't be banned, so their other messages from the past 60 seconds weren't deleted.",
	skipped: "wasn't eligible for a ban or message cleanup.",
	unconfirmed:
		"may have been banned. It's unclear whether their other messages from the past 60 seconds were deleted.",
};

const deletionText = {
	deleted: 'Deleted the honeypot message.',
	gone: 'The honeypot message was already gone.',
	rejected: "Couldn't delete the honeypot message.",
	unconfirmed: "Couldn't confirm that the honeypot message was deleted.",
};

interface AuditOutcomes {
	ban: keyof typeof banAndCleanupText;
	deletion: keyof typeof deletionText;
}

export type AuditChannel =
	| {
			type: ChannelType.GuildText;
			send(report: MessageCreateOptions): Promise<unknown>;
	  }
	| { type: Exclude<GuildBasedChannel['type'], ChannelType.GuildText> };

export interface AuditGuild {
	channels: { fetch(channelId: string): Promise<AuditChannel | null> };
}

interface AuditMessage {
	id: string;
	guildId: string;
	guild: AuditGuild;
	channelId: string;
	author: { id?: string; username?: string } | null;
}

export function isOwnAuditReport(
	message: Pick<Message, 'author' | 'nonce'>,
	botId: string | undefined,
) {
	return (
		!!botId
		&& message.author?.id === botId
		&& /^audit\d+$/.test(String(message.nonce))
	);
}

export async function sendAuditReport(
	message: AuditMessage,
	auditAssignment: AuditAssignment,
	{ ban, deletion }: AuditOutcomes,
	{
		store,
		logger,
	}: {
		store: Pick<WatchStore, 'getAuditAssignment'>;
		logger: Logger;
	},
) {
	const { author, guild, guildId, channelId, id: messageId } = message;
	const { channelId: auditChannelId } = auditAssignment;
	if (store.getAuditAssignment(guildId) !== auditAssignment) {
		return;
	}

	try {
		const auditChannel = await guild.channels.fetch(auditChannelId);
		if (store.getAuditAssignment(guildId) !== auditAssignment) {
			return;
		}
		if (auditChannel?.type !== ChannelType.GuildText) {
			throw new Error('Audit channel is unavailable.');
		}

		const username = escapeMarkdown(author?.username || 'unknown author', {
			maskedLink: true,
		});
		const authorId = author?.id || 'unknown ID';
		await auditChannel.send({
			content: `honeypot: ${deletionText[deletion]} **${username}** (\`${authorId}\`) ${banAndCleanupText[ban]}`,
			allowedMentions: { parse: [] },
			// Discord echoes this on Message Create, even if the channel has since moved.
			nonce: `audit${messageId}`,
		});
	} catch (error) {
		await logFailure(logger, 'Honeypot audit delivery failed', {
			guildId,
			channelId,
			auditChannelId,
			authorId: author?.id,
			messageId,
			...safeErrorFields(error),
		});
	}
}
