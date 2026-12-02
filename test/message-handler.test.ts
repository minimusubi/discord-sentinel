import {
	type BanOptions,
	ChannelType,
	DiscordAPIError,
	GuildBanManager,
	type MessageCreateOptions,
	RESTJSONErrorCodes,
	type RequestData,
} from 'discord.js';
import {
	type MessageCreateEvent,
	type MessageDependencies,
	handleMessageCreate,
} from '../src/message-handler.ts';
import type { AuditAssignment } from '../src/watch-store.ts';
import type { Logger } from '../src/diagnostics.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const guildId = '100000000000000001';
const channelId = '100000000000000002';
const authorId = '100000000000000003';
const auditChannelId = '100000000000000004';
const messageId = '100000000000000007';

type TestMessage = MessageCreateEvent & {
	guild: NonNullable<MessageCreateEvent['guild']>;
	channel: Extract<
		MessageCreateEvent['channel'],
		{ type: ChannelType.GuildText }
	>;
	content?: string;
	member?: { permissions: { has(): boolean } };
};

function createFixture() {
	const bans: [authorId: string, options: BanOptions][] = [];
	const deletions: { channelId: string; messageId: string }[] = [];
	const logs: Parameters<Logger['error']>[] = [];
	const watches = new Map([[guildId, channelId]]);
	const auditChannels = new Map<string, AuditAssignment>();
	const auditLookups: string[] = [];
	const reports: MessageCreateOptions[] = [];
	const auditChannel = {
		type: ChannelType.GuildText as const,
		async send(report: MessageCreateOptions) {
			reports.push(report);
		},
	};
	const message: TestMessage = {
		id: messageId,
		guildId,
		channelId,
		guild: {
			id: guildId,
			channels: {
				async fetch(targetId) {
					auditLookups.push(targetId);
					assert.equal(targetId, auditChannelId);
					return auditChannel;
				},
			},
			bans: {
				async create(...args) {
					bans.push(args);
				},
			},
		},
		channel: {
			type: ChannelType.GuildText,
			name: 'honeypot',
			messages: {
				async delete(targetId) {
					deletions.push({ channelId, messageId: targetId });
				},
			},
		},
		author: { id: authorId, username: 'riverwalk', bot: false },
		system: false,
		webhookId: null,
	};
	const dependencies: MessageDependencies = {
		store: {
			get: (serverId) => watches.get(serverId),
			getAuditAssignment: (serverId) => auditChannels.get(serverId),
		},
		logger: {
			error(...args) {
				logs.push(args);
			},
		},
	};
	return {
		message,
		dependencies,
		watches,
		bans,
		deletions,
		logs,
		auditChannels,
		auditChannel,
		auditLookups,
		reports,
	};
}

test('immediately requests a guild ban with 60 seconds of message cleanup', async () => {
	const { message, dependencies, bans, auditLookups } = createFixture();
	const handled = handleMessageCreate(message, dependencies);
	assert.deepEqual(bans, [
		[
			authorId,
			{
				deleteMessageSeconds: 60,
				reason: 'Auto ban: User posted in #honeypot',
			},
		],
	]);
	await handled;
	assert.deepEqual(auditLookups, []);
});

test('the installed SDK sends the cleanup window on the guild and author ban route', async () => {
	const { message, dependencies, logs } = createFixture();
	const requests: { route: string; options: RequestData }[] = [];
	const sdkGuild = {
		...message.guild,
		client: {
			options: { makeCache: () => new Map() },
			users: { resolveId: (id: string) => id, cache: new Map() },
			rest: {
				async put(route: string, options: RequestData) {
					requests.push({ route, options });
				},
			},
		},
	};
	// Use the SDK's internal constructor to exercise its REST route without a live client.
	const TestGuildBanManager = GuildBanManager as unknown as new (
		guild: typeof sdkGuild,
	) => GuildBanManager;
	message.guild.bans = new TestGuildBanManager(sdkGuild);

	await handleMessageCreate(message, dependencies);
	assert.deepEqual(requests, [
		{
			route: `/guilds/${guildId}/bans/${authorId}`,
			options: {
				body: { delete_message_seconds: 60 },
				reason: 'Auto ban: User posted in #honeypot',
			},
		},
	]);
	assert.deepEqual(logs, []);
});

test('deletes exactly the new watched message while the ban is pending', async () => {
	const { message, dependencies, deletions, logs } = createFixture();
	const ban = Promise.withResolvers<void>();
	message.guild.bans.create = () => ban.promise;

	const handled = handleMessageCreate(message, dependencies);
	try {
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(deletions, [{ channelId, messageId }]);
	} finally {
		ban.resolve();
		await handled;
	}
	assert.deepEqual(deletions, [{ channelId, messageId }]);
	assert.deepEqual(logs, []);
});

const ignoredCases: Record<
	string,
	(fixture: ReturnType<typeof createFixture>) => MessageCreateEvent | void
> = {
	'unconfigured guild': ({ watches }) => {
		watches.clear();
	},
	'different channel': ({ message }) => {
		message.channelId = '100000000000000004';
	},
	'different guild': ({ message }) => {
		message.guildId = '100000000000000005';
		message.guild.id = message.guildId;
	},
	'mismatched guild object': ({ message }) => {
		message.guild.id = '100000000000000005';
	},
	'direct message': ({ message }) => ({
		...message,
		guildId: null,
		guild: null,
		channel: { ...message.channel, type: ChannelType.DM },
	}),
	'child thread': ({ message }) => {
		const thread = {
			...message.channel,
			type: ChannelType.PublicThread as const,
			parentId: channelId,
		};
		return { ...message, channel: thread };
	},
	'announcement channel': ({ message }) => ({
		...message,
		channel: { ...message.channel, type: ChannelType.GuildAnnouncement },
	}),
	'unavailable channel': ({ message }) => ({ ...message, channel: null }),
};

for (const [description, configure] of Object.entries(ignoredCases)) {
	test(`ignores a message from ${description}`, async () => {
		const fixture = createFixture();
		fixture.auditChannels.set(guildId, { channelId: auditChannelId });
		const message = configure(fixture) ?? fixture.message;
		await handleMessageCreate(message, fixture.dependencies);
		assert.deepEqual(fixture.bans, []);
		assert.deepEqual(fixture.deletions, []);
		assert.deepEqual(fixture.logs, []);
		assert.deepEqual(fixture.auditLookups, []);
	});
}

const deletionOnlyCases: Record<
	string,
	(fixture: ReturnType<typeof createFixture>) => void
> = {
	'bot author': ({ message }) => {
		assert.ok(message.author);
		message.author.bot = true;
	},
	'system author': ({ message }) => {
		assert.ok(message.author);
		message.author.system = true;
	},
	webhook: ({ message }) => {
		message.webhookId = '100000000000000006';
	},
	'system message': ({ message }) => {
		message.system = true;
	},
	'missing author': ({ message }) => {
		message.author = null;
	},
};

for (const [description, configure] of Object.entries(deletionOnlyCases)) {
	test(`deletes without banning for ${description}`, async () => {
		const fixture = createFixture();
		configure(fixture);
		await handleMessageCreate(fixture.message, fixture.dependencies);
		assert.deepEqual(fixture.bans, []);
		assert.deepEqual(fixture.deletions, [{ channelId, messageId }]);
		assert.deepEqual(fixture.logs, []);
	});
}

test('bans a staff author without reading content or attachments', async () => {
	const { message, dependencies, bans } = createFixture();
	message.member = { permissions: { has: () => true } };
	message.channel.name = 'trap-zone_2';
	const rejectFieldRead = () =>
		assert.fail('Message payload must not be read');
	for (const field of ['content', 'attachments']) {
		Object.defineProperty(message, field, { get: rejectFieldRead });
	}

	await handleMessageCreate(message, dependencies);
	assert.deepEqual(bans, [
		[
			authorId,
			{
				deleteMessageSeconds: 60,
				reason: 'Auto ban: User posted in #trap-zone_2',
			},
		],
	]);
});

test('uses the watch at each event and allows an already submitted ban to finish', async () => {
	const { message, dependencies, bans, watches } = createFixture();
	const { promise, resolve } = Promise.withResolvers<void>();
	message.guild.bans.create = (...args) => {
		bans.push(args);
		return promise;
	};
	const submitted = handleMessageCreate(message, dependencies);
	assert.equal(bans.length, 1);

	const replacementId = '100000000000000004';
	watches.set(guildId, replacementId);
	await handleMessageCreate(message, dependencies);
	message.channelId = replacementId;
	const replacement = handleMessageCreate(message, dependencies);
	assert.equal(bans.length, 2);

	watches.delete(guildId);
	await handleMessageCreate(message, dependencies);
	assert.equal(bans.length, 2);
	resolve();
	await Promise.all([submitted, replacement]);
});

for (const { description, error, synchronous, details } of [
	{
		description: 'a denied Discord ban',
		error: Object.assign(new Error('private message content'), {
			code: 50013,
			status: 403,
			rawError: { message: 'private message content' },
		}),
		details: { code: 50013, status: 403 },
	},
	{
		description: 'an unknown request failure',
		error: Object.assign(new Error('private message content'), {
			code: 'private message content',
		}),
		synchronous: true,
		details: {},
	},
]) {
	test(`logs ${description} once with only safe fields`, async () => {
		const { message, dependencies, bans, deletions, logs } =
			createFixture();
		message.content = 'private message content';
		message.guild.bans.create = (...args) => {
			bans.push(args);
			if (synchronous) {
				throw error;
			}
			return Promise.reject(error);
		};

		await handleMessageCreate(message, dependencies);
		assert.equal(bans.length, 1);
		assert.deepEqual(deletions, [{ channelId, messageId }]);
		assert.deepEqual(logs, [
			[
				'Honeypot ban failed',
				{ guildId, channelId, authorId, ...details },
			],
		]);
	});
}

for (const { description, error, diagnostics, synchronous } of [
	{
		description: 'reports a rejected deletion separately from the ban',
		error: Object.assign(new Error('private request data'), {
			code: RESTJSONErrorCodes.MissingPermissions,
			status: 403,
		}),
		diagnostics: {
			code: RESTJSONErrorCodes.MissingPermissions,
			status: 403,
		},
	},
	{
		description:
			'reports other 404s instead of assuming the message is gone',
		error: Object.assign(new Error('private request data'), {
			code: RESTJSONErrorCodes.UnknownChannel,
			status: 404,
		}),
		synchronous: true,
		diagnostics: { code: RESTJSONErrorCodes.UnknownChannel, status: 404 },
	},
	{
		description:
			'accepts Discord Unknown Message without logging a failure',
		error: new DiscordAPIError(
			{
				code: RESTJSONErrorCodes.UnknownMessage,
				message: 'Unknown Message',
			},
			RESTJSONErrorCodes.UnknownMessage,
			404,
			'DELETE',
			`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`,
			{},
		),
	},
]) {
	test(description, async () => {
		const { message, dependencies, bans, deletions, logs } =
			createFixture();
		message.channel.messages.delete = (targetId) => {
			deletions.push({ channelId, messageId: targetId });
			if (synchronous) {
				throw error;
			}
			return Promise.reject(error);
		};

		await handleMessageCreate(message, dependencies);
		assert.equal(bans.length, 1);
		assert.deepEqual(deletions, [{ channelId, messageId }]);
		if (!diagnostics) {
			assert.deepEqual(logs, []);
			return;
		}
		assert.deepEqual(logs, [
			[
				'Honeypot message deletion failed',
				{ guildId, channelId, authorId, messageId, ...diagnostics },
			],
		]);
	});
}

test('awaits asynchronous failure logging and contains logger rejection', async () => {
	const { message, dependencies } = createFixture();
	const logging = Promise.withResolvers<void>();
	const startedLogging = Promise.withResolvers<Parameters<Logger['error']>>();
	message.guild.bans.create = async () => {
		throw new Error('private request data');
	};
	dependencies.logger.error = (...args) => {
		startedLogging.resolve(args);
		return logging.promise;
	};
	let completed = false;
	const handled = handleMessageCreate(message, dependencies).then(() => {
		completed = true;
	});
	try {
		assert.deepEqual(await startedLogging.promise, [
			'Honeypot ban failed',
			{ guildId, channelId, authorId },
		]);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(completed, false);
	} finally {
		logging.reject(new Error('logger unavailable'));
		await handled;
	}
});

test('audits one status after both moderation requests finish', async () => {
	const { message, dependencies, auditChannels, reports, auditLookups } =
		createFixture();
	const ban = Promise.withResolvers<void>();
	auditChannels.set(guildId, { channelId: auditChannelId });
	message.guild.bans.create = () => ban.promise;
	for (const field of ['content', 'attachments']) {
		Object.defineProperty(message, field, {
			get: () => assert.fail('Message payload must not be read'),
		});
	}

	const handled = handleMessageCreate(message, dependencies);
	try {
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(auditLookups, []);
	} finally {
		ban.resolve();
		await handled;
	}
	assert.deepEqual(reports, [
		{
			content: `honeypot: Deleted the honeypot message. **riverwalk** (\`${authorId}\`) was banned, and their other messages from the past 60 seconds were deleted.`,
			allowedMentions: { parse: [] },
			nonce: `audit${messageId}`,
		},
	]);
});

function discordRejection(code: number, status: number, method: string) {
	return new DiscordAPIError(
		{ code, message: 'private response' },
		code,
		status,
		method,
		'https://discord.com/api/v10',
		{},
	);
}

for (const { description, configure, expected } of [
	{
		description: 'a successful ban and a rejected direct deletion',
		configure(message: TestMessage) {
			message.channel.messages.delete = async () => {
				throw discordRejection(
					RESTJSONErrorCodes.MissingPermissions,
					403,
					'DELETE',
				);
			};
		},
		expected: `honeypot: Couldn't delete the honeypot message. **riverwalk** (\`${authorId}\`) was banned, and their other messages from the past 60 seconds were deleted.`,
	},
	{
		description: 'a rejected ban and a successful direct deletion',
		configure(message: TestMessage) {
			message.guild.bans.create = async () => {
				throw discordRejection(
					RESTJSONErrorCodes.MissingPermissions,
					403,
					'PUT',
				);
			};
		},
		expected: `honeypot: Deleted the honeypot message. **riverwalk** (\`${authorId}\`) couldn't be banned, so their other messages from the past 60 seconds weren't deleted.`,
	},
	{
		description:
			'an unconfirmed ban and direct deletion after request failures',
		configure(message: TestMessage) {
			message.guild.bans.create = async () => {
				throw new Error('private network failure');
			};
			message.channel.messages.delete = async () => {
				throw discordRejection(0, 503, 'DELETE');
			};
		},
		expected: `honeypot: Couldn't confirm that the honeypot message was deleted. **riverwalk** (\`${authorId}\`) may have been banned. It's unclear whether their other messages from the past 60 seconds were deleted.`,
	},
	{
		description: 'a deletion-only system message already gone',
		configure(message: TestMessage) {
			message.author = null;
			message.system = true;
			message.channel.messages.delete = async () => {
				throw discordRejection(
					RESTJSONErrorCodes.UnknownMessage,
					404,
					'DELETE',
				);
			};
		},
		expected:
			"honeypot: The honeypot message was already gone. **unknown author** (`unknown ID`) wasn't eligible for a ban or message cleanup.",
	},
]) {
	test(`audits ${description}`, async () => {
		const { message, dependencies, auditChannels, reports } =
			createFixture();
		auditChannels.set(guildId, { channelId: auditChannelId });
		configure(message);
		await handleMessageCreate(message, dependencies);
		assert.deepEqual(
			reports.map(({ content }) => content),
			[expected],
		);
	});
}

test('escapes formatting and suppresses pings from a webhook username', async () => {
	const { message, dependencies, auditChannels, reports } = createFixture();
	auditChannels.set(guildId, { channelId: auditChannelId });
	message.webhookId = authorId;
	assert.ok(message.author);
	message.author.username = '*webhook*  @everyone';
	await handleMessageCreate(message, dependencies);
	assert.equal(reports.length, 1);
	const { content, allowedMentions } = reports[0];
	assert.ok(content);
	assert.ok(content.includes('**\\*webhook\\*  @everyone**'));
	assert.deepEqual(allowedMentions, { parse: [] });
	assert.match(content, /wasn't eligible for a ban or message cleanup\./);
});

test('records a failed audit send without changing enforcement or using a fallback', async () => {
	const {
		message,
		dependencies,
		bans,
		deletions,
		logs,
		auditChannel,
		auditChannels,
		auditLookups,
	} = createFixture();
	auditChannels.set(guildId, { channelId: auditChannelId });
	auditChannel.send = async () => {
		throw discordRejection(
			RESTJSONErrorCodes.MissingPermissions,
			403,
			'POST',
		);
	};

	await handleMessageCreate(message, dependencies);
	assert.equal(bans.length, 1);
	assert.equal(deletions.length, 1);
	assert.deepEqual(auditLookups, [auditChannelId]);
	assert.deepEqual(logs, [
		[
			'Honeypot audit delivery failed',
			{
				guildId,
				channelId,
				auditChannelId,
				authorId,
				messageId,
				code: RESTJSONErrorCodes.MissingPermissions,
				status: 403,
			},
		],
	]);
});

test('drops unfinished reports when an audit channel is removed and reassigned during lookup', async () => {
	const { message, dependencies, auditChannels, reports, auditChannel } =
		createFixture();
	const lookupStarted = Promise.withResolvers<string>();
	const lookupResult = Promise.withResolvers<typeof auditChannel>();
	auditChannels.set(guildId, { channelId: auditChannelId });
	message.guild.channels.fetch = (targetId) => {
		lookupStarted.resolve(targetId);
		return lookupResult.promise;
	};

	const handled = handleMessageCreate(message, dependencies);
	try {
		assert.equal(await lookupStarted.promise, auditChannelId);
		auditChannels.delete(guildId);
		auditChannels.set(guildId, { channelId: auditChannelId });
	} finally {
		lookupResult.resolve(auditChannel);
		await handled;
	}
	assert.deepEqual(reports, []);
});
