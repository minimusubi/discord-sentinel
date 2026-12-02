import { type TestContext, test } from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

async function makeStartupDirectory(context: TestContext) {
	const scratch =
		process.env.TMPDIR || join(homedir(), '.hermes', 'cache', 'scratch');
	await mkdir(scratch, { recursive: true });
	const cwd = await mkdtemp(join(scratch, 'discord-sentinel-startup-'));
	context.after(() => rm(cwd, { recursive: true, force: true }));
	return cwd;
}

function runStateCheck(cwd: string, checks: string) {
	execFileSync(
		process.execPath,
		[
			'--experimental-strip-types',
			'--input-type=module',
			'--eval',
			`import assert from 'node:assert/strict';
		import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
		import { openStartupState } from ${JSON.stringify(new URL('../src/startup-state.ts', import.meta.url).href)};
		${checks}`,
		],
		{ cwd, env: {}, encoding: 'utf8', timeout: 5000 },
	);
}

test('startup provisions the default directory and the first save persists', async (context) => {
	const cwd = await makeStartupDirectory(context);
	runStateCheck(
		cwd,
		`
		const store = await openStartupState();
		assert.equal(store.get('guild'), undefined);
		assert.deepEqual(await readdir('data'), []);
		assert.equal(await store.set('guild', 'channel'), true);
		assert.deepEqual(JSON.parse(await readFile('data/honeypots.json', 'utf8')), { guild: 'channel' });
	`,
	);
	runStateCheck(
		cwd,
		`
		assert.equal((await openStartupState()).get('guild'), 'channel');
	`,
	);
});

test('startup rejects blank, invalid, missing, and non-directory custom paths', async (context) => {
	const cwd = await makeStartupDirectory(context);
	runStateCheck(
		cwd,
		`
		for (const blank of ['', '  ']) {
			await assert.rejects(openStartupState(blank), /must not be blank/);
		}
		await assert.rejects(openStartupState(String.fromCharCode(0)), { code: 'ERR_INVALID_ARG_VALUE' });
		for (const directory of ['custom', 'data']) {
			await assert.rejects(openStartupState(directory), { code: 'ENOENT' });
		}
		assert.deepEqual(await readdir('.'), []);
		await writeFile('settings.json', '{}');
		await assert.rejects(openStartupState('settings.json'));
		assert.deepEqual(await readdir('.'), ['settings.json']);
	`,
	);
});

test('startup uses the fixed filename in a custom directory across restarts', async (context) => {
	const cwd = await makeStartupDirectory(context);
	const absoluteDirectory = JSON.stringify(join(cwd, 'custom data'));
	runStateCheck(
		cwd,
		`
		await mkdir('custom data');
		const store = await openStartupState('custom data');
		assert.equal(store.get('guild'), undefined);
		assert.equal(await store.set('guild', 'channel'), true);
		assert.deepEqual(await readdir('.'), ['custom data']);
		assert.deepEqual(await readdir('custom data'), ['honeypots.json']);
		assert.deepEqual(JSON.parse(await readFile('custom data/honeypots.json', 'utf8')), { guild: 'channel' });
	`,
	);
	runStateCheck(
		cwd,
		`
		assert.equal((await openStartupState(${absoluteDirectory})).get('guild'), 'channel');
	`,
	);
});

test('startup rejects invalid existing state in the custom directory', async (context) => {
	const cwd = await makeStartupDirectory(context);
	runStateCheck(
		cwd,
		`
		await mkdir('custom');
		await writeFile('custom/honeypots.json', '!');
		await assert.rejects(openStartupState('custom'), SyntaxError);
		assert.equal(await readFile('custom/honeypots.json', 'utf8'), '!');
	`,
	);
});

test(
	'startup rejects an unreadable custom directory even without a state file',
	{ skip: !process.getuid || process.getuid() === 0 },
	async (context) => {
		const cwd = await makeStartupDirectory(context);
		runStateCheck(
			cwd,
			`
			await mkdir('custom');
			await chmod('custom', 0o100);
			try {
				await assert.rejects(openStartupState('custom'), { code: 'EACCES' });
			} finally {
				await chmod('custom', 0o700);
			}
		`,
		);
	},
);
