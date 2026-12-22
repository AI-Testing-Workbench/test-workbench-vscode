/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// test-workbench_change - new file

import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { lstat, mkdir, readFile, readlink, rm, symlink, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { promisify } from 'util';
import { join, resolve } from '../../../base/common/path.js';

const CLI_COMMAND = 'testagent-dsh';

/** Outcome of one first-launch PATH installation attempt. */
export type DshAgentCliInstallResult = 'installed' | 'exists' | 'unavailable' | 'failed';

/** Inputs for locating and exposing the bundled `testagent-dsh` launcher. */
export interface IDshAgentCliInstallOptions {
	readonly appRoot: string;
	readonly userDataPath: string;
	readonly platform?: NodeJS.Platform;
	readonly homeDirectory?: string;
	readonly linkDirectory?: string;
	readonly runPrivileged?: (command: string) => Promise<void>;
	readonly log?: (message: string) => void;
}

/**
 * Locate the packaged CLI launcher for the current platform.
 * @param appRoot Electron application root (`resources/app` when packaged).
 * @param platform operating-system platform.
 * @returns absolute launcher path when present, otherwise undefined.
 */
export function resolveDshAgentCliLauncher(appRoot: string, platform: NodeJS.Platform = process.platform): string | undefined {
	if (isWindowsPlatform(platform)) {
		return undefined;
	}
	const candidates = platform === 'darwin'
		? [join(appRoot, 'bin', CLI_COMMAND)]
		: [join(appRoot, 'bin', CLI_COMMAND), join(appRoot, '..', '..', 'bin', CLI_COMMAND)];
	for (const candidate of candidates) {
		if (existsSync(candidate)) {
			return resolve(candidate);
		}
	}
	return undefined;
}

function isWindowsPlatform(platform: NodeJS.Platform): boolean {
	return platform === 'win32';
}

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function linkTargetsLauncher(linkPath: string, launcher: string): Promise<boolean> {
	try {
		const stats = await lstat(linkPath);
		if (!stats.isSymbolicLink()) {
			return false;
		}
		return resolve(await readlink(linkPath)) === resolve(launcher);
	} catch {
		return false;
	}
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch {
		return false;
	}
}

/**
 * Create `/usr/local/bin/testagent-dsh` (or fall back to `~/.local/bin`) so
 * installed tscode builds expose the bundled standalone dsh CLI.
 * @param options installation paths and overrides.
 * @returns what the installer did.
 */
export async function installDshAgentCli(options: IDshAgentCliInstallOptions): Promise<DshAgentCliInstallResult> {
	const platform = options.platform ?? process.platform;
	const launcher = resolveDshAgentCliLauncher(options.appRoot, platform);
	if (!launcher) {
		return 'unavailable';
	}
	const primaryDirectory = options.linkDirectory ?? '/usr/local/bin';
	const primaryLink = join(primaryDirectory, CLI_COMMAND);
	if (await linkTargetsLauncher(primaryLink, launcher)) {
		return 'exists';
	}
	if (await pathExists(primaryLink)) {
		const stats = await lstat(primaryLink).catch(() => undefined);
		if (!stats?.isSymbolicLink()) {
			options.log?.(`${primaryLink} already exists and is not a symbolic link; leaving it unchanged`);
			return 'failed';
		}
		await rm(primaryLink, { force: true }).catch(() => undefined);
	}
	try {
		await mkdir(primaryDirectory, { recursive: true });
		await symlink(launcher, primaryLink, 'file');
		return 'installed';
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code !== 'EACCES' && code !== 'EPERM' && code !== 'EROFS') {
			options.log?.(`could not link ${primaryLink}: ${error instanceof Error ? error.message : String(error)}`);
			return 'failed';
		}
	}
	if (platform === 'darwin') {
		const marker = join(options.userDataPath, 'dsh-agent-cli-install.json');
		let attempted = false;
		try {
			attempted = JSON.parse(await readFile(marker, 'utf8')).attempted === true;
		} catch {
			// Missing or invalid marker: this is the first installation attempt.
		}
		if (!attempted) {
			const runPrivileged = options.runPrivileged ?? (async (command: string): Promise<void> => {
				await promisify(execFile)('osascript', ['-e', `do shell script "${command.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" with administrator privileges`]);
			});
			try {
				await runPrivileged(`mkdir -p ${shellQuote(primaryDirectory)} && ln -sf ${shellQuote(launcher)} ${shellQuote(primaryLink)}`);
				await writeFile(marker, JSON.stringify({ attempted: true, installed: true }) + '\n', { mode: 0o600 });
				return 'installed';
			} catch (error) {
				await mkdir(options.userDataPath, { recursive: true }).catch(() => undefined);
				await writeFile(marker, JSON.stringify({ attempted: true, installed: false }) + '\n', { mode: 0o600 }).catch(() => undefined);
				options.log?.(`administrator installation of ${primaryLink} was declined or failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	}
	const fallbackDirectory = join(options.homeDirectory ?? homedir(), '.local', 'bin');
	const fallbackLink = join(fallbackDirectory, CLI_COMMAND);
	if (await linkTargetsLauncher(fallbackLink, launcher)) {
		return 'exists';
	}
	try {
		await mkdir(fallbackDirectory, { recursive: true });
		if (await pathExists(fallbackLink)) {
			const stats = await lstat(fallbackLink);
			if (!stats.isSymbolicLink()) {
				return 'failed';
			}
			await rm(fallbackLink, { force: true });
		}
		await symlink(launcher, fallbackLink, 'file');
		options.log?.(`installed ${fallbackLink}; ensure ${fallbackDirectory} is on PATH`);
		return 'installed';
	} catch (error) {
		options.log?.(`could not link ${fallbackLink}: ${error instanceof Error ? error.message : String(error)}`);
		return 'failed';
	}
}
