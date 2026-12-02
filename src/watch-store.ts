import { dirname, join, resolve } from 'node:path';
import {
	lstat,
	mkdtemp,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { TextDecoder } from 'node:util';

export interface AuditAssignment {
	readonly channelId: string;
}

interface ChannelSettings {
	watchChannelId?: string;
	audit?: AuditAssignment;
}

type AssignmentField = keyof ChannelSettings;

interface PersistedChannelSettings {
	watchChannelId?: string;
	auditChannelId?: string;
}

function isIdentifier(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0;
}

function isSettingsObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidChannelSettings(
	settings: unknown,
): settings is PersistedChannelSettings {
	return (
		isSettingsObject(settings)
		&& settings.watchChannelId !== settings.auditChannelId
		&& Object.entries(settings).every(
			([key, value]) =>
				(key === 'watchChannelId' || key === 'auditChannelId')
				&& isIdentifier(value),
		)
	);
}

async function loadSettings(
	settingsPath: string,
): Promise<Map<string, ChannelSettings>> {
	let fileInfo;
	try {
		fileInfo = await lstat(settingsPath);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			throw error;
		}
		if (!(await stat(dirname(settingsPath))).isDirectory()) {
			throw error;
		}
		return new Map();
	}
	if (!fileInfo.isFile()) {
		throw new Error(
			`Watch settings path is not a regular file: ${settingsPath}`,
		);
	}

	const bytes = await readFile(settingsPath);
	const settings: unknown = JSON.parse(
		new TextDecoder('utf-8', { fatal: true }).decode(bytes),
	);
	if (!isSettingsObject(settings)) {
		throw new Error(
			`Invalid watch settings at ${settingsPath}: expected a guild settings object`,
		);
	}

	const settingsByGuild = new Map<string, ChannelSettings>();
	for (const [guildId, entry] of Object.entries(settings)) {
		const channels =
			isIdentifier(entry) ? { watchChannelId: entry } : entry;
		if (!isIdentifier(guildId) || !isValidChannelSettings(channels)) {
			throw new Error(
				`Invalid watch settings at ${settingsPath}: expected nonblank guild and channel IDs and distinct channel assignments`,
			);
		}
		const { watchChannelId, auditChannelId } = channels;
		settingsByGuild.set(guildId, {
			watchChannelId,
			audit:
				auditChannelId ?
					Object.freeze({ channelId: auditChannelId })
				:	undefined,
		});
	}
	return settingsByGuild;
}

function serializeSettings(settingsByGuild: Map<string, ChannelSettings>) {
	// Keep the original settings format for servers with only a honeypot.
	const entries = Array.from(
		settingsByGuild,
		([guildId, { watchChannelId, audit }]) => [
			guildId,
			audit ?
				{ watchChannelId, auditChannelId: audit.channelId }
			:	watchChannelId,
		],
	);
	return JSON.stringify(Object.fromEntries(entries));
}

export class ChannelAssignmentConflictError extends Error {}

// One store instance in one process owns each settings file.
export async function openWatchStore(filePath: string) {
	const settingsPath = resolve(filePath);
	const settingsDirectory = dirname(settingsPath);
	let settingsByGuild = await loadSettings(settingsPath);
	let queuedUpdate: Promise<boolean | void> = Promise.resolve();

	async function update(
		guildId: string,
		assignmentField: AssignmentField,
		channelId: string | undefined,
	) {
		if (!isIdentifier(guildId)) {
			throw new TypeError('Expected a nonblank guild ID');
		}

		const operation = queuedUpdate.then(async () => {
			const currentSettings = settingsByGuild.get(guildId);
			const isAudit = assignmentField === 'audit';
			const currentChannelId =
				isAudit ?
					currentSettings?.audit?.channelId
				:	currentSettings?.watchChannelId;
			if (currentChannelId === channelId) {
				return false;
			}

			// A new audit assignment has a new identity even when the channel is reused.
			const channels: ChannelSettings =
				isAudit ?
					{
						...currentSettings,
						audit:
							channelId === undefined ? undefined : (
								Object.freeze({ channelId })
							),
					}
				:	{ ...currentSettings, watchChannelId: channelId };
			if (
				channels.watchChannelId
				&& channels.watchChannelId === channels.audit?.channelId
			) {
				throw new ChannelAssignmentConflictError(
					'The honeypot and audit channel must be different.',
				);
			}

			const nextSettingsByGuild = new Map(settingsByGuild);
			if (channels.watchChannelId || channels.audit) {
				nextSettingsByGuild.set(guildId, channels);
			} else {
				nextSettingsByGuild.delete(guildId);
			}

			const temporaryDirectory = await mkdtemp(
				join(settingsDirectory, '.watch-store-'),
			);
			const temporaryPath = join(temporaryDirectory, 'settings.json');
			try {
				const json = serializeSettings(nextSettingsByGuild);
				await writeFile(temporaryPath, `${json}\n`, { flush: true });
				await rename(temporaryPath, settingsPath);
				settingsByGuild = nextSettingsByGuild;
				return true;
			} finally {
				// Cleanup must not mask a write error or turn a commit into a failure.
				await rm(temporaryDirectory, {
					recursive: true,
					force: true,
				}).catch(() => {});
			}
		});
		queuedUpdate = operation.catch(() => {});
		return operation;
	}

	async function assignChannel(
		guildId: string,
		assignmentField: AssignmentField,
		channelId: string,
	) {
		if (!isIdentifier(channelId)) {
			throw new TypeError('Expected a nonblank channel ID');
		}
		return update(guildId, assignmentField, channelId);
	}

	return {
		get: (guildId: string) => settingsByGuild.get(guildId)?.watchChannelId,
		set: (guildId: string, channelId: string) =>
			assignChannel(guildId, 'watchChannelId', channelId),
		remove: (guildId: string) =>
			update(guildId, 'watchChannelId', undefined),
		getAudit: (guildId: string) =>
			settingsByGuild.get(guildId)?.audit?.channelId,
		getAuditAssignment: (guildId: string) =>
			settingsByGuild.get(guildId)?.audit,
		setAudit: (guildId: string, channelId: string) =>
			assignChannel(guildId, 'audit', channelId),
		removeAudit: (guildId: string) => update(guildId, 'audit', undefined),
	};
}

export type WatchStore = Awaited<ReturnType<typeof openWatchStore>>;
