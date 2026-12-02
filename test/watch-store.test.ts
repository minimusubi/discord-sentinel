import {
	ChannelAssignmentConflictError,
	openWatchStore,
} from '../src/watch-store.ts';
import { type TestContext, test } from 'node:test';
import { dirname, join } from 'node:path';
import {
	mkdir,
	mkdtemp,
	readFile,
	readdir,
	rename,
	rm,
	writeFile,
} from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';

async function temporarySettingsPath(context: TestContext) {
	const localData = process.env.LOCALAPPDATA;
	const hermesHome =
		process.env.HERMES_HOME
		?? (localData ? join(localData, 'hermes') : join(homedir(), '.hermes'));
	const scratch =
		process.env.HERMES_SCRATCH_DIR ?? join(hermesHome, 'cache', 'scratch');
	await mkdir(scratch, { recursive: true });
	const directory = await mkdtemp(join(scratch, 'discord-watch-store-'));
	context.after(() => rm(directory, { recursive: true, force: true }));
	return join(directory, 'settings.json');
}

test('sets and replaces the only watched channel for a guild', async (context) => {
	const store = await openWatchStore(await temporarySettingsPath(context));

	assert.equal(store.get('100'), undefined);
	assert.equal(await store.set('100', '101'), true);
	assert.equal(store.get('100'), '101');
	assert.equal(await store.set('100', '101'), false);
	assert.equal(await store.set('100', '102'), true);
	assert.equal(store.get('100'), '102');
});

test('restores active and removed settings independently by guild', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const store = await openWatchStore(settingsPath);
	assert.equal(await store.remove('100'), false);
	await store.set('100', '101');
	await store.set('200', '201');

	const restored = await openWatchStore(settingsPath);
	assert.equal(restored.get('100'), '101');
	assert.equal(restored.get('200'), '201');
	assert.equal(restored.get('300'), undefined);
	assert.equal(await restored.remove('100'), true);
	assert.equal(await restored.remove('100'), false);

	const reopened = execFileSync(
		process.execPath,
		[
			'--experimental-strip-types',
			'--input-type=module',
			'--eval',
			`import { openWatchStore } from ${JSON.stringify(new URL('../src/watch-store.ts', import.meta.url).href)};
			const store = await openWatchStore(process.argv[1]);
			console.log(JSON.stringify([store.get('100') ?? null, store.get('200')]));`,
			'--',
			settingsPath,
		],
		{ encoding: 'utf8' },
	);
	assert.deepEqual(JSON.parse(reopened), [null, '201']);
});

test('adds audit assignments to legacy state and restores them independently by guild', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const legacySettings = '{"100":"101","200":"201"}';
	await writeFile(settingsPath, legacySettings);
	const store = await openWatchStore(settingsPath);
	assert.equal(store.get('100'), '101');
	assert.equal(store.get('200'), '201');
	assert.equal(store.getAudit('100'), undefined);
	assert.equal(await readFile(settingsPath, 'utf8'), legacySettings);

	assert.equal(await store.setAudit('100', '102'), true);
	assert.equal(await store.setAudit('300', '301'), true);
	const restored = await openWatchStore(settingsPath);
	assert.equal(restored.get('100'), '101');
	assert.equal(restored.getAudit('100'), '102');
	assert.equal(restored.get('200'), '201');
	assert.equal(restored.getAudit('200'), undefined);
	assert.equal(restored.get('300'), undefined);
	assert.equal(restored.getAudit('300'), '301');

	assert.equal(await restored.removeAudit('100'), true);
	assert.equal(await restored.removeAudit('100'), false);
	assert.equal(await restored.set('300', '302'), true);
	assert.equal(await restored.remove('300'), true);
	const reopened = await openWatchStore(settingsPath);
	assert.equal(reopened.get('100'), '101');
	assert.equal(reopened.getAudit('100'), undefined);
	assert.equal(reopened.get('300'), undefined);
	assert.equal(reopened.getAudit('300'), '301');
});

test('audit assignment identity survives unrelated writes but changes when a channel is reassigned', async (context) => {
	const store = await openWatchStore(await temporarySettingsPath(context));
	assert.equal(store.getAuditAssignment('100'), undefined);

	await store.setAudit('100', '102');
	const firstAssignment = store.getAuditAssignment('100');
	assert.deepEqual(firstAssignment, { channelId: '102' });
	assert.ok(Object.isFrozen(firstAssignment));
	assert.equal(await store.setAudit('100', '102'), false);
	await store.set('100', '101');
	await store.setAudit('200', '201');
	assert.equal(store.getAuditAssignment('100'), firstAssignment);
	await store.removeAudit('100');
	assert.equal(store.getAuditAssignment('100'), undefined);
	await store.setAudit('100', '102');
	assert.notEqual(store.getAuditAssignment('100'), firstAssignment);
	assert.equal(store.getAudit('100'), '102');
});

test('serializes reciprocal overlap checks with the matching watch and audit writes', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const store = await openWatchStore(settingsPath);

	const watchFirst = store.set('100', '101');
	const rejectedAudit = assert.rejects(
		store.setAudit('100', '101'),
		ChannelAssignmentConflictError,
	);
	const auditFirst = store.setAudit('200', '201');
	const rejectedWatch = assert.rejects(
		store.set('200', '201'),
		ChannelAssignmentConflictError,
	);
	await Promise.all([watchFirst, rejectedAudit, auditFirst, rejectedWatch]);

	const restored = await openWatchStore(settingsPath);
	assert.equal(restored.get('100'), '101');
	assert.equal(restored.getAudit('100'), undefined);
	assert.equal(restored.get('200'), undefined);
	assert.equal(restored.getAudit('200'), '201');
});

test('rejects invalid settings without altering them and can reopen after repair', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	for (const invalid of [
		'{',
		'null',
		'[]',
		'"settings"',
		'{"100":101}',
		'{"100":""}',
		'{"":"101"}',
		'{"100":"101","200":{"channel":"201"}}',
		'{"100":{}}',
		'{"100":{"auditChannelId":""}}',
		'{"100":{"auditChannelId":"101","watchChannelId":"101"}}',
		'{"100":{"auditChannelId":"102","watchChannelId":null}}',
	]) {
		await writeFile(settingsPath, invalid);
		await assert.rejects(openWatchStore(settingsPath));
		assert.equal(await readFile(settingsPath, 'utf8'), invalid);
	}
	const invalidUtf8 = Buffer.concat([
		Buffer.from('{"100":"'),
		Buffer.from([0xff]),
		Buffer.from('"}'),
	]);
	await writeFile(settingsPath, invalidUtf8);
	await assert.rejects(openWatchStore(settingsPath));
	assert.deepEqual(await readFile(settingsPath), invalidUtf8);

	await writeFile(settingsPath, '{"100":"101"}');
	const store = await openWatchStore(settingsPath);
	assert.equal(store.get('100'), '101');
});

test('only treats a missing settings leaf as a fresh start', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const parent = dirname(settingsPath);
	await assert.rejects(readFile(settingsPath), { code: 'ENOENT' });
	assert.equal((await openWatchStore(settingsPath)).get('100'), undefined);
	await assert.rejects(readFile(settingsPath), { code: 'ENOENT' });

	await assert.rejects(
		openWatchStore(join(parent, 'missing', 'settings.json')),
	);
	await mkdir(settingsPath);
	await assert.rejects(openWatchStore(settingsPath));
	await rm(settingsPath, { recursive: true });
	await writeFile(settingsPath, '{}');
	await assert.rejects(openWatchStore(join(settingsPath, 'child.json')));
});

test('serializes competing writes and publishes only committed watches', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const store = await openWatchStore(settingsPath);
	await store.set('100', '101');

	const first = store.set('100', '102');
	const second = store.set('200', '201');
	const duplicate = store.set('100', '102');
	const removal = store.remove('100');
	const final = store.set('100', '103');
	assert.equal(store.get('100'), '101');
	assert.equal(store.get('200'), undefined);

	assert.deepEqual(
		await Promise.all([first, second, duplicate, removal, final]),
		[true, true, false, true, true],
	);
	assert.equal(store.get('100'), '103');
	assert.equal(store.get('200'), '201');
	assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), {
		100: '103',
		200: '201',
	});
});

test('keeps the previous watch after a failed replacement and resumes saving after repair', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const store = await openWatchStore(settingsPath);
	await store.set('100', '101');
	await store.setAudit('100', '102');
	const previousAudit = store.getAuditAssignment('100');
	const previous = await readFile(settingsPath, 'utf8');

	// An existing directory cannot be atomically replaced by a file.
	const backup = join(dirname(settingsPath), 'backup.json');
	await rename(settingsPath, backup);
	await mkdir(settingsPath);
	const failed = assert.rejects(store.set('100', '103'));
	const unchanged = store.set('100', '101');
	assert.equal(store.get('100'), '101');
	await failed;
	assert.equal(await unchanged, false);
	await assert.rejects(store.remove('100'));
	await assert.rejects(store.setAudit('100', '104'));
	await assert.rejects(store.removeAudit('100'));
	assert.equal(store.get('100'), '101');
	assert.equal(store.getAuditAssignment('100'), previousAudit);
	assert.equal(await readFile(backup, 'utf8'), previous);
	assert.deepEqual((await readdir(dirname(settingsPath))).sort(), [
		'backup.json',
		'settings.json',
	]);

	await rm(settingsPath, { recursive: true });
	await rename(backup, settingsPath);
	assert.equal(await store.set('100', '103'), true);
	assert.equal(await store.setAudit('100', '104'), true);
	const reopened = await openWatchStore(settingsPath);
	assert.equal(reopened.get('100'), '103');
	assert.equal(reopened.getAudit('100'), '104');
});

test('rejects invalid mutation IDs without writing invalid settings', async (context) => {
	const settingsPath = await temporarySettingsPath(context);
	const store = await openWatchStore(settingsPath);
	// @ts-expect-error Exercise runtime validation for invalid IDs.
	await assert.rejects(store.set(100, '101'), TypeError);
	await assert.rejects(store.set('100', ''), TypeError);
	// @ts-expect-error Exercise runtime validation for invalid IDs.
	await assert.rejects(store.set('100', undefined), TypeError);
	await assert.rejects(store.remove(' '), TypeError);
	// @ts-expect-error Exercise runtime validation for invalid IDs.
	await assert.rejects(store.setAudit(100, '101'), TypeError);
	await assert.rejects(store.setAudit('100', ''), TypeError);
	// @ts-expect-error Exercise runtime validation for invalid IDs.
	await assert.rejects(store.setAudit('100', undefined), TypeError);
	await assert.rejects(store.removeAudit(' '), TypeError);
	await assert.rejects(readFile(settingsPath), { code: 'ENOENT' });
});
