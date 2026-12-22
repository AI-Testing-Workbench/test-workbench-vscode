/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// test-workbench_change - new file

import assert from 'assert';
import { mkdtemp, readFile, rm, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { createDshAgentHostEnvironment } from '../../node/dshAgentPaths.js';
import {
	applyTestAgentUserEnvironment,
	clearTestAgentUserFile,
	normalizeTestAgentUserPayload,
	readTestAgentUserFile,
	testAgentExternalUserFile,
	writeTestAgentUserFile
} from '../../node/testAgentUserFile.js';

suite('dsh Agent TestAgent user file', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const user = {
		employeeId: 'E12345',
		userName: 'Test User',
		sapId: 'SAP001',
		openId: 'OPEN001',
		originPathId: 'PATH001',
		pathName: 'Root/Team',
		token: 'secret-token'
	};

	test('resolves the shared path from XDG_DATA_HOME and the home fallback', () => {
		assert.strictEqual(testAgentExternalUserFile({ XDG_DATA_HOME: '/data' }, '/home/user'), '/data/testagent/external-user.json');
		assert.strictEqual(testAgentExternalUserFile({}, '/home/user'), '/home/user/.local/share/testagent/external-user.json');
		assert.strictEqual(testAgentExternalUserFile({ XDG_DATA_HOME: '  ' }, '/home/user'), '/home/user/.local/share/testagent/external-user.json');
	});

	test('normalizes aliases and rejects incomplete payloads', () => {
		assert.deepStrictEqual(normalizeTestAgentUserPayload(user), {
			userId: 'E12345',
			employeeId: 'E12345',
			userName: 'Test User',
			sapId: 'SAP001',
			openId: 'OPEN001',
			originPathId: 'PATH001',
			pathName: 'Root/Team',
			token: 'secret-token'
		});
		assert.strictEqual(normalizeTestAgentUserPayload({ userName: 'Test User', token: 't' }), undefined);
		assert.strictEqual(normalizeTestAgentUserPayload({ employeeId: 'E', userName: 'U', token: 't' }), undefined);
	});

	test('writes an owner-only file, reads it back, and clears it', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'dsh-agent-testagent-user-'));
		try {
			const file = join(dir, 'testagent', 'external-user.json');
			await writeTestAgentUserFile(user, file);
			if (!isWindows) {
				assert.strictEqual((await stat(file)).mode & 0o777, 0o600);
			}
			const saved = JSON.parse(await readFile(file, 'utf8')) as { userId?: string; token?: string };
			assert.strictEqual(saved.userId, 'E12345');
			assert.strictEqual(saved.token, 'secret-token');
			assert.deepStrictEqual(await readTestAgentUserFile(file), normalizeTestAgentUserPayload(user));
			await clearTestAgentUserFile(file);
			assert.strictEqual(await readTestAgentUserFile(file), undefined);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test('projects and clears TESTAGENT_USER_* environment variables', () => {
		const environment: NodeJS.ProcessEnv = { TESTAGENT_USER_ID: 'old', KEEP: '1' };
		applyTestAgentUserEnvironment(environment, normalizeTestAgentUserPayload(user));
		assert.deepStrictEqual(environment, {
			KEEP: '1',
			TESTAGENT_USER_ID: 'E12345',
			TESTAGENT_USER_NAME: 'Test User',
			TESTAGENT_SAP_ID: 'SAP001',
			TESTAGENT_OPEN_ID: 'OPEN001',
			TESTAGENT_ORIGIN_PATH_ID: 'PATH001',
			TESTAGENT_PATH_NAME: 'Root/Team',
			TESTAGENT_USER_TOKEN: 'secret-token'
		});
		applyTestAgentUserEnvironment(environment, undefined);
		assert.deepStrictEqual(environment, { KEEP: '1' });
	});

	test('injects the user environment into the spawned Host environment', () => {
		const paths = {
			runtimeRoot: '/r',
			node: isWindows ? 'C:\\node\\node.exe' : '/node/bin/node',
			dshEntry: '/r/dsh.js',
			dshCommand: undefined,
			dshHome: '/home/.testagent-dsh',
			logDirectory: '/logs',
			profile: 'web',
			webDist: undefined,
			runtimeVersion: '1'
		};
		const environment = createDshAgentHostEnvironment(
			paths,
			{ PATH: '/usr/bin', TESTAGENT_USER_ID: 'stale' },
			normalizeTestAgentUserPayload(user)
		);
		assert.strictEqual(environment.DSH_HOME, '/home/.testagent-dsh');
		assert.strictEqual(environment.TESTAGENT_USER_ID, 'E12345');
		assert.strictEqual(environment.TESTAGENT_USER_TOKEN, 'secret-token');
		const cleared = createDshAgentHostEnvironment(paths, { PATH: '/usr/bin', TESTAGENT_USER_ID: 'stale' });
		assert.strictEqual(cleared.TESTAGENT_USER_ID, undefined);
	});
});
