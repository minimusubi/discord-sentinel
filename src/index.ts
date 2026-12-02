import { Client, Events } from 'discord.js';
import { clientOptions, registerCommand, wireBot } from './bot.ts';
import { openStartupState } from './startup-state.ts';

function reportError(diagnostic: string) {
	try {
		console.error(diagnostic);
	} catch {
		// Reporting a failure must not block startup failure or shutdown.
	}
}

async function main() {
	const token = process.env.DISCORD_TOKEN?.trim();
	if (!token) {
		reportError('DISCORD_TOKEN is required.');
		process.exitCode = 1;
		return;
	}

	let store;
	try {
		store = await openStartupState(process.env.SENTINEL_DATA_DIR);
	} catch {
		reportError(
			'Could not open honeypot state. Check SENTINEL_DATA_DIR (default: data), honeypots.json, and permissions.',
		);
		process.exitCode = 1;
		return;
	}

	const client = new Client(clientOptions);
	let shutdown: Promise<void> | undefined;
	function stop() {
		shutdown ??= client.destroy().catch(() => {
			reportError('Could not shut down the Discord client cleanly.');
			process.exitCode = 1;
		});
		return shutdown;
	}

	process.on('SIGINT', stop);
	process.on('SIGTERM', stop);
	client.on(Events.Error, () => reportError('Discord client error.'));
	wireBot(client, { store });

	client.once(Events.ClientReady, async (readyClient) => {
		if (shutdown) {
			return;
		}
		try {
			await registerCommand(readyClient);
		} catch {
			if (!shutdown) {
				reportError('Could not register the global /honeypot command.');
				process.exitCode = 1;
				await stop();
			}
		}
	});

	try {
		await client.login(token);
	} catch {
		if (!shutdown) {
			reportError(
				'Could not log in to Discord. Check the token and connection.',
			);
			process.exitCode = 1;
			await stop();
		}
	}
}

try {
	await main();
} catch {
	reportError('Discord Sentinel startup failed.');
	process.exitCode = 1;
}
