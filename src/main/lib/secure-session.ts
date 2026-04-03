import crypto from 'crypto';
import { app, safeStorage } from 'electron';
import fs from 'fs';
import path from 'path';
import { decrypt, encrypt } from '../utils/encryption';
import { logger } from './logger';

const SAFE_STORAGE_PREFIX = 'safe:';
const AES_STORAGE_PREFIX = 'aes:';
const HASH_PREFIX = 'sha256:';
const SESSION_FILENAME = 'session.secure.json';

export interface SecureSession {
  accessToken?: string;
  apiKey?: string;
}

function getSessionPath(): string {
  return path.join(app.getPath('userData'), SESSION_FILENAME);
}

export function isProtectedSecret(value?: string | null): boolean {
  return Boolean(
    value && (value.startsWith(SAFE_STORAGE_PREFIX) || value.startsWith(AES_STORAGE_PREFIX))
  );
}

export function isHashedAccessToken(value?: string | null): boolean {
  return Boolean(value?.startsWith(HASH_PREFIX));
}

export function hashAccessToken(accessToken: string): string {
  return `${HASH_PREFIX}${crypto.createHash('sha256').update(accessToken).digest('hex')}`;
}

export function protectSecret(secret: string): string {
  if (isProtectedSecret(secret)) {
    return secret;
  }

  if (safeStorage.isEncryptionAvailable()) {
    return `${SAFE_STORAGE_PREFIX}${safeStorage.encryptString(secret).toString('base64')}`;
  }

  return `${AES_STORAGE_PREFIX}${encrypt(secret)}`;
}

export function revealSecret(secret: string): string {
  if (secret.startsWith(SAFE_STORAGE_PREFIX)) {
    const encoded = secret.slice(SAFE_STORAGE_PREFIX.length);
    return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
  }

  if (secret.startsWith(AES_STORAGE_PREFIX)) {
    return decrypt(secret.slice(AES_STORAGE_PREFIX.length));
  }

  return secret;
}

function sanitizeSession(session: SecureSession): SecureSession {
  const next: SecureSession = {};

  if (session.accessToken) {
    next.accessToken = session.accessToken;
  }

  if (session.apiKey) {
    next.apiKey = session.apiKey;
  }

  return next;
}

export function loadSecureSession(): SecureSession {
  const sessionPath = getSessionPath();

  try {
    if (!fs.existsSync(sessionPath)) {
      return {};
    }

    const raw = JSON.parse(fs.readFileSync(sessionPath, 'utf-8')) as SecureSession;

    return sanitizeSession({
      accessToken: raw.accessToken ? revealSecret(raw.accessToken) : undefined,
      apiKey: raw.apiKey ? revealSecret(raw.apiKey) : undefined,
    });
  } catch (error) {
    logger.error({ error, sessionPath }, 'Failed to load secure session');
    return {};
  }
}

export function saveSecureSession(session: SecureSession): void {
  const sessionPath = getSessionPath();
  const dir = path.dirname(sessionPath);

  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const sanitized = sanitizeSession(session);
    const stored = {
      accessToken: sanitized.accessToken ? protectSecret(sanitized.accessToken) : undefined,
      apiKey: sanitized.apiKey ? protectSecret(sanitized.apiKey) : undefined,
    };

    fs.writeFileSync(sessionPath, JSON.stringify(stored, null, 2), { mode: 0o600 });
    logger.info({ sessionPath }, 'Secure session saved');
  } catch (error) {
    logger.error({ error, sessionPath }, 'Failed to save secure session');
    throw error;
  }
}

export function updateSecureSession(session: Partial<SecureSession>): SecureSession {
  const current = loadSecureSession();
  const next = sanitizeSession({
    ...current,
    ...session,
  });

  if (!next.accessToken && !next.apiKey) {
    clearSecureSession();
    return {};
  }

  saveSecureSession(next);
  return next;
}

export function clearSecureSession(): void {
  const sessionPath = getSessionPath();

  try {
    if (fs.existsSync(sessionPath)) {
      fs.unlinkSync(sessionPath);
      logger.info({ sessionPath }, 'Secure session cleared');
    }
  } catch (error) {
    logger.error({ error, sessionPath }, 'Failed to clear secure session');
  }
}
