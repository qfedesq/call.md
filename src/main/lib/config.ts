import { app, safeStorage } from 'electron';
import path from 'path';
import fs from 'fs';
import type { AppConfig, RuntimeConfig } from '../../shared/schemas/config.schema';
import type { GoogleTokens, GoogleOAuthConfig } from '../../shared/types/calendar.types';
import { logger } from './logger';
import { updateSecureSession } from './secure-session';

const CONFIG_FILENAME = 'config.json';
const RUNTIME_FILENAME = 'runtime.json';
const AUTH_CONFIG_FILENAME = 'auth_config.json';
const GOOGLE_OAUTH_FILENAME = 'google_oauth.json';
const GOOGLE_TOKENS_FILENAME = 'google_tokens.enc';
const GOOGLE_TOKENS_FALLBACK_FILENAME = 'google_tokens.json';

export function getConfigPath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILENAME);
}

export function getRuntimeConfigPath(): string {
  // Runtime config is in the app directory (for development) or resources (for production)
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', RUNTIME_FILENAME);
  }
  return path.join(app.getAppPath(), RUNTIME_FILENAME);
}

export function getAuthConfigPath(): string {
  // Auth config is in the app directory (for auto-registration on startup)
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', AUTH_CONFIG_FILENAME);
  }
  return path.join(app.getAppPath(), AUTH_CONFIG_FILENAME);
}

export function loadAppConfig(): AppConfig {
  const configPath = getConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(data) as AppConfig & {
        accessToken?: string;
        apiKey?: string;
      };

      const { accessToken, apiKey, ...safeConfig } = parsed;

      if (accessToken || apiKey) {
        updateSecureSession({
          accessToken,
          apiKey,
        });
        fs.writeFileSync(configPath, JSON.stringify(safeConfig, null, 2));
        logger.warn({ configPath }, 'Migrated legacy secrets out of app config');
      }

      return safeConfig as AppConfig;
    }
  } catch (error) {
    logger.error({ error, configPath }, 'Failed to load app config');
  }
  return {};
}

export function saveAppConfig(config: AppConfig): void {
  const configPath = getConfigPath();
  try {
    const dir = path.dirname(configPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const { accessToken: _accessToken, apiKey: _apiKey, ...safeConfig } = (config || {}) as AppConfig & {
      accessToken?: string;
      apiKey?: string;
    };

    fs.writeFileSync(configPath, JSON.stringify(safeConfig, null, 2));
    logger.info({ configPath }, 'App config saved');
  } catch (error) {
    logger.error({ error, configPath }, 'Failed to save app config');
    throw error;
  }
}

export function loadRuntimeConfig(): RuntimeConfig {
  const configPath = getRuntimeConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf-8');
      return JSON.parse(data) as RuntimeConfig;
    }
  } catch (error) {
    logger.warn({ error, configPath }, 'Failed to load runtime config, using defaults');
  }
  return {
    apiPort: 51731,
  };
}

export function loadAuthConfig(): { apiKey: string; name: string } | null {
  const configPath = getAuthConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(data);
      if (config.apiKey && config.name) {
        return config;
      }
    }
  } catch (error) {
    logger.warn({ error, configPath }, 'Failed to load auth config');
  }
  return null;
}

export function deleteAuthConfig(): void {
  const configPath = getAuthConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      fs.unlinkSync(configPath);
      logger.info({ configPath }, 'Auth config deleted');
    }
  } catch (error) {
    logger.warn({ error, configPath }, 'Failed to delete auth config');
  }
}

export function clearAppConfig(): void {
  const configPath = getConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      fs.unlinkSync(configPath);
      logger.info({ configPath }, 'App config cleared');
    }
  } catch (error) {
    logger.error({ error, configPath }, 'Failed to clear app config');
  }
}

// ============================================================================
// Google OAuth Configuration
// ============================================================================

export function getGoogleOAuthConfigPath(): string {
  const overridePath = process.env.CALL_MD_GOOGLE_OAUTH_PATH;
  if (overridePath) {
    return overridePath;
  }

  const userOverridePath = path.join(app.getPath('userData'), GOOGLE_OAUTH_FILENAME);
  if (fs.existsSync(userOverridePath)) {
    return userOverridePath;
  }

  // Google OAuth config is bundled with the app in resources/
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', GOOGLE_OAUTH_FILENAME);
  }
  return path.join(app.getAppPath(), 'resources', GOOGLE_OAUTH_FILENAME);
}

export function loadGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const envClientId = process.env.GOOGLE_CLIENT_ID;
  const envClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (envClientId && envClientSecret) {
    return {
      clientId: envClientId,
      clientSecret: envClientSecret,
      scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
      tokenUri: 'https://oauth2.googleapis.com/token',
      authUri: 'https://accounts.google.com/o/oauth2/v2/auth',
    };
  }

  const inlineConfig = process.env.CALL_MD_GOOGLE_OAUTH_JSON;
  if (inlineConfig) {
    try {
      const parsed = JSON.parse(inlineConfig) as GoogleOAuthConfig;
      if (
        parsed.clientId &&
        parsed.clientSecret &&
        !parsed.clientId.startsWith('REPLACE_') &&
        !parsed.clientSecret.startsWith('REPLACE_')
      ) {
        return parsed;
      }
    } catch (error) {
      logger.error({ error }, 'Failed to parse inline Google OAuth config');
    }
  }

  const configPath = getGoogleOAuthConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(data) as GoogleOAuthConfig;

      if (
        parsed.clientId &&
        parsed.clientSecret &&
        !parsed.clientId.startsWith('REPLACE_') &&
        !parsed.clientSecret.startsWith('REPLACE_')
      ) {
        return parsed;
      }

      logger.warn({ configPath }, 'Google OAuth config contains placeholders; ignoring bundled secret-less config');
      return null;
    }
    logger.warn({ configPath }, 'Google OAuth config not found');
  } catch (error) {
    logger.error({ error, configPath }, 'Failed to load Google OAuth config');
  }
  return null;
}

// ============================================================================
// Google Token Storage (using safeStorage for encryption)
// ============================================================================

function getGoogleTokensPath(): string {
  return path.join(app.getPath('userData'), GOOGLE_TOKENS_FILENAME);
}

function getGoogleTokensFallbackPath(): string {
  return path.join(app.getPath('userData'), GOOGLE_TOKENS_FALLBACK_FILENAME);
}

export function saveGoogleTokens(tokens: GoogleTokens): void {
  const tokenPath = getGoogleTokensPath();
  const fallbackPath = getGoogleTokensFallbackPath();

  try {
    const json = JSON.stringify(tokens);

    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(json);
      fs.writeFileSync(tokenPath, encrypted);
      // Clean up fallback if it exists
      if (fs.existsSync(fallbackPath)) {
        fs.unlinkSync(fallbackPath);
      }
      logger.info('Google tokens saved (encrypted)');
    } else {
      // Fallback to plain JSON (Linux without keyring)
      fs.writeFileSync(fallbackPath, json, 'utf-8');
      logger.warn('Google tokens saved (unencrypted - no keyring available)');
    }
  } catch (error) {
    logger.error({ error }, 'Failed to save Google tokens');
    throw error;
  }
}

export function loadGoogleTokens(): GoogleTokens | null {
  const tokenPath = getGoogleTokensPath();
  const fallbackPath = getGoogleTokensFallbackPath();

  try {
    // Try encrypted storage first
    if (safeStorage.isEncryptionAvailable() && fs.existsSync(tokenPath)) {
      const encrypted = fs.readFileSync(tokenPath);
      const json = safeStorage.decryptString(encrypted);
      return JSON.parse(json) as GoogleTokens;
    }

    // Fallback to plain JSON
    if (fs.existsSync(fallbackPath)) {
      const json = fs.readFileSync(fallbackPath, 'utf-8');
      return JSON.parse(json) as GoogleTokens;
    }
  } catch (error) {
    logger.error({ error }, 'Failed to load Google tokens');
  }

  return null;
}

export function clearGoogleTokens(): void {
  const tokenPath = getGoogleTokensPath();
  const fallbackPath = getGoogleTokensFallbackPath();

  try {
    if (fs.existsSync(tokenPath)) {
      fs.unlinkSync(tokenPath);
    }
    if (fs.existsSync(fallbackPath)) {
      fs.unlinkSync(fallbackPath);
    }
    logger.info('Google tokens cleared');
  } catch (error) {
    logger.error({ error }, 'Failed to clear Google tokens');
  }
}

export function hasGoogleTokens(): boolean {
  const tokenPath = getGoogleTokensPath();
  const fallbackPath = getGoogleTokensFallbackPath();
  return fs.existsSync(tokenPath) || fs.existsSync(fallbackPath);
}
