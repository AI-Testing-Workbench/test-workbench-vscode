/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// test-workbench_change - new file

import { chmod, mkdir, readFile, rename, rm, writeFile } from 'fs/promises';
import { randomBytes } from 'crypto';
import { homedir } from 'os';
import { dirname, join, resolve } from '../../../base/common/path.js';

/** Shared TestAgent user file fields, matching dsh-testagent-user and testagent-kilo. */
export interface TestAgentUserPayload {
	readonly userId?: string;
	readonly userName?: string;
	readonly employeeId?: string;
	readonly sapId?: string;
	readonly openId?: string;
	readonly originPathId?: string;
	readonly pathName?: string;
	readonly token?: string;
	readonly idToken?: string;
	readonly refreshToken?: string;
	readonly pathId?: string;
	readonly rtcId?: string;
	readonly enterpriseId?: string;
	readonly enterpriseName?: string;
	readonly joinedEnterpriseIds?: string;
	readonly netEnv?: string;
	readonly ystId?: string;
}

const USER_FIELDS = [
	'userId', 'userName', 'employeeId', 'sapId', 'openId', 'originPathId', 'pathName',
	'token', 'idToken', 'refreshToken', 'pathId', 'rtcId', 'enterpriseId', 'enterpriseName',
	'joinedEnterpriseIds', 'netEnv', 'ystId'
] as const;

/** Environment variables projected from the shared user record. */
const TESTAGENT_USER_ENV = {
	userId: 'TESTAGENT_USER_ID',
	userName: 'TESTAGENT_USER_NAME',
	sapId: 'TESTAGENT_SAP_ID',
	openId: 'TESTAGENT_OPEN_ID',
	originPathId: 'TESTAGENT_ORIGIN_PATH_ID',
	pathName: 'TESTAGENT_PATH_NAME',
	token: 'TESTAGENT_USER_TOKEN'
} as const;

const TESTAGENT_USER_ENV_KEYS = Object.values(TESTAGENT_USER_ENV);

/** Resolve `~/.local/share/testagent/external-user.json` (or `$XDG_DATA_HOME/testagent/external-user.json`). */
export function testAgentExternalUserFile(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
	const dataHome = env.XDG_DATA_HOME && env.XDG_DATA_HOME.trim().length > 0
		? env.XDG_DATA_HOME
		: join(home, '.local', 'share');
	return resolve(join(dataHome, 'testagent', 'external-user.json'));
}

type EditableTestAgentUserPayload = { -readonly [K in keyof TestAgentUserPayload]: TestAgentUserPayload[K] };

/** Keep known non-empty string fields and normalize the user/employee aliases. */
export function normalizeTestAgentUserPayload(raw: unknown): TestAgentUserPayload | undefined {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		return undefined;
	}
	const fields = raw as Record<string, unknown>;
	const normalized: EditableTestAgentUserPayload = {};
	for (const field of USER_FIELDS) {
		const value = fields[field];
		if (typeof value === 'string' && value.length > 0) {
			normalized[field] = value;
		}
	}
	if (normalized.userId === undefined && normalized.employeeId !== undefined) {
		normalized.userId = normalized.employeeId;
	}
	if (normalized.employeeId === undefined && normalized.userId !== undefined) {
		normalized.employeeId = normalized.userId;
	}
	if (normalized.userId === undefined || normalized.userName === undefined || normalized.token === undefined || normalized.sapId === undefined) {
		return undefined;
	}
	return normalized;
}

/** Read the shared user file; malformed or incomplete content is treated as absent. */
export async function readTestAgentUserFile(filename: string = testAgentExternalUserFile()): Promise<TestAgentUserPayload | undefined> {
	try {
		const content = await readFile(filename, 'utf8');
		return normalizeTestAgentUserPayload(JSON.parse(content) as unknown);
	} catch {
		return undefined;
	}
}

/** Atomically write the shared user file with owner-only permissions. */
export async function writeTestAgentUserFile(user: TestAgentUserPayload, filename: string = testAgentExternalUserFile()): Promise<TestAgentUserPayload> {
	const normalized = normalizeTestAgentUserPayload(user);
	if (!normalized) {
		throw new Error('TestAgent user payload is incomplete');
	}
	await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
	const temporary = `${filename}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
	try {
		await writeFile(temporary, `${JSON.stringify(normalized, undefined, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
		await rename(temporary, filename);
		await chmod(filename, 0o600).catch(() => undefined);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
	return normalized;
}

/** Remove the shared user file on explicit sign-out. */
export async function clearTestAgentUserFile(filename: string = testAgentExternalUserFile()): Promise<void> {
	await rm(filename, { force: true });
}

/** Remove inherited TESTAGENT_USER_* variables and apply the current user projection. */
export function applyTestAgentUserEnvironment(environment: NodeJS.ProcessEnv, user: TestAgentUserPayload | undefined): void {
	for (const key of TESTAGENT_USER_ENV_KEYS) {
		delete environment[key];
	}
	if (!user) {
		return;
	}
	for (const [field, key] of Object.entries(TESTAGENT_USER_ENV) as [keyof typeof TESTAGENT_USER_ENV, string][]) {
		const value = user[field];
		if (value !== undefined && value.length > 0) {
			environment[key] = value;
		}
	}
}
