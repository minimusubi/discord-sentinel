import {
	ApplicationCommandOptionType,
	ApplicationIntegrationType,
	ChannelType,
	InteractionContextType,
	MessageFlags,
	PermissionFlagsBits,
	PermissionsBitField,
} from 'discord.js';
import {
	handleHoneypotCommand,
	honeypotCommand,
} from '../src/honeypot-command.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { openWatchStore } from '../src/watch-store.ts';
import test from 'node:test';
import { tmpdir } from 'node:os';

const guildId = '123456789012345678';
const channelId = '234567890123456789';
const otherChannelId = '345678901234567890';

type Reply = { content: string; flags: MessageFlags.Ephemeral };
type InteractionOptions = {
	action?: string | null;
	group?: string | null;
	chatInput?: boolean;
	commandName?: string;
	serverId?: string | null;
	administrator?: boolean;
	type?: ChannelType;
	targetId?: string;
	botCanView?: boolean;
	botCanBan?: boolean;
	botCanManageMessagesInChannel?: boolean;
	botCanSendMessagesInChannel?: boolean;
};

function createInteraction({
	action = 'set',
	group = null,
	chatInput = true,
	commandName = 'honeypot',
	serverId = guildId,
	administrator = true,
	type = ChannelType.GuildText,
	targetId = channelId,
	botCanView = true,
	botCanBan = true,
	botCanManageMessagesInChannel = true,
	botCanSendMessagesInChannel = false,
}: InteractionOptions = {}) {
	const replies: Reply[] = [];
	const botMember = {
		permissions: new PermissionsBitField(
			botCanBan ? PermissionFlagsBits.BanMembers : 0n,
		),
	};
	const interaction = {
		isChatInputCommand: () => chatInput,
		commandName,
		guildId: serverId,
		guild: serverId ? { members: { me: botMember } } : null,
		memberPermissions:
			administrator ?
				new PermissionsBitField(PermissionFlagsBits.Administrator)
			:	null,
		channelId: targetId,
		channel: {
			id: targetId,
			type,
			permissionsFor(member: { permissions: PermissionsBitField }) {
				assert.equal(member, botMember);
				return new PermissionsBitField([
					botCanView ? PermissionFlagsBits.ViewChannel : 0n,
					botCanManageMessagesInChannel ?
						PermissionFlagsBits.ManageMessages
					:	0n,
					botCanSendMessagesInChannel ?
						PermissionFlagsBits.SendMessages
					:	0n,
				]);
			},
		},
		options: {
			getSubcommandGroup: () => group,
			getSubcommand: () => action,
		},
		async reply(payload: Reply) {
			replies.push(payload);
		},
	};
	return { interaction, replies };
}

function assertPrivateReply(
	replies: Reply[],
	expectedContent: string | RegExp,
) {
	assert.equal(replies.length, 1);
	assert.equal(replies[0].flags, MessageFlags.Ephemeral);
	if (typeof expectedContent === 'string') {
		assert.equal(replies[0].content, expectedContent);
	} else {
		assert.match(replies[0].content, expectedContent);
	}
}

function rejectStoreAccess(): never {
	assert.fail('This interaction must not access the store.');
}

const untouchedStore = {
	get: rejectStoreAccess,
	set: rejectStoreAccess,
	remove: rejectStoreAccess,
	setAudit: rejectStoreAccess,
	removeAudit: rejectStoreAccess,
};

test('ignores interactions other than honeypot chat input', async () => {
	for (const options of [{ chatInput: false }, { commandName: 'other' }]) {
		const { interaction, replies } = createInteraction(options);
		await handleHoneypotCommand(interaction, { store: untouchedStore });
		assert.deepEqual(replies, []);
	}
});

test('denies both subcommands without runtime Administrator permission', async () => {
	for (const action of ['set', 'remove'] as const) {
		const { interaction, replies } = createInteraction({
			action,
			administrator: false,
		});
		await handleHoneypotCommand(interaction, { store: untouchedStore });
		assertPrivateReply(replies, /administrator/i);
	}
});

test('denies the command outside a guild', async () => {
	const { interaction, replies } = createInteraction({ serverId: null });
	await handleHoneypotCommand(interaction, { store: untouchedStore });
	assertPrivateReply(replies, /server/i);
});

test('registers argument-free watch and audit commands for guild administrators', () => {
	const command = honeypotCommand.toJSON();
	assert.equal(command.name, 'honeypot');
	assert.deepEqual(command.contexts, [InteractionContextType.Guild]);
	assert.deepEqual(command.integration_types, [
		ApplicationIntegrationType.GuildInstall,
	]);
	assert.equal(
		command.default_member_permissions,
		PermissionFlagsBits.Administrator.toString(),
	);
	assert.ok(command.options);
	assert.deepEqual(
		command.options.map(({ name, type }) => [name, type]),
		[
			['set', ApplicationCommandOptionType.Subcommand],
			['remove', ApplicationCommandOptionType.Subcommand],
			['audit', ApplicationCommandOptionType.SubcommandGroup],
		],
	);
	const [watchSet, watchRemove, auditGroup] = command.options;
	assert.equal(watchSet.type, ApplicationCommandOptionType.Subcommand);
	assert.equal(watchRemove.type, ApplicationCommandOptionType.Subcommand);
	assert.equal(auditGroup.type, ApplicationCommandOptionType.SubcommandGroup);
	assert.ok(auditGroup.options);
	assert.deepEqual(watchSet.options, []);
	assert.deepEqual(watchRemove.options, []);
	assert.deepEqual(
		auditGroup.options.map(({ name, options, type }) => [
			name,
			options,
			type,
		]),
		[
			['set', [], ApplicationCommandOptionType.Subcommand],
			['remove', [], ApplicationCommandOptionType.Subcommand],
		],
	);
});

function createStore(initialChannelId?: string) {
	const channels = new Map(
		initialChannelId ? [[guildId, initialChannelId]] : [],
	);
	const writes: string[][] = [];
	return {
		writes,
		get: (serverId: string) => channels.get(serverId),
		setAudit: rejectStoreAccess,
		removeAudit: rejectStoreAccess,
		async set(serverId: string, watchedChannelId: string) {
			if (channels.get(serverId) === watchedChannelId) {
				return false;
			}
			writes.push(['set', serverId, watchedChannelId]);
			channels.set(serverId, watchedChannelId);
			return true;
		},
		async remove(serverId: string) {
			if (!channels.delete(serverId)) {
				return false;
			}
			writes.push(['remove', serverId]);
			return true;
		},
	};
}

test('sets the invoking channel without requiring Send Messages permission', async () => {
	const store = createStore();
	const { interaction, replies } = createInteraction();
	await handleHoneypotCommand(interaction, { store });
	assert.deepEqual(store.writes, [['set', guildId, channelId]]);
	assertPrivateReply(
		replies,
		new RegExp(`<#${channelId}>.*posting.*ban`, 'i'),
	);
});

test('repeating set trusts the serialized no-op result without reading the store', async () => {
	const store = createStore(channelId);
	store.get = rejectStoreAccess;
	const { interaction, replies } = createInteraction();
	await handleHoneypotCommand(interaction, { store });
	assert.deepEqual(store.writes, []);
	assertPrivateReply(replies, /already set/i);
});

test('setting a different eligible channel replaces the active channel', async () => {
	const store = createStore(channelId);
	const { interaction, replies } = createInteraction({
		targetId: otherChannelId,
	});
	await handleHoneypotCommand(interaction, { store });
	assert.equal(store.get(guildId), otherChannelId);
	assertPrivateReply(
		replies,
		new RegExp(`<#${otherChannelId}>.*posting.*ban`, 'i'),
	);
});

test('a channel-level Manage Messages denial leaves the active watch in place', async () => {
	const store = createStore(channelId);
	const { interaction, replies } = createInteraction({
		targetId: otherChannelId,
		botCanManageMessagesInChannel: false,
	});
	assert.ok(interaction.guild);
	interaction.guild.members.me.permissions.add(
		PermissionFlagsBits.ManageMessages,
	);

	await handleHoneypotCommand(interaction, { store });

	assertPrivateReply(replies, /manage messages.*this channel/i);
	assert.deepEqual(store.writes, []);
	assert.equal(store.get(guildId), channelId);
});

test('set rejects non-GuildText, inaccessible, or unbannable channels without store access', async () => {
	for (const [options, explanation] of [
		[{ type: ChannelType.GuildAnnouncement }, /text channel/i],
		[{ type: ChannelType.PublicThread }, /text channel/i],
		[{ type: ChannelType.GuildForum }, /text channel/i],
		[{ botCanView: false }, /view/i],
		[{ botCanBan: false }, /ban members/i],
	] as const) {
		const { interaction, replies } = createInteraction(options);
		await handleHoneypotCommand(interaction, { store: untouchedStore });
		assertPrivateReply(replies, explanation);
	}
});

test('removes from any guild channel even when bot setup permissions are missing', async () => {
	const store = createStore(channelId);
	for (const expected of [/removed/i, /no.*honeypot/i]) {
		const { interaction, replies } = createInteraction({
			action: 'remove',
			type: ChannelType.PublicThread,
			botCanView: false,
			botCanBan: false,
			botCanManageMessagesInChannel: false,
		});
		await handleHoneypotCommand(interaction, { store });
		assertPrivateReply(replies, expected);
		assert.equal(store.get(guildId), undefined);
	}
	assert.deepEqual(store.writes, [['remove', guildId]]);
});

test('replies privately to unrecognized honeypot subcommands without modifying settings', async () => {
	for (const action of ['unknown', null]) {
		const { interaction, replies } = createInteraction({ action });
		await handleHoneypotCommand(interaction, { store: untouchedStore });
		assertPrivateReply(replies, /unknown|unsupported/i);
	}
});

test('audit rejects unauthorized or invalid interactions before saving', async () => {
	for (const [options, reply] of [
		[
			{ serverId: null, administrator: false },
			'This command can only be used in a server.',
		],
		[
			{ administrator: false, action: 'unknown' },
			'You need the Administrator permission to configure the honeypot.',
		],
		[
			{ administrator: false, action: 'remove' },
			'You need the Administrator permission to configure the honeypot.',
		],
		[
			{ action: 'unknown', type: ChannelType.PublicThread },
			'Unknown honeypot action. Run /honeypot to see the available commands.',
		],
		[
			{ group: 'unknown' },
			'Unknown honeypot action. Run /honeypot to see the available commands.',
		],
		[
			{ type: ChannelType.PublicThread, botCanView: false },
			'Use /honeypot audit set in an ordinary server text channel.',
		],
		[
			{ botCanView: false },
			'I need View Channel permission in this channel.',
		],
		[{}, 'I need Send Messages permission in this channel.'],
	] as const) {
		const { interaction, replies } = createInteraction({
			group: 'audit',
			...options,
		});
		await handleHoneypotCommand(interaction, { store: untouchedStore });
		assertPrivateReply(replies, reply);
	}
});

test('audit commands save, replace, and remove an assignment with the exact private replies', async (context) => {
	const directory = await mkdtemp(join(tmpdir(), 'honeypot-audit-command-'));
	context.after(() => rm(directory, { recursive: true, force: true }));
	const store = await openWatchStore(join(directory, 'honeypots.json'));
	const replacementId = '456789012345678901';
	await store.set(guildId, channelId);

	async function runAuditCommand(
		options: InteractionOptions,
		expectedReply: string,
	) {
		const { interaction, replies } = createInteraction({
			group: 'audit',
			targetId: otherChannelId,
			botCanBan: false,
			botCanManageMessagesInChannel: false,
			botCanSendMessagesInChannel: true,
			...options,
		});
		await handleHoneypotCommand(interaction, { store });
		assertPrivateReply(replies, expectedReply);
		assert.equal(store.get(guildId), channelId);
	}

	await runAuditCommand(
		{},
		`Honeypot audit messages will be sent to <#${otherChannelId}>.`,
	);
	assert.equal(store.getAudit(guildId), otherChannelId);
	await runAuditCommand(
		{},
		`<#${otherChannelId}> is already set as the audit channel.`,
	);
	await runAuditCommand(
		{ targetId: channelId, botCanSendMessagesInChannel: false },
		'I need Send Messages permission in this channel.',
	);
	await runAuditCommand(
		{ targetId: channelId },
		'This channel is the honeypot. Run /honeypot audit set in a different channel.',
	);
	assert.equal(store.getAudit(guildId), otherChannelId);

	const conflictingWatch = createInteraction({ targetId: otherChannelId });
	await handleHoneypotCommand(conflictingWatch.interaction, { store });
	assertPrivateReply(
		conflictingWatch.replies,
		'This is the audit channel. Run /honeypot set in a different channel, or run /honeypot audit remove to use this channel.',
	);
	assert.equal(store.get(guildId), channelId);

	await runAuditCommand(
		{ targetId: replacementId },
		`Honeypot audit messages will be sent to <#${replacementId}>.`,
	);
	assert.equal(store.getAudit(guildId), replacementId);

	const removal = {
		action: 'remove',
		type: ChannelType.PublicThread,
		botCanView: false,
		botCanSendMessagesInChannel: false,
	};
	await runAuditCommand(removal, 'The audit channel was removed.');
	assert.equal(store.getAudit(guildId), undefined);
	await runAuditCommand(removal, 'There is no audit channel configured.');
});

test('audit persistence failures get a private actionable reply and sanitized logs', async () => {
	for (const [action, method] of [
		['set', 'setAudit'],
		['remove', 'removeAudit'],
	]) {
		const { interaction, replies } = createInteraction({
			action,
			group: 'audit',
			botCanSendMessagesInChannel: true,
		});
		const store = {
			...untouchedStore,
			async [method]() {
				throw new Error('private storage details');
			},
		};
		const logEntries: unknown[][] = [];
		const logger = {
			error: (...args: unknown[]) => {
				logEntries.push(args);
			},
		};
		await handleHoneypotCommand(interaction, { store, logger });
		assertPrivateReply(
			replies,
			'Could not save the audit channel setting. Try again or contact the bot operator.',
		);
		assert.deepEqual(logEntries, [
			[
				'Could not save honeypot settings',
				{ guildId, action: `audit ${action}` },
			],
		]);
	}
});

test('save failures do not confirm a change, disclose error details, or block a retry', async () => {
	for (const action of ['set', 'remove'] as const) {
		const store = createStore(channelId);
		const originalSet = store.set;
		const originalRemove = store.remove;
		store[action] = async () => {
			throw new Error('private-request-content-and-credential');
		};
		const logEntries: unknown[][] = [];
		const logger = {
			error: (...args: unknown[]) => {
				logEntries.push(args);
			},
		};
		const failure = createInteraction({ action, targetId: otherChannelId });
		await handleHoneypotCommand(failure.interaction, { store, logger });
		assertPrivateReply(failure.replies, /could not save/i);
		assert.equal(store.get(guildId), channelId);
		assert.equal(logEntries.length, 1);
		assert.doesNotMatch(
			JSON.stringify([logEntries, failure.replies]),
			/private-request-content-and-credential/,
		);

		if (action === 'set') {
			store.set = originalSet;
		} else {
			store.remove = originalRemove;
		}
		const retry = createInteraction({ action, targetId: otherChannelId });
		await handleHoneypotCommand(retry.interaction, { store, logger });
		assertPrivateReply(
			retry.replies,
			action === 'set' ? /now the honeypot/ : /removed/i,
		);
	}
});

test('an overlapping set of the former channel waits for removal and then restores it', async () => {
	const store = createStore(channelId);
	const originalRemove = store.remove;
	const originalSet = store.set;
	const savingRemoval = Promise.withResolvers<void>();
	let queuedRemoval: Promise<boolean> | undefined;
	store.remove = (serverId) => {
		queuedRemoval = savingRemoval.promise.then(() =>
			originalRemove(serverId),
		);
		return queuedRemoval;
	};
	store.set = async (...args) => {
		await queuedRemoval;
		return originalSet(...args);
	};
	const remove = createInteraction({ action: 'remove' });
	const set = createInteraction();
	const removing = handleHoneypotCommand(remove.interaction, { store });
	assert.ok(queuedRemoval, 'Expected remove to reach the store');
	const setting = handleHoneypotCommand(set.interaction, { store });
	try {
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(remove.replies, []);
		assert.deepEqual(set.replies, []);
	} finally {
		savingRemoval.resolve();
		await Promise.all([removing, setting]);
	}

	assertPrivateReply(remove.replies, /removed/i);
	assertPrivateReply(set.replies, /now the honeypot/i);
	assert.deepEqual(store.writes, [
		['remove', guildId],
		['set', guildId, channelId],
	]);
	assert.equal(store.get(guildId), channelId);
});
