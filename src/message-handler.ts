import { type AuditGuild, sendAuditReport } from './audit-report.ts';
import {
	type BanOptions,
	ChannelType,
	DiscordAPIError,
	RESTJSONErrorCodes,
} from 'discord.js';
import { type Logger, logFailure, safeErrorFields } from './diagnostics.ts';
import type { WatchStore } from './watch-store.ts';

interface WatchedChannel {
	type: ChannelType.GuildText;
	name: string;
	messages: { delete(messageId: string): Promise<unknown> };
}

interface MessageGuild extends AuditGuild {
	id: string;
	bans: { create(authorId: string, options: BanOptions): Promise<unknown> };
}

interface MessageAuthor {
	id?: string;
	username?: string;
	bot: boolean;
	system?: boolean;
}

export interface MessageCreateEvent {
	id: string;
	guildId: string | null;
	guild: MessageGuild | null;
	channelId: string;
	channel:
		| WatchedChannel
		| { type: Exclude<ChannelType, ChannelType.GuildText> }
		| null;
	author: MessageAuthor | null;
	system: boolean;
	webhookId: string | null;
}

export interface MessageDependencies {
	store: Pick<WatchStore, 'get' | 'getAuditAssignment'>;
	logger: Logger;
}

interface WatchedMessage extends MessageCreateEvent {
	guildId: string;
	guild: MessageGuild;
	channel: WatchedChannel;
}

type MessageWithBannableAuthor = WatchedMessage & {
	author: MessageAuthor & { id: string };
};

function isBanEligible(
	message: WatchedMessage,
): message is MessageWithBannableAuthor {
	const { author, webhookId, system } = message;
	return (
		!!author?.id
		&& author.bot === false
		&& !author.system
		&& !webhookId
		&& !system
	);
}

function requestFailureOutcome(error: unknown) {
	// A transport or server error can occur after Discord applies the request.
	if (
		error instanceof DiscordAPIError
		&& error.status >= 400
		&& error.status < 500
		&& error.status !== 408
		&& error.status !== 429
	) {
		return 'rejected';
	}
	return 'unconfirmed';
}

async function banAuthor(
	{ guild, guildId, channel, channelId, author }: MessageWithBannableAuthor,
	logger: Logger,
) {
	const authorId = author.id;
	try {
		await guild.bans.create(authorId, {
			deleteMessageSeconds: 60,
			reason: `Auto ban: User posted in #${channel.name}`,
		});
		return 'succeeded' as const;
	} catch (error) {
		await logFailure(logger, 'Honeypot ban failed', {
			guildId,
			channelId,
			authorId,
			...safeErrorFields(error),
		});
		return requestFailureOutcome(error);
	}
}

async function deleteWatchedMessage(
	{ id: messageId, guildId, channel, channelId, author }: WatchedMessage,
	logger: Logger,
) {
	try {
		await channel.messages.delete(messageId);
		return 'deleted' as const;
	} catch (error) {
		if (
			error instanceof DiscordAPIError
			&& error.code === RESTJSONErrorCodes.UnknownMessage
		) {
			return 'gone' as const;
		}
		await logFailure(logger, 'Honeypot message deletion failed', {
			guildId,
			channelId,
			authorId: author?.id,
			messageId,
			...safeErrorFields(error),
		});
		return requestFailureOutcome(error);
	}
}

function isWatchedMessage(
	message: MessageCreateEvent,
	store: MessageDependencies['store'],
): message is WatchedMessage {
	const { id, guildId, guild, channelId, channel } = message;
	return (
		!!id
		&& !!guildId
		&& guild?.id === guildId
		&& !!channelId
		&& channel?.type === ChannelType.GuildText
		&& store.get(guildId) === channelId
	);
}

export async function handleMessageCreate(
	message: MessageCreateEvent,
	{ store, logger }: MessageDependencies,
) {
	if (!isWatchedMessage(message, store)) {
		return;
	}

	const auditAssignment = store.getAuditAssignment(message.guildId);
	const [ban, deletion] = await Promise.all([
		isBanEligible(message) ?
			banAuthor(message, logger)
		:	('skipped' as const),
		deleteWatchedMessage(message, logger),
	]);
	if (auditAssignment) {
		await sendAuditReport(
			message,
			auditAssignment,
			{ ban, deletion },
			{ store, logger },
		);
	}
}
