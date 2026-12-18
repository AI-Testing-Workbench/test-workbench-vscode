/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// test-workbench_change - new file

import { Registry } from '../../../../platform/registry/common/platform.js';
import { IConfigurationRegistry, Extensions as ConfigurationExtensions } from '../../../../platform/configuration/common/configurationRegistry.js';
import { workbenchConfigurationNodeBase } from '../../../common/configuration.js';
import { localize } from '../../../../nls.js';
import product from '../../../../platform/product/common/product.js';
import {
	AGENT_WINDOW_REMEMBER_LAST_SETTING,
	AGENT_WINDOW_STARTUP_SETTING,
	AgentWindowMode,
	AgentWindowStartup,
	DSH_AGENT_SWITCH_TO_IDE_BEHAVIOR_SETTING,
	DSH_AGENT_WINDOW_CLOSE_BEHAVIOR_SETTING,
	DSH_AGENT_WINDOW_MODE_SETTING,
	DshAgentSwitchToIdeBehavior,
	DshAgentWindowCloseBehavior
} from '../../../../platform/dshAgent/common/dshAgent.js';

// test-workbench_change start
/**
 * Validates a theme ID for basic format correctness
 * @param themeId - The theme ID to validate
 * @returns true if the theme ID is valid, false otherwise
 */
function isValidThemeId(themeId: string | undefined): boolean {
	// Check for null/undefined/empty
	if (!themeId || themeId.length === 0) {
		return false;
	}

	// Check length limit (1-255 characters)
	if (themeId.length > 255) {
		return false;
	}

	// Check for control characters (0x00-0x1F, 0x7F)
	if (/[\x00-\x1F\x7F]/.test(themeId)) {
		return false;
	}

	return true;
}

/**
 * Registers the default theme configuration from product.json
 * This function reads the defaultColorTheme from product configuration and
 * registers it as a default configuration override in the configuration registry.
 */
function registerDefaultThemes(): void {
	try {
		const overrides: Record<string, string> = {};

		// Read default color theme from product configuration
		const defaultColorTheme = product.defaultColorTheme;
		if (isValidThemeId(defaultColorTheme)) {
			overrides['workbench.colorTheme'] = defaultColorTheme!;
			console.info(`[TSCode] Registering default color theme: ${defaultColorTheme}`);
		}

		// Read default icon theme from product configuration
		const defaultIconTheme = product.defaultIconTheme;
		if (isValidThemeId(defaultIconTheme)) {
			overrides['workbench.iconTheme'] = defaultIconTheme!;
			console.info(`[TSCode] Registering default icon theme: ${defaultIconTheme}`);
		}

		if (Object.keys(overrides).length > 0) {
			Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration)
				.registerDefaultConfigurations([{ overrides }]);
		}
	} catch (error) {
		console.error('[TSCode] Failed to register default theme configuration:', error);
	}
}
// test-workbench_change end

// Register TSCode specific configuration
Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	...workbenchConfigurationNodeBase,
	properties: {
		'tscode.useIntegratedBrowserByDefault': {
			type: 'boolean',
			default: true,
			markdownDescription: localize(
				'tscode.useIntegratedBrowserByDefault',
				'When enabled, all HTTP/HTTPS links will open in the Integrated Browser by default instead of the external browser.'
			)
		}
	}
});

// test-workbench_change start - Agent window policy settings
Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'tscodeAgentWindow',
	title: localize('tscode.agentWindow.policyTitle', "Agent Window"),
	type: 'object',
	properties: {
		[DSH_AGENT_WINDOW_MODE_SETTING]: {
			type: 'string',
			enum: [AgentWindowMode.Native, AgentWindowMode.Dsh],
			enumDescriptions: [
				localize('tscode.agentWindowMode.native', "Switch to the built-in Agents window."),
				localize('tscode.agentWindowMode.dsh', "Switch to the dsh Agent window.")
			],
			default: AgentWindowMode.Dsh,
			description: localize(
				'tscode.agentWindowMode.description',
				"Controls which Agent window the IDE's 'Open in Agents' entry switches to. 'native' opens the built-in Agents window; 'dsh' opens the dsh Agent window."
			)
		},
		[AGENT_WINDOW_STARTUP_SETTING]: {
			type: 'string',
			enum: [AgentWindowStartup.Ide, AgentWindowStartup.Native, AgentWindowStartup.Dsh],
			enumDescriptions: [
				localize('tscode.agentWindowStartup.ide', "Open the IDE window."),
				localize('tscode.agentWindowStartup.native', "Open the built-in Agents window."),
				localize('tscode.agentWindowStartup.dsh', "Open the dsh Agent window.")
			],
			default: AgentWindowStartup.Ide,
			description: localize(
				'tscode.agentWindowStartup.description',
				"Window opened when the client is launched from the desktop (double-click). Explicit files, folders, links and command-line arguments take precedence."
			)
		},
		[DSH_AGENT_SWITCH_TO_IDE_BEHAVIOR_SETTING]: {
			type: 'string',
			enum: [DshAgentSwitchToIdeBehavior.Reload, DshAgentSwitchToIdeBehavior.NewWindow],
			enumDescriptions: [
				localize('tscode.agentWindowSwitchToIdeBehavior.reload', "Reuse the existing IDE window: focus it when it already has the same working directory, otherwise reload it with the dsh working directory."),
				localize('tscode.agentWindowSwitchToIdeBehavior.newWindow', "Open a new IDE window with the dsh working directory when no existing IDE window already has that directory.")
			],
			default: DshAgentSwitchToIdeBehavior.Reload,
			description: localize(
				'tscode.agentWindowSwitchToIdeBehavior.description',
				"Controls how switching from the dsh Agent window to the IDE handles an existing IDE window with a different working directory."
			)
		},
		[AGENT_WINDOW_REMEMBER_LAST_SETTING]: {
			type: 'boolean',
			default: false,
			description: localize(
				'tscode.agentWindowRememberLast.description',
				"When enabled, the last closed window type (IDE, native Agents window or dsh Agent window) is remembered and used on the next launch instead of 'tscode.agentWindowStartup'."
			)
		},
		[DSH_AGENT_WINDOW_CLOSE_BEHAVIOR_SETTING]: {
			type: 'string',
			enum: [DshAgentWindowCloseBehavior.Destroy, DshAgentWindowCloseBehavior.Hide],
			enumDescriptions: [
				localize('tscode.agentWindowCloseBehavior.destroy', "Destroy the dsh window and stop its Host process."),
				localize('tscode.agentWindowCloseBehavior.hide', "Hide the dsh window and keep its Host process running in the background.")
			],
			default: DshAgentWindowCloseBehavior.Destroy,
			description: localize(
				'tscode.agentWindowCloseBehavior.description',
				"Controls what happens when the dsh Agent window is closed."
			)
		}
	}
});
// test-workbench_change end

// Register TSCode default configuration
Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations([{
	overrides: {
		// Setting browser button in title bar (integrated browser still works via link interception)
		'workbench.browser.showInTitleBar': true,

		// Open localhost links in integrated browser by default
		'workbench.browser.openLocalhostLinks': true,

		// Open all links in integrated browser by default
		'tscode.useIntegratedBrowserByDefault': true
	}
}]);

// test-workbench_change start
// Register default theme configuration on module load
registerDefaultThemes();
// test-workbench_change end
