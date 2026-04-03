import { ipcMain, shell, Notification, BrowserWindow, app } from 'electron';
import { loadAppConfig, loadRuntimeConfig, clearAppConfig, saveAppConfig } from '../lib/config';
import { VideoDBService } from '../services/videodb.service';
import { getServerStatus } from '../server';
import { createChildLogger } from '../lib/logger';
import os from 'os';
import path from 'path';
import { clearSecureSession, loadSecureSession, updateSecureSession } from '../lib/secure-session';
import { getUserByAccessToken, updateUser } from '../db';

const logger = createChildLogger('ipc-app');

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return true;
    }

    if (!app.isPackaged && parsed.protocol === 'http:') {
      return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    }

    return false;
  } catch {
    return false;
  }
}

function isTrustedPlayerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const runtimeConfig = loadRuntimeConfig();
    const allowedHosts = new Set(['console.videodb.io', 'player.videodb.io', 'play.videodb.io']);

    if (runtimeConfig.apiUrl) {
      allowedHosts.add(new URL(runtimeConfig.apiUrl).hostname);
    }

    if (!app.isPackaged) {
      allowedHosts.add('127.0.0.1');
      allowedHosts.add('localhost');
    }

    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && !app.isPackaged)) {
      return false;
    }

    return allowedHosts.has(parsed.hostname) || parsed.hostname.endsWith('.videodb.io');
  } catch {
    return false;
  }
}

export function setupAppHandlers(): void {
  ipcMain.handle(
    'get-settings',
    async (): Promise<{
      authenticated: boolean;
      userName?: string;
      apiUrl?: string;
      apiKeyConfigured: boolean;
    }> => {
      const appConfig = loadAppConfig();
      const runtimeConfig = loadRuntimeConfig();
      const secureSession = loadSecureSession();
      const user = secureSession.accessToken
        ? getUserByAccessToken(secureSession.accessToken)
        : null;

      const userName = appConfig.userName || user?.name;
      if (userName && userName !== appConfig.userName) {
        saveUserName(userName);
      }

      return {
        authenticated: Boolean(user),
        userName,
        apiUrl: runtimeConfig.apiUrl,
        apiKeyConfigured: Boolean(secureSession.apiKey || user?.apiKey),
      };
    }
  );

  ipcMain.handle('get-server-port', async (): Promise<number> => {
    const status = getServerStatus();
    return status.port || 51731; // fallback to default
  });

  ipcMain.handle('logout', async (): Promise<void> => {
    logger.info('User logging out');
    clearAppConfig();
    clearSecureSession();
    VideoDBService.clearCache();
  });

  ipcMain.handle('open-external-link', async (_event, url: string): Promise<void> => {
    if (isSafeExternalUrl(url)) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle(
    'update-api-key',
    async (_event, apiKey: string): Promise<{ success: boolean; error?: string }> => {
      const trimmedApiKey = apiKey.trim();
      if (!trimmedApiKey) {
        return { success: false, error: 'API key is required' };
      }

      const runtimeConfig = loadRuntimeConfig();
      const secureSession = loadSecureSession();
      const user = secureSession.accessToken
        ? getUserByAccessToken(secureSession.accessToken)
        : null;

      if (!user) {
        return { success: false, error: 'You must be logged in to update the API key' };
      }

      try {
        const videodbService = new VideoDBService(trimmedApiKey, runtimeConfig.apiUrl, user.collectionId || undefined);
        const isValid = await videodbService.verifyApiKey();

        if (!isValid) {
          return { success: false, error: 'Invalid API key' };
        }

        const collectionId = await videodbService.findOrCreateCallMdCollection();

        updateUser(user.id, {
          apiKey: trimmedApiKey,
          collectionId,
        });

        updateSecureSession({
          apiKey: trimmedApiKey,
        });

        VideoDBService.clearCache();
        return { success: true };
      } catch (error) {
        logger.error({ error }, 'Failed to update API key');
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to update API key',
        };
      }
    }
  );

  ipcMain.handle('open-call-md-folder', async (_event, folderPath: string): Promise<void> => {
    // Expand ~ to home directory
    const expandedPath = folderPath.replace(/^~/, os.homedir());
    const absolutePath = path.resolve(expandedPath);

    // Security check: only allow paths under ~/.call_md
    const callMdRoot = path.join(os.homedir(), '.call_md');
    if (!absolutePath.startsWith(callMdRoot)) {
      logger.warn({ path: absolutePath }, 'Attempted to open folder outside .call_md');
      return;
    }

    try {
      await shell.openPath(absolutePath);
    } catch (error) {
      logger.error({ error, path: absolutePath }, 'Failed to open call_md folder');
    }
  });

  ipcMain.handle(
    'show-notification',
    async (_event, title: string, body: string): Promise<void> => {
      if (Notification.isSupported()) {
        const notification = new Notification({
          title,
          body,
        });
        notification.show();
      }
    }
  );

  ipcMain.handle('open-player-window', async (_event, url: string): Promise<void> => {
    if (!isTrustedPlayerUrl(url)) {
      logger.warn({ url }, 'Blocked untrusted player URL');
      return;
    }

    const initialOrigin = new URL(url).origin;
    const playerWindow = new BrowserWindow({
      width: 1024,
      height: 768,
      title: 'Call.md - Player',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        safeDialogs: true,
      },
    });

    playerWindow.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
      try {
        return new URL(nextUrl).origin === initialOrigin
          ? { action: 'allow' }
          : { action: 'deny' };
      } catch {
        return { action: 'deny' };
      }
    });

    playerWindow.webContents.on('will-navigate', (event, nextUrl) => {
      try {
        if (new URL(nextUrl).origin !== initialOrigin) {
          event.preventDefault();
        }
      } catch {
        event.preventDefault();
      }
    });

    await playerWindow.loadURL(url);
  });
}

function saveUserName(userName: string): void {
  const config = loadAppConfig();
  if (config.userName === userName) {
    return;
  }

  saveAppConfig({
    ...config,
    userName,
  });
}
