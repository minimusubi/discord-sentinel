import { mkdir, opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { openWatchStore } from './watch-store.ts';

export async function openStartupState(customDirectory?: string) {
	if (customDirectory !== undefined && !customDirectory.trim()) {
		throw new Error('SENTINEL_DATA_DIR must not be blank.');
	}

	const directory = customDirectory ?? 'data';
	if (customDirectory === undefined) {
		await mkdir(directory, { recursive: true });
	}

	const stateDirectory = await realpath(directory);
	// Verify the directory can be read even when the settings file is absent.
	const directoryHandle = await opendir(stateDirectory);
	await directoryHandle.close();
	return openWatchStore(join(stateDirectory, 'honeypots.json'));
}
