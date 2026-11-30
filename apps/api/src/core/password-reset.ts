import {
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { deliverEmail, gmailConfig, validMailbox } from './email-delivery';
import { authEmail } from './email-template';

type ResetPurpose = 'customer-password-reset' | 'staff-password-reset' | 'staff-activation';
type Claims = { sub: string; exp: number; nonce: string; purpose: ResetPurpose };

const defaultPurpose: ResetPurpose = 'customer-password-reset';
const lifetimeSeconds: Record<ResetPurpose, number> = {
  'customer-password-reset': 20 * 60,
  'staff-password-reset': 20 * 60,
  'staff-activation': 24 * 60 * 60,
};
const logger = new Logger('PasswordReset');

export function passwordVersion(hash: string, secret: string) {
  return createHmac('sha256', secret).update('customer-session\0').update(hash).digest('base64url');
}

function signature(payload: string, hash: string, secret: string, purpose: ResetPurpose) {
  return createHmac('sha256', secret).update(`${purpose}\0`).update(hash).update('\0').update(payload).digest();
}

export function issueResetToken(id: string, hash: string, secret: string, purpose: ResetPurpose = defaultPurpose) {
  const claims: Claims = {
    sub: id,
    exp: Math.floor(Date.now() / 1000) + lifetimeSeconds[purpose],
    nonce: randomBytes(24).toString('base64url'),
    purpose,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${payload}.${signature(payload, hash, secret, purpose).toString('base64url')}`;
}

export function readResetToken(token: string, purpose: ResetPurpose = defaultPurpose): Claims | null {
  if (token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString('utf8')) as Claims;
    if (
      !claims || claims.purpose !== purpose || typeof claims.sub !== 'string' || !claims.sub ||
      typeof claims.nonce !== 'string' || !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000
    ) return null;
    return claims;
  } catch {
    return null;
  }
}

export function verifyResetToken(token: string, hash: string, secret: string, purpose: ResetPurpose = defaultPurpose) {
  if (!readResetToken(token, purpose)) return false;
  const [payload, sig] = token.split('.');
  const actual = Buffer.from(sig!, 'base64url');
  const expected = signature(payload!, hash, secret, purpose);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Bounded, per-process abuse protection. Multi-instance deployments should use a shared limiter.
const limits = new Map<string, { count: number; until: number }>();

export function limitResetRequest(scope: string, key: string, max: number, windowMs: number, silent = false) {
  const now = Date.now();
  for (const [k, entry] of limits) if (entry.until <= now) limits.delete(k);
  const id = `${scope}:${key}`;
  let entry = limits.get(id);
  if (!entry) {
    if (limits.size >= 10_000) throw new HttpException('Too many requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    entry = { count: 0, until: now + windowMs };
    limits.set(id, entry);
  }
  if (entry.count >= max) {
    if (silent) return false;
    throw new HttpException('Too many requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }
  entry.count++;
  return true;
}

const resetRoutes: Record<ResetPurpose, { env: string; path: string }> = {
  'customer-password-reset': { env: 'CUSTOMER_RESET_URL', path: '/account' },
  'staff-password-reset': { env: 'ADMIN_RESET_URL', path: '/reset-password' },
  'staff-activation': { env: 'ADMIN_ACTIVATE_URL', path: '/activate-account' },
};

export function resetEmailConfig(purpose: ResetPurpose = defaultPurpose) {
  try {
    const config = gmailConfig();
    const route = resetRoutes[purpose];
    const url = new URL(process.env[route.env] ?? '');
    const local = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
    if (
      (!local && url.protocol !== 'https:') || url.username || url.password || url.hash || url.search || url.pathname !== route.path
    ) throw new Error();
    return { ...config, url, purpose };
  } catch {
    throw new ServiceUnavailableException('Password reset is temporarily unavailable.');
  }
}

type ResetEmailConfig = ReturnType<typeof resetEmailConfig>;

export async function sendResetEmail(
  config: ResetEmailConfig,
  email: string,
  token: string,
  _locale: 'en' | 'vi',
  purpose: ResetPurpose = defaultPurpose,
): Promise<boolean> {
  if (config.purpose !== purpose || !validMailbox(email)) {
    logger.error('Invalid reset email purpose or recipient.');
    return false;
  }
  const url = new URL(config.url);
  url.hash = new URLSearchParams({ resetToken: token }).toString();
  return deliverEmail(config, email, authEmail(purpose, url.toString()));
}
