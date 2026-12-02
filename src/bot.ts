import {
	type Client,
	type ClientOptions,
	Events,
	GatewayDispatchEvents,
	type GatewayDispatchPayload,
	GatewayIntentBits,
	type Interaction,
	type Message,
} from 'discord.js';
import { type Logger, logFailure } from './diagnostics.ts';
import { handleHoneypotCommand, honeypotCommand } from './honeypot-command.ts';
import type { WatchStore } from './watch-store.ts';
import { handleMessageCreate } from './message-handler.ts';
import { isOwnAuditReport } from './audit-report.ts';

export const clientOptions = {
	intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
} satisfies ClientOptions;

export async function registerCommand(client: Client<true>) {
	return client.application.commands.create(honeypotCommand.toJSON());
}

export function wireBot(
	client: Client,
	{
		store,
		logger = console,
	}: {
		store: Omit<WatchStore, 'getAudit'>;
		logger?: Logger;
	},
) {
	const dependencies = { store, logger };
	const liveShards = new Set<number>();
	const markLive = (shardId: number) => liveShards.add(shardId);
	const markOffline = (shardId: number) => liveShards.delete(shardId);
	// Recoverable closes emit ShardReconnecting; replay precedes ShardResume.
	client.on(Events.ShardReady, markLive);
	client.on(Events.ShardResume, markLive);
	client.on(Events.ShardReconnecting, markOffline);
	client.on(Events.ShardDisconnect, (_event, shardId) =>
		markOffline(shardId),
	);

	let admittedMessage: { id: string; shardId: number } | undefined;
	// The SDK re-emits cached messages authored by this bot. Deduplicate those
	// deliveries without extending the lifetime of cached message objects.
	const handledMessages = new WeakSet<Message>();
	// discord.js emits Raw before the synchronous MessageCreate action. Admit
	// only same-turn deliveries, not messages queued by the SDK before ready.
	client.on(Events.Raw, (...args) => {
		// discord.js omits Raw from ClientEvents, but its gateway dispatch supplies both values.
		const [packet, shardId] = args as [GatewayDispatchPayload, number];
		if (
			packet.t !== GatewayDispatchEvents.MessageCreate
			|| !liveShards.has(shardId)
		) {
			return;
		}
		const admission = { id: packet.d.id, shardId };
		admittedMessage = admission;
		queueMicrotask(() => {
			if (admittedMessage === admission) {
				admittedMessage = undefined;
			}
		});
	});

	function containFailure<Event>(
		diagnostic: string,
		handler: (event: Event) => unknown,
	) {
		return async (event: Event) => {
			try {
				return await handler(event);
			} catch {
				await logFailure(logger, diagnostic);
			}
		};
	}

	client.on(
		Events.InteractionCreate,
		containFailure(
			'Unhandled /honeypot interaction failure.',
			(interaction: Interaction) =>
				handleHoneypotCommand(interaction, dependencies),
		),
	);
	client.on(
		Events.MessageCreate,
		containFailure(
			'Unhandled Discord message event failure.',
			(message: Message) => {
				const shardId = message.guild?.shardId;
				if (
					!admittedMessage
					|| admittedMessage.id !== message.id
					|| admittedMessage.shardId !== shardId
					|| !liveShards.has(shardId)
				) {
					return;
				}
				admittedMessage = undefined;
				if (
					handledMessages.has(message)
					|| isOwnAuditReport(message, client.user?.id)
				) {
					return;
				}
				handledMessages.add(message);
				return handleMessageCreate(message, dependencies);
			},
		),
	);
}
