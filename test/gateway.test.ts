import {
	type Channel,
	ChannelType,
	Client,
	type ClientUser,
	Events,
	GatewayDispatchEvents,
	type Message,
	MessageManager,
	MessageType,
	Status,
	type TextChannel,
} from 'discord.js';
import { type TestContext, test } from 'node:test';
import { clientOptions, wireBot } from '../src/bot.ts';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';

const authorId = '100000000000000001';

interface TestGatewayManager {
	_ws: EventEmitter | null;
	attachEvents(): void;
	triggerClientReady(): void;
}

function createGateway(context: TestContext, { auditEnabled = false } = {}) {
	const client = new Client(clientOptions);
	client.user = { id: '100000000000000002' } as ClientUser;
	const gateway = new EventEmitter();
	// Exercise the SDK's gateway and delete routing without a socket or HTTP.
	const gatewayManager = client.ws as unknown as TestGatewayManager;
	gatewayManager._ws = gateway;
	gatewayManager.attachEvents();
	const deletedRoutes: string[] = [];
	context.mock.method(client.rest, 'delete', async (route: string) => {
		deletedRoutes.push(route);
	});
	context.after(async () => {
		gatewayManager._ws = null;
		await client.destroy();
	});
	const store = new Map<string, string>();
	const attempts: { shardId: number; targetId: string }[] = [];
	const auditReports: { content: string }[] = [];
	const auditAssignment = { channelId: '100000000000000003' };
	const unexpectedStoreWrite = async (): Promise<boolean> => {
		throw new Error('Gateway tests should not write to the store.');
	};
	wireBot(client, {
		store: {
			get: (guildId: string) => store.get(guildId),
			set: unexpectedStoreWrite,
			remove: unexpectedStoreWrite,
			setAudit: unexpectedStoreWrite,
			removeAudit: unexpectedStoreWrite,
			getAuditAssignment: () =>
				auditEnabled ? auditAssignment : undefined,
		},
	});

	function createShard(shardId: number) {
		const guildId = String(100000000000000010n + BigInt(shardId));
		const channelId = String(100000000000000020n + BigInt(shardId));
		const guild = {
			id: guildId,
			shardId,
			channels: {
				async fetch(id: string) {
					assert.equal(id, auditAssignment.channelId);
					return {
						type: ChannelType.GuildText,
						async send(report: { content: string }) {
							auditReports.push(report);
						},
					};
				},
			},
			members: { resolve: () => null },
			bans: {
				async create(targetId: string) {
					attempts.push({ shardId, targetId });
				},
			},
		};
		const channel = {
			client,
			id: channelId,
			guild,
			type: ChannelType.GuildText,
			name: 'honeypot',
			isTextBased: () => true,
			isThread: () => false,
		};
		const MessageManagerConstructor = MessageManager as unknown as new (
			channel: TextChannel,
		) => MessageManager<true>;
		const testChannel = channel as unknown as TextChannel;
		Object.assign(channel, {
			messages: new MessageManagerConstructor(testChannel),
		});
		client.channels.cache.set(channelId, testChannel as Channel);
		store.set(guildId, channelId);
		const shard = Object.assign(new EventEmitter(), {
			id: shardId,
			status: Status.Ready,
			closeSequence: 1,
			sessionInfo: { sequence: 2 },
		});
		client.ws.shards.set(
			shardId,
			shard as unknown as typeof client.ws.shards extends (
				Map<number, infer Shard>
			) ?
				Shard
			:	never,
		);
		client.emit(Events.ShardReady, shardId, new Set());

		function dispatch(type: GatewayDispatchEvents, data: object) {
			gateway.emit('dispatch', { data: { t: type, d: data }, shardId });
		}

		return {
			post(
				id: string,
				author: { id: string; username: string; bot?: boolean } = {
					id: authorId,
					username: 'test-member',
				},
				nonce?: string,
			) {
				dispatch(GatewayDispatchEvents.MessageCreate, {
					id,
					guild_id: guildId,
					channel_id: channelId,
					author,
					nonce,
					type: MessageType.Default,
				});
			},
			close(code: number) {
				gateway.emit('closed', { code, shardId });
			},
			resume() {
				gateway.emit('resumed', { shardId });
				dispatch(GatewayDispatchEvents.Resumed, {});
			},
		};
	}

	return {
		client,
		gatewayManager,
		attempts,
		createShard,
		deletedRoutes,
		auditReports,
	};
}

test('drops replay before RESUMED only on the affected shard and preserves SDK deduplication', async (context) => {
	const { client, attempts, createShard, deletedRoutes } =
		createGateway(context);
	const reconnecting = createShard(0);
	const unaffected = createShard(1);
	client.ws.status = Status.Ready;

	reconnecting.close(1006);
	reconnecting.post('100000000000000030');
	assert.deepEqual(attempts, []);

	unaffected.post('100000000000000031');
	assert.deepEqual(attempts, [{ shardId: 1, targetId: authorId }]);

	reconnecting.resume();
	reconnecting.post('100000000000000032');
	reconnecting.post('100000000000000032');
	assert.deepEqual(attempts, [
		{ shardId: 1, targetId: authorId },
		{ shardId: 0, targetId: authorId },
	]);

	reconnecting.close(4004);
	reconnecting.post('100000000000000033');
	assert.equal(attempts.length, 2);
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(deletedRoutes, [
		'/channels/100000000000000021/messages/100000000000000031',
		'/channels/100000000000000020/messages/100000000000000032',
	]);
});

test('does not enforce replay queued by the SDK before overall readiness', async (context) => {
	const { client, gatewayManager, attempts, createShard, deletedRoutes } =
		createGateway(context);
	const shard = createShard(0);
	shard.close(1006);
	shard.post('100000000000000030');
	shard.resume();
	assert.deepEqual(attempts, []);

	const queuedDelivery = new Promise<Message>((resolve) => {
		client.once(Events.MessageCreate, resolve);
	});
	gatewayManager.triggerClientReady();
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal((await queuedDelivery).id, '100000000000000030');
	assert.deepEqual(attempts, []);

	shard.post('100000000000000031');
	assert.deepEqual(attempts, [{ shardId: 0, targetId: authorId }]);
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(deletedRoutes, [
		'/channels/100000000000000020/messages/100000000000000031',
	]);
});

test('deletes and audits a live bot-authored message only once when the SDK re-emits it', async (context) => {
	const { client, attempts, createShard, deletedRoutes, auditReports } =
		createGateway(context, { auditEnabled: true });
	const shard = createShard(0);
	client.ws.status = Status.Ready;
	const author = { id: client.user!.id, username: 'honeypot-bot', bot: true };
	const messageId = '100000000000000030';
	const deliveries: string[] = [];
	client.on(Events.MessageCreate, (message) => deliveries.push(message.id));
	shard.post(messageId, author);
	shard.post(messageId, author);
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(deliveries, [messageId, messageId]);
	assert.deepEqual(attempts, []);
	assert.deepEqual(deletedRoutes, [
		'/channels/100000000000000020/messages/100000000000000030',
	]);
	assert.equal(auditReports.length, 1);
	assert.match(
		auditReports[0].content,
		/Deleted the honeypot message\..*honeypot-bot/,
	);
});

test('does not process its own audit after a destination becomes watched, while other authors cannot bypass enforcement', async (context) => {
	const { client, attempts, createShard, deletedRoutes, auditReports } =
		createGateway(context, { auditEnabled: true });
	const shard = createShard(0);
	client.ws.status = Status.Ready;
	const auditNonce = 'audit100000000000000030';
	shard.post(
		'100000000000000031',
		{
			id: client.user!.id,
			username: 'honeypot-bot',
			bot: true,
		},
		auditNonce,
	);
	shard.post('100000000000000032', undefined, auditNonce);
	await new Promise((resolve) => setImmediate(resolve));

	assert.deepEqual(attempts, [{ shardId: 0, targetId: authorId }]);
	assert.deepEqual(deletedRoutes, [
		'/channels/100000000000000020/messages/100000000000000032',
	]);
	assert.equal(auditReports.length, 1);
});
