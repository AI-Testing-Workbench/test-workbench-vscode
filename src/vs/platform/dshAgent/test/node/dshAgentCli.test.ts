/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// test-workbench_change - new file

import assert from 'assert';
import { mkdir, mkdtemp, readlink, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { installDshAgentCli, resolveDshAgentCliLauncher } from '../../node/dshAgentCli.js';

suite('dsh Agent CLI launcher', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	for (const platform of ['darwin', 'linux'] as const) {
		test(`resolves the bundled launcher on ${platform}`, async () => {
			const root = await mkdtemp(join(tmpdir(), 'dsh-agent-cli-'));
			try {
				const appRoot = platform === 'darwin' ? join(root, 'app') : join(root, 'resources', 'app');
				const launcher = join(appRoot, 'bin', 'testagent-dsh');
				await mkdir(join(appRoot, 'bin'), { recursive: true });
				await writeFile(launcher, '#!/bin/sh\n');
				assert.strictEqual(resolveDshAgentCliLauncher(appRoot, platform), launcher);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		});
	}

	test('is unavailable on Windows and when the launcher is not packaged', async () => {
		const root = await mkdtemp(join(tmpdir(), 'dsh-agent-cli-missing-'));
		try {
			assert.strictEqual(resolveDshAgentCliLauncher(join(root, 'app'), 'win32'), undefined);
			assert.strictEqual(resolveDshAgentCliLauncher(join(root, 'app'), 'darwin'), undefined);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test('installs a symlink to the bundled launcher and is idempotent', async () => {
		const root = await mkdtemp(join(tmpdir(), 'dsh-agent-cli-link-'));
		try {
			const appRoot = join(root, 'app');
			const launcher = join(appRoot, 'bin', 'testagent-dsh');
			await mkdir(join(appRoot, 'bin'), { recursive: true });
			await writeFile(launcher, '#!/bin/sh\n');
			const linkDirectory = join(root, 'local-bin');
			const options = { appRoot, userDataPath: join(root, 'user-data'), platform: 'linux' as const, linkDirectory };
			assert.strictEqual(await installDshAgentCli(options), 'installed');
			assert.strictEqual(await readlink(join(linkDirectory, 'testagent-dsh')), launcher);
			assert.strictEqual(await installDshAgentCli(options), 'exists');
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test('leaves an unrelated existing file unchanged', async () => {
		const root = await mkdtemp(join(tmpdir(), 'dsh-agent-cli-existing-'));
		try {
			const appRoot = join(root, 'app');
			await mkdir(join(appRoot, 'bin'), { recursive: true });
			await writeFile(join(appRoot, 'bin', 'testagent-dsh'), '#!/bin/sh\n');
			const linkDirectory = join(root, 'local-bin');
			await mkdir(linkDirectory, { recursive: true });
			await writeFile(join(linkDirectory, 'testagent-dsh'), 'other');
			const result = await installDshAgentCli({ appRoot, userDataPath: join(root, 'user-data'), platform: 'linux', linkDirectory });
			assert.strictEqual(result, 'failed');
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
