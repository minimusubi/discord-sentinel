import {
	ChannelType,
	DiscordAPIError,
	Events,
	GatewayDispatchEvents,
	type MessageCreateOptions,
	MessageFlags,
	MessageFlagsBitField,
	PermissionsBitField,
	RESTJSONErrorCodes,
} from 'discord.js';
import { type TestContext, test } from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { inspect } from 'node:util';
import { join } from 'node:path';
import { openWatchStore } from '../src/watch-store.ts';
import { wireBot } from '../src/bot.ts';

const guildId = '100000000000000001';
const adminId = '100000000000000002';
const memberId = '100000000000000003';
const botId = '100000000000000004';
const shardId = 0;
const { Administrator, BanMembers, ManageMessages, SendMessages, ViewChannel } =
	PermissionsBitField.Flags;

interface BanOptions {
	deleteMessageSeconds: number;
	reason: string;
}

interface FakeGuildIdentity {
	id: string;
	shardId: number;
}

interface CommandOptions {
	isAdmin?: boolean;
	onReply?: () => Promise<void>;
	group?: string | null;
}

interface FakeReply {
	content?: string;
	ephemeral?: boolean;
	flags?: number;
}

interface RecordedMessage {
	authorId: string;
	createdAt: number;
}

interface FakeChannel {
	id: string;
	name: string;
	guild: FakeGuildIdentity;
	guildId: string;
	type: ChannelType.GuildText;
	permissionsFor(): PermissionsBitField;
	isThread(): boolean;
	send(message: MessageCreateOptions): Promise<void>;
	messages: {
		records: Map<string, RecordedMessage>;
		delete(messageId: string): Promise<void>;
		fetch(): never;
	};
}

type EventListener = (...args: unknown[]) => unknown;

function createEventClient() {
	const listeners = new Map<string, EventListener[]>();
	const client = {
		user: { id: botId },
		on(event: string, listener: EventListener) {
			listeners.set(event, [...(listeners.get(event) ?? []), listener]);
			return this;
		},
	};
	return {
		client,
		listeners,
		async deliver(event: string, ...args: unknown[]) {
			for (const listener of listeners.get(event) ?? []) {
				await listener(...args);
			}
		},
	};
}

// Stand-in for Discord's membership, ban list, audit log, and messages.
function createDiscordProvider() {
	const botMember = {
		id: botId,
		permissions: new PermissionsBitField(
			BanMembers | ManageMessages | SendMessages,
		),
	};
	const members = new Set<string>([adminId, memberId]);
	const bans = new Map<string, { user: { id: string }; reason: string }>();
	const banAttempts: {
		guildId: string;
		targetId: string;
		options: BanOptions;
	}[] = [];
	const auditLog: { actorId: string; targetId: string; reason: string }[] =
		[];
	const publicMessages: { id: string; message: MessageCreateOptions }[] = [];
	const historyFetches: string[] = [];
	const messageDeletions: { channelId: string; messageId: string }[] = [];
	const channels: FakeChannel[] = [];
	const blockedAuditChannels = new Set<string>();
	let now = 0;

	async function ban(targetId: string, options: BanOptions) {
		banAttempts.push({ guildId, targetId, options });
		if (!botMember.permissions.has(BanMembers)) {
			throw new DiscordAPIError(
				{
					message: 'Missing Permissions',
					code: RESTJSONErrorCodes.MissingPermissions,
				},
				RESTJSONErrorCodes.MissingPermissions,
				403,
				'PUT',
				'https://discord.com/api/v10',
				{ body: undefined, files: undefined },
			);
		}
		// Let the independent watched-message DELETE run before fake ban cleanup.
		await Promise.resolve();
		const cutoff = now - options.deleteMessageSeconds * 1000;
		for (const channel of channels) {
			if (channel.guildId !== guildId) continue;
			for (const [messageId, message] of channel.messages.records) {
				if (
					message.authorId === targetId
					&& message.createdAt >= cutoff
				) {
					channel.messages.records.delete(messageId);
				}
			}
		}
		bans.set(targetId, { user: { id: targetId }, reason: options.reason });
		members.delete(targetId);
		auditLog.push({ actorId: botId, targetId, reason: options.reason });
	}

	async function unban(targetId: string) {
		assert.ok(
			bans.delete(targetId),
			'Native unban requires an existing ban',
		);
	}

	const guild = {
		id: guildId,
		shardId,
		members: { me: botMember },
		bans: { create: ban, remove: unban },
		channels: {
			async fetch(targetId: string) {
				return channels.find(
					(channel) =>
						channel.guildId === guildId && channel.id === targetId,
				);
			},
		},
	};

	function createChannel(
		id: string,
		name: string,
		channelGuild: FakeGuildIdentity = guild,
	) {
		const records = new Map<string, RecordedMessage>();
		const channel: FakeChannel = {
			id,
			name,
			guild: channelGuild,
			guildId: channelGuild.id,
			type: ChannelType.GuildText,
			permissionsFor() {
				const permissions = new PermissionsBitField(
					ViewChannel | botMember.permissions.bitfield,
				);
				if (blockedAuditChannels.has(id)) {
					permissions.remove(SendMessages);
				}
				return permissions;
			},
			isThread: () => false,
			async send(message: MessageCreateOptions) {
				if (!channel.permissionsFor().has(SendMessages)) {
					throw Object.assign(new Error('Missing Permissions'), {
						code: RESTJSONErrorCodes.MissingPermissions,
						status: 403,
					});
				}
				publicMessages.push({ id, message });
			},
			messages: {
				records,
				async delete(messageId: string) {
					messageDeletions.push({ channelId: id, messageId });
					if (!botMember.permissions.has(ManageMessages)) {
						throw Object.assign(new Error('Missing Permissions'), {
							code: 50013,
						});
					}
					if (!records.delete(messageId)) {
						throw new Error(
							'The target message must exist in this channel',
						);
					}
				},
				fetch() {
					historyFetches.push(id);
					throw new Error(
						'The fake Discord provider does not serve message history',
					);
				},
			},
		};
		channels.push(channel);
		return channel;
	}

	return {
		guild,
		channelA: createChannel('100000000000000005', 'honeypot'),
		channelB: createChannel('100000000000000006', 'other'),
		channelC: createChannel('100000000000000009', 'audit'),
		otherGuildChannel: createChannel('100000000000000007', 'other-guild', {
			id: '100000000000000008',
			shardId,
		}),
		members,
		bans,
		banAttempts,
		auditLog,
		publicMessages,
		historyFetches,
		messageDeletions,
		blockedAuditChannels,
		botMember,
		advanceTime(milliseconds: number) {
			now += milliseconds;
		},
		recordPost(channel: FakeChannel, messageId: string, authorId: string) {
			channel.messages.records.set(messageId, {
				authorId,
				createdAt: now,
			});
		},
		rejoin(targetId: string) {
			assert.ok(!bans.has(targetId), 'Unban the member before rejoining');
			members.add(targetId);
		},
	};
}

function assertPrivateReply(replies: FakeReply[]) {
	assert.equal(replies.length, 1, 'Expected one linked interaction reply');
	const [reply] = replies;
	assert.ok(
		reply.ephemeral === true
			|| new MessageFlagsBitField(reply.flags).has(
				MessageFlags.Ephemeral,
			),
		'Expected the reply to be ephemeral',
	);
	assert.ok(typeof reply.content === 'string');
	return reply.content;
}

async function createJourney(context: TestContext) {
	const scratch =
		process.env.HERMES_SCRATCH_DIR
		?? join(
			process.env.HERMES_HOME ?? join(homedir(), '.hermes'),
			'cache',
			'scratch',
		);
	await mkdir(scratch, { recursive: true });
	const directory = await mkdtemp(
		join(scratch, 'discord-sentinel-journeys-'),
	);
	context.after(() => rm(directory, { recursive: true, force: true }));
	const settingsPath = join(directory, 'settings.json');
	const discord = createDiscordProvider();
	let sequence = 0;

	async function startBot() {
		const store = await openWatchStore(settingsPath);
		const events = createEventClient();
		const logs: { level: string; details: unknown[] }[] = [];
		const recordLog =
			(level: string) =>
			(...details: unknown[]) => {
				logs.push({ level, details });
			};
		const logger = {
			error: recordLog('error'),
			warn: recordLog('warn'),
			info: recordLog('info'),
			log: recordLog('log'),
		};
		wireBot(events.client as Parameters<typeof wireBot>[0], {
			store,
			logger,
		});
		await events.deliver(Events.ShardReady, shardId);

		return {
			store,
			logs,
			listeners: events.listeners,
			async command(
				subcommand: string,
				channel: FakeChannel,
				{ isAdmin = true, onReply, group = null }: CommandOptions = {},
			) {
				const replies: FakeReply[] = [];
				await events.deliver(Events.InteractionCreate, {
					commandName: 'honeypot',
					isChatInputCommand: () => true,
					inGuild: () => true,
					inCachedGuild: () => true,
					guild: discord.guild,
					guildId,
					channel,
					channelId: channel.id,
					user: { id: isAdmin ? adminId : memberId },
					memberPermissions: new PermissionsBitField(
						isAdmin ? Administrator : 0n,
					),
					options: {
						getSubcommand: () => subcommand,
						getSubcommandGroup: () => group,
					},
					async reply(reply: FakeReply) {
						replies.push(reply);
						await onReply?.();
					},
				});
				return assertPrivateReply(replies);
			},
			async post(
				channel: FakeChannel,
				content = 'Authorized test message',
				author: { id: string; username?: string; bot: boolean } = {
					id: memberId,
					username: 'riverwalk',
					bot: false,
				},
			) {
				assert.ok(
					author.id === botId || discord.members.has(author.id),
				);
				const id = String(++sequence);
				discord.recordPost(channel, id, author.id);
				const rawDelivery = events.deliver(
					Events.Raw,
					{
						t: GatewayDispatchEvents.MessageCreate,
						d: { id },
					},
					shardId,
				);
				const messageDelivery = events.deliver(Events.MessageCreate, {
					id,
					guild: channel.guild,
					guildId: channel.guildId,
					inGuild: () => true,
					channel,
					channelId: channel.id,
					author,
					webhookId: null,
					content,
				});
				await Promise.all([rawDelivery, messageDelivery]);
				return id;
			},
		};
	}

	return { discord, startBot, settingsPath };
}

type Journey = Awaited<ReturnType<typeof createJourney>>;
type JourneyBot = Awaited<ReturnType<Journey['startBot']>>;

function assertArmedReply(reply: string, channel: FakeChannel) {
	assert.match(
		reply,
		new RegExp(`<#${channel.id}>|#${channel.name}\\b`, 'i'),
	);
	assert.match(reply, /(?:post|messag).*\bban/i);
}

test('J1 — install and arm (mocked Discord)', async (context) => {
	const { discord, startBot, settingsPath } = await createJourney(context);
	const { channelA, channelB } = discord;
	const bot = await startBot();

	// J1.1: Installation leaves the watch off, and messages in both channels are safe.
	assert.equal(bot.store.get(guildId), undefined);
	await bot.post(channelA);
	await bot.post(channelB);
	assert.deepEqual(discord.banAttempts, []);

	// J1.2: The linked private confirmation names the saved channel and the consequence.
	let watchAtReply;
	const armed = await bot.command('set', channelA, {
		async onReply() {
			const persisted = await openWatchStore(settingsPath);
			watchAtReply = persisted.get(guildId);
		},
	});
	assertArmedReply(armed, channelA);
	assert.equal(watchAtReply, channelA.id);
	assert.deepEqual(discord.publicMessages, []);

	// J1.3: Repeating set is a private no-op.
	const alreadyArmed = await bot.command('set', channelA);
	assert.match(alreadyArmed, /already/i);
	assert.equal(bot.store.get(guildId), channelA.id);

	// J1.4: Both member interactions reach runtime access checks and cannot change A.
	for (const [action, channel] of [
		['set', channelB],
		['remove', channelA],
	] as const) {
		assert.match(
			await bot.command(action, channel, { isAdmin: false }),
			/admin|denied|permission/i,
		);
		assert.equal(bot.store.get(guildId), channelA.id);
	}
	assert.deepEqual(discord.publicMessages, []);
});

test('J2 — trigger and verify a ban (mocked Discord)', async (context) => {
	const { discord, startBot } = await createJourney(context);
	const { channelA, channelB, otherGuildChannel } = discord;
	const bot = await startBot();
	const olderMessageId = await bot.post(channelA);
	discord.advanceTime(2_000);
	const otherAuthorMessageId = await bot.post(channelA, 'Other author', {
		id: adminId,
		bot: false,
	});
	const otherGuildMessageId = await bot.post(otherGuildChannel);
	await bot.command('set', channelA);

	// F4.2/F4.4: The event wiring consumes new deliveries, not edits or other message events.
	assert.deepEqual(
		[...bot.listeners.keys()].filter((event) =>
			event.startsWith('message'),
		),
		[Events.MessageCreate],
	);
	assert.equal(bot.listeners.get(Events.MessageCreate)?.length, 1);

	// J2.1: An unwatched message leaves the member present with no ban attempt or record.
	const unwatchedMessageId = await bot.post(channelB);
	assert.ok(discord.members.has(memberId));
	assert.deepEqual(discord.banAttempts, []);
	assert.equal(discord.bans.size, 0);
	assert.deepEqual(discord.messageDeletions, []);
	assert.ok(channelB.messages.records.has(unwatchedMessageId));

	// J2.2: A single new message directly in the watched channel bans the correct member.
	discord.advanceTime(59_000);
	const triggeringMessageId = await bot.post(channelA);
	assert.deepEqual(discord.banAttempts, [
		{
			guildId,
			targetId: memberId,
			options: {
				deleteMessageSeconds: 60,
				reason: 'Auto ban: User posted in #honeypot',
			},
		},
	]);
	assert.ok(!discord.members.has(memberId));
	assert.deepEqual([...discord.bans.keys()], [memberId]);
	assert.equal(discord.bans.get(memberId)?.user.id, memberId);

	assert.deepEqual(discord.historyFetches, []);

	// J2.3: Assert the matching audit entry in the fake provider, not in Discord.
	assert.deepEqual(discord.auditLog, [
		{
			actorId: botId,
			targetId: memberId,
			reason: 'Auto ban: User posted in #honeypot',
		},
	]);

	// J2.4: Only the fake ban removes the recent message in the unwatched channel.
	assert.deepEqual(discord.messageDeletions, [
		{ channelId: channelA.id, messageId: triggeringMessageId },
	]);
	assert.deepEqual(
		[...channelA.messages.records.keys()],
		[olderMessageId, otherAuthorMessageId],
	);
	assert.equal(channelB.messages.records.size, 0);
	assert.deepEqual(
		[...otherGuildChannel.messages.records.keys()],
		[otherGuildMessageId],
	);

	// J2.5: A bot message is deleted without a new ban attempt.
	const botMessageId = await bot.post(channelA, 'Authorized bot message', {
		id: botId,
		bot: true,
	});
	assert.equal(discord.banAttempts.length, 1);
	assert.deepEqual(discord.messageDeletions, [
		{ channelId: channelA.id, messageId: triggeringMessageId },
		{ channelId: channelA.id, messageId: botMessageId },
	]);
	assert.deepEqual(
		[...channelA.messages.records.keys()],
		[olderMessageId, otherAuthorMessageId],
	);
});

test('J3 — move, restart, and disable (mocked Discord)', async (context) => {
	const { discord, startBot } = await createJourney(context);
	const { channelA, channelB } = discord;
	let bot = await startBot();
	await bot.command('set', channelA);
	await bot.post(channelA);
	assert.ok(discord.bans.has(memberId));

	// J3.1: Native unban and rejoin happen outside the bot before moving to B.
	await discord.guild.bans.remove(memberId);
	discord.rejoin(memberId);
	assert.ok(discord.members.has(memberId) && !discord.bans.has(memberId));
	assertArmedReply(await bot.command('set', channelB), channelB);
	bot = await startBot();
	assert.equal(bot.store.get(guildId), channelB.id);

	// J3.2: The restarted bot ignores A and bans the member for posting in B.
	const attemptsBeforeMove = discord.banAttempts.length;
	await bot.post(channelA);
	assert.ok(discord.members.has(memberId) && !discord.bans.has(memberId));
	assert.equal(discord.banAttempts.length, attemptsBeforeMove);
	await bot.post(channelB);
	assert.ok(!discord.members.has(memberId) && discord.bans.has(memberId));
	assert.equal(discord.banAttempts.length, attemptsBeforeMove + 1);

	// J3.3: Removal confirms the change without lifting the existing ban.
	assert.match(
		await bot.command('remove', channelA),
		/removed|disabled|cleared/i,
	);
	assert.equal(bot.store.get(guildId), undefined);
	assert.ok(
		discord.bans.has(memberId),
		'Removal must preserve the existing ban',
	);

	async function assertMessagesDoNotBan(
		runningBot: JourneyBot,
		stage: string,
	) {
		const attemptsBeforeMessages = discord.banAttempts.length;
		for (const channel of [channelA, channelB]) {
			const postingContext = `${stage}, posting in #${channel.name}`;
			await runningBot.post(channel);
			assert.equal(
				discord.banAttempts.length,
				attemptsBeforeMessages,
				`${postingContext}: no ban attempt`,
			);
			assert.ok(
				discord.members.has(memberId),
				`${postingContext}: member stays in the guild`,
			);
			assert.ok(
				!discord.bans.has(memberId),
				`${postingContext}: no ban record`,
			);
		}
	}

	// F3.4: Check the bot that handled removal before retrying or restarting.
	await discord.guild.bans.remove(memberId);
	discord.rejoin(memberId);
	await assertMessagesDoNotBan(bot, 'After removal, before restart');

	// J3.3: The repeat removal privately reports no active watch.
	assert.match(
		await bot.command('remove', channelA),
		/no (?:active )?(?:watch|honeypot|channel)|nothing|not (?:set|configured)/i,
	);

	// J3.4: Restart with the cleared settings and check both channels again.
	bot = await startBot();
	assert.equal(
		bot.store.get(guildId),
		undefined,
		'Watch stays cleared after restart',
	);
	await assertMessagesDoNotBan(bot, 'After restart');
});

test('J4 — handle permission loss (mocked Discord)', async (context) => {
	const { discord, startBot, settingsPath } = await createJourney(context);
	const { botMember, channelA, channelB } = discord;
	const bot = await startBot();
	await bot.command('set', channelA);
	const originalPermissions = botMember.permissions.bitfield;

	try {
		// J4.1: Losing Ban Members causes a private replacement error, leaving A saved.
		botMember.permissions.remove(BanMembers);
		assert.ok(!botMember.permissions.has(BanMembers));
		const denied = await bot.command('set', channelB);
		assert.match(
			denied,
			/ban members|ban permission|missing permissions?/i,
		);
		assert.doesNotMatch(
			denied,
			/posting.*(?:will|triggers?).*ban|successfully/i,
		);
		assert.equal(bot.store.get(guildId), channelA.id);
		const persisted = await openWatchStore(settingsPath);
		assert.equal(persisted.get(guildId), channelA.id);

		// J4.2: A denied ban leaves the recent unwatched message intact.
		const controlMessageId = await bot.post(channelB);
		const privateContent =
			'Content that must never appear in operator logs';
		const logStart = bot.logs.length;
		const messageId = await bot.post(channelA, privateContent);
		assert.deepEqual(discord.banAttempts, [
			{
				guildId,
				targetId: memberId,
				options: {
					deleteMessageSeconds: 60,
					reason: 'Auto ban: User posted in #honeypot',
				},
			},
		]);
		assert.ok(discord.members.has(memberId));
		assert.equal(discord.bans.size, 0);
		assert.deepEqual(discord.auditLog, []);
		assert.deepEqual(discord.publicMessages, []);
		assert.deepEqual(discord.messageDeletions, [
			{ channelId: channelA.id, messageId },
		]);
		assert.ok(!channelA.messages.records.has(messageId));
		assert.ok(channelB.messages.records.has(controlMessageId));
		assert.deepEqual(discord.historyFetches, []);

		const enforcementLogs = bot.logs.slice(logStart);
		const failure = enforcementLogs.find(
			({ level }) => level === 'error' || level === 'warn',
		);
		assert.ok(failure, 'Expected an operator failure log');
		assert.equal(failure.details[0], 'Honeypot ban failed');
		const failureText = inspect(failure.details, { depth: null });
		for (const id of [guildId, channelA.id, memberId]) {
			assert.ok(
				failureText.includes(id),
				`Failure log should identify ${id}`,
			);
		}
		assert.match(failureText, /fail|denied|missing permissions/i);
		const allEnforcementLogs = inspect(enforcementLogs, { depth: null });
		assert.ok(!allEnforcementLogs.includes(privateContent));
		assert.doesNotMatch(
			allEnforcementLogs,
			/successfully banned|\bban succeeded\b/i,
		);
	} finally {
		// J4.3: Restore the original fake provider permissions even on failure.
		botMember.permissions = new PermissionsBitField(originalPermissions);
		assert.equal(botMember.permissions.bitfield, originalPermissions);
	}
});

test('J5 — configure and read honeypot audit messages (mocked Discord)', async (context) => {
	const { discord, startBot } = await createJourney(context);
	const { channelA, channelB, channelC, botMember, publicMessages } = discord;
	const audit = { group: 'audit' };
	let bot = await startBot();
	await bot.command('set', channelA);
	assert.equal(
		await bot.command('set', channelB, audit),
		`Honeypot audit messages will be sent to <#${channelB.id}>.`,
	);
	assert.equal(
		await bot.command('set', channelB, audit),
		`<#${channelB.id}> is already set as the audit channel.`,
	);
	assert.equal(
		await bot.command('set', channelA, audit),
		'This channel is the honeypot. Run /honeypot audit set in a different channel.',
	);
	assert.equal(
		await bot.command('set', channelB),
		'This is the audit channel. Run /honeypot set in a different channel, or run /honeypot audit remove to use this channel.',
	);
	assert.equal(bot.store.get(guildId), channelA.id);
	assert.equal(bot.store.getAudit(guildId), channelB.id);

	await bot.command('set', channelC, audit);
	bot = await startBot();
	const watchedMessageId = await bot.post(channelA);
	assert.equal(publicMessages.length, 1);
	assert.deepEqual(publicMessages[0], {
		id: channelC.id,
		message: {
			content: `honeypot: Deleted the honeypot message. **riverwalk** (\`${memberId}\`) was banned, and their other messages from the past 60 seconds were deleted.`,
			allowedMentions: { parse: [] },
			nonce: `audit${watchedMessageId}`,
		},
	});

	await discord.guild.bans.remove(memberId);
	discord.rejoin(memberId);
	const testBot = { id: botId, username: 'test-bot', bot: true };
	botMember.permissions.remove(BanMembers);
	await bot.post(channelA);
	await bot.post(channelA, 'Authorized bot message', testBot);
	botMember.permissions.add(BanMembers);
	assert.deepEqual(
		publicMessages.slice(1).map(({ id, message }) => [id, message.content]),
		[
			[
				channelC.id,
				`honeypot: Deleted the honeypot message. **riverwalk** (\`${memberId}\`) couldn't be banned, so their other messages from the past 60 seconds weren't deleted.`,
			],
			[
				channelC.id,
				`honeypot: Deleted the honeypot message. **test-bot** (\`${botId}\`) wasn't eligible for a ban or message cleanup.`,
			],
		],
	);

	discord.blockedAuditChannels.add(channelC.id);
	const unreportedMessageId = await bot.post(
		channelA,
		'Authorized bot message',
		testBot,
	);
	assert.ok(!channelA.messages.records.has(unreportedMessageId));
	const failure = bot.logs.find(
		({ details }) => details[0] === 'Honeypot audit delivery failed',
	);
	assert.ok(failure);
	const diagnostic = failure.details[1];
	assert.ok(diagnostic && typeof diagnostic === 'object');
	assert.equal(
		'auditChannelId' in diagnostic && diagnostic.auditChannelId,
		channelC.id,
	);
	assert.equal(
		'code' in diagnostic && diagnostic.code,
		RESTJSONErrorCodes.MissingPermissions,
	);
	assert.equal(
		await bot.command('remove', channelB, audit),
		'The audit channel was removed.',
	);
	assert.equal(
		await bot.command('remove', channelB, audit),
		'There is no audit channel configured.',
	);
	discord.blockedAuditChannels.delete(channelC.id);
	const unauditedMessageId = await bot.post(
		channelA,
		'Authorized bot message',
		testBot,
	);
	assert.ok(!channelA.messages.records.has(unauditedMessageId));
	assert.equal(publicMessages.length, 3);
	assert.equal(bot.store.get(guildId), channelA.id);
});
