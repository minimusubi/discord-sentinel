import {
	ApplicationIntegrationType,
	ChannelType,
	type ChatInputCommandInteraction,
	type Interaction,
	InteractionContextType,
	MessageFlags,
	PermissionFlagsBits,
	type PermissionsBitField,
	SlashCommandBuilder,
} from 'discord.js';
import {
	ChannelAssignmentConflictError,
	type WatchStore,
} from './watch-store.ts';
import { type Logger, logFailure } from './diagnostics.ts';

type PermissionCheck = Pick<PermissionsBitField, 'has'>;

interface CommandMember {
	permissions: PermissionCheck;
}

interface SetupChannel {
	id: string;
	type: ChannelType.GuildText;
	permissionsFor(member: CommandMember): PermissionCheck | null;
}

interface HoneypotChatInput {
	commandName: string;
	guildId: string | null;
	channel:
		| SetupChannel
		| { type: Exclude<ChannelType, ChannelType.GuildText> }
		| null;
	guild: { members: { me: CommandMember | null } } | null;
	memberPermissions: PermissionCheck | null;
	options: {
		getSubcommandGroup(required: false): string | null;
		getSubcommand(required: false): string | null;
	};
	reply(payload: {
		content: string;
		flags: MessageFlags.Ephemeral;
	}): Promise<unknown>;
}

type ChatInput = HoneypotChatInput & {
	isChatInputCommand(): boolean;
};

export type HoneypotCommandInteraction =
	ChatInput | Exclude<Interaction, ChatInputCommandInteraction>;

function isChatInput(
	interaction: HoneypotCommandInteraction,
): interaction is ChatInput {
	return interaction.isChatInputCommand();
}

interface CommandDependencies {
	store: Pick<WatchStore, 'set' | 'remove' | 'setAudit' | 'removeAudit'>;
	logger?: Logger;
}

export const honeypotCommand = new SlashCommandBuilder()
	.setName('honeypot')
	.setDescription('Configure the server honeypot.')
	.setContexts(InteractionContextType.Guild)
	.setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
	.setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
	.addSubcommand((command) =>
		command.setName('set').setDescription('Watch this text channel.'),
	)
	.addSubcommand((command) =>
		command.setName('remove').setDescription('Stop watching the honeypot.'),
	)
	.addSubcommandGroup((group) =>
		group
			.setName('audit')
			.setDescription('Configure where honeypot results are posted.')
			.addSubcommand((command) =>
				command
					.setName('set')
					.setDescription('Send audit messages to this channel.'),
			)
			.addSubcommand((command) =>
				command
					.setName('remove')
					.setDescription('Stop sending audit messages.'),
			),
	);

function getSetupChannel(
	{ channel, guild }: HoneypotChatInput,
	isAudit: boolean,
): SetupChannel | string {
	if (channel?.type !== ChannelType.GuildText) {
		const command = isAudit ? '/honeypot audit set' : '/honeypot set';
		return `Use ${command} in an ordinary server text channel.`;
	}
	const botMember = guild?.members.me;
	const channelPermissions = botMember && channel.permissionsFor(botMember);
	if (
		!botMember
		|| !channelPermissions?.has(PermissionFlagsBits.ViewChannel)
	) {
		return 'I need View Channel permission in this channel.';
	}
	if (isAudit) {
		if (!channelPermissions.has(PermissionFlagsBits.SendMessages)) {
			return 'I need Send Messages permission in this channel.';
		}
		return channel;
	}
	if (!botMember.permissions.has(PermissionFlagsBits.BanMembers)) {
		return 'I need Ban Members permission in this server.';
	}
	if (!channelPermissions.has(PermissionFlagsBits.ManageMessages)) {
		return 'I need Manage Messages permission in this channel.';
	}
	return channel;
}

export async function handleHoneypotCommand(
	interaction: HoneypotCommandInteraction,
	{ store, logger = console }: CommandDependencies,
) {
	if (
		!isChatInput(interaction)
		|| interaction.commandName !== honeypotCommand.name
	) {
		return;
	}

	const reply = (content: string) =>
		interaction.reply({ content, flags: MessageFlags.Ephemeral });
	if (!interaction.guildId) {
		return reply('This command can only be used in a server.');
	}
	if (
		!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
	) {
		return reply(
			'You need the Administrator permission to configure the honeypot.',
		);
	}
	const group = interaction.options.getSubcommandGroup(false);
	const action = interaction.options.getSubcommand(false);
	const isAudit = group === 'audit';
	if ((group && !isAudit) || (action !== 'set' && action !== 'remove')) {
		return reply(
			'Unknown honeypot action. Run /honeypot to see the available commands.',
		);
	}

	const channel =
		action === 'set' ? getSetupChannel(interaction, isAudit) : null;
	if (typeof channel === 'string') {
		return reply(channel);
	}

	const { guildId } = interaction;
	const setAssignment = isAudit ? 'setAudit' : 'set';
	const removeAssignment = isAudit ? 'removeAudit' : 'remove';
	let changed;
	try {
		changed =
			channel ?
				await store[setAssignment](guildId, channel.id)
			:	await store[removeAssignment](guildId);
	} catch (error) {
		if (error instanceof ChannelAssignmentConflictError) {
			return reply(
				isAudit ?
					'This channel is the honeypot. Run /honeypot audit set in a different channel.'
				:	'This is the audit channel. Run /honeypot set in a different channel, or run /honeypot audit remove to use this channel.',
			);
		}
		await logFailure(logger, 'Could not save honeypot settings', {
			guildId,
			action: isAudit ? `audit ${action}` : action,
		});
		return reply(
			isAudit ?
				'Could not save the audit channel setting. Try again or contact the bot operator.'
			:	'Could not save the honeypot setting. Try again or contact the bot operator.',
		);
	}

	if (isAudit) {
		if (!channel) {
			return reply(
				changed ?
					'The audit channel was removed.'
				:	'There is no audit channel configured.',
			);
		}
		const channelMention = `<#${channel.id}>`;
		return reply(
			changed ?
				`Honeypot audit messages will be sent to ${channelMention}.`
			:	`${channelMention} is already set as the audit channel.`,
		);
	}

	if (!channel) {
		return reply(
			changed ?
				'The honeypot was removed.'
			:	'There is no honeypot configured.',
		);
	}
	const channelMention = `<#${channel.id}>`;
	return reply(
		changed ?
			`${channelMention} is now the honeypot. Posting here triggers a ban.`
		:	`${channelMention} is already set as the honeypot.`,
	);
}
