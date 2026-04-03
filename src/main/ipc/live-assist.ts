/**
 * Live Assist IPC Handlers
 *
 * Handles IPC communication for the live assist feature and MCP inference.
 * Forwards events from both services to the renderer.
 */

import { ipcMain, BrowserWindow } from 'electron';
import { getLiveAssistService, resetLiveAssistService } from '../services/live-assist.service';
import type { MeetingContext } from '../services/live-assist.service';
import { getMCPInferenceService, resetMCPInferenceService } from '../services/mcp-inference.service';
import { createChildLogger } from '../lib/logger';
import { updateWidgetLiveAssist } from './widget';
import type { LiveInsightsEvent } from '../../shared/types/live-assist.types';
import type { MCPDisplayResult } from '../../shared/types/mcp.types';
import { getSetting } from '../db';

const logger = createChildLogger('ipc-live-assist');

let mainWindow: BrowserWindow | null = null;

function isMCPAutoInferenceEnabled(): boolean {
  return getSetting('mcp.autoInferenceEnabled')?.value === 'true';
}

function sendToRenderer(channel: string, data: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

export function setLiveAssistWindow(window: BrowserWindow): void {
  mainWindow = window;
}

export function setupLiveAssistHandlers(): void {
  // Start live assist (MCP inference is opt-in and disabled by default)
  ipcMain.handle('live-assist:start', async (_event, context?: MeetingContext) => {
    const enableMcpInference = isMCPAutoInferenceEnabled();
    logger.info({ hasContext: !!context, enableMcpInference }, 'Starting live assist');

    // Start Live Assist service
    const liveAssistService = getLiveAssistService();
    liveAssistService.removeAllListeners('insights');
    liveAssistService.on('insights', (event: LiveInsightsEvent) => {
      logger.info({ sayCount: event.insights.say_this.length, askCount: event.insights.ask_this.length }, 'Sending insights to renderer');
      sendToRenderer('live-assist:update', event);
      // Also send to floating widget
      updateWidgetLiveAssist({
        sayThis: event.insights.say_this,
        askThis: event.insights.ask_this,
      });
    });
    liveAssistService.start(context);

    if (enableMcpInference) {
      const mcpInferenceService = getMCPInferenceService();
      mcpInferenceService.removeAllListeners('result');
      mcpInferenceService.on('result', (result: MCPDisplayResult) => {
        logger.info({ resultId: result.id }, 'Sending MCP inference result to renderer');
        sendToRenderer('mcp:result', { result });
      });
      mcpInferenceService.start();
    }

    return { success: true };
  });

  // Stop live assist (also stops MCP inference)
  ipcMain.handle('live-assist:stop', async () => {
    logger.info('Stopping live assist and MCP inference');

    const liveAssistService = getLiveAssistService();
    liveAssistService.stop();

    const mcpInferenceService = getMCPInferenceService();
    mcpInferenceService.stop();

    return { success: true };
  });

  // Add transcript (called from global recorder events)
  ipcMain.handle('live-assist:add-transcript', async (_event, text: string, source: 'mic' | 'system_audio') => {
    // Forward to both services
    const liveAssistService = getLiveAssistService();
    liveAssistService.addTranscript(text, source);

    if (isMCPAutoInferenceEnabled()) {
      const mcpInferenceService = getMCPInferenceService();
      mcpInferenceService.addTranscript(text, source);
    }

    return { success: true };
  });

  // Add visual index (called when screen analysis is received)
  ipcMain.handle('live-assist:add-visual-index', async (_event, text: string) => {
    const liveAssistService = getLiveAssistService();
    liveAssistService.addVisualIndex(text);

    return { success: true };
  });

  // Clear live assist state
  ipcMain.handle('live-assist:clear', async () => {
    const liveAssistService = getLiveAssistService();
    liveAssistService.clear();

    const mcpInferenceService = getMCPInferenceService();
    mcpInferenceService.clear();

    return { success: true };
  });
}

export function cleanupLiveAssist(): void {
  resetLiveAssistService();
  resetMCPInferenceService();
}
