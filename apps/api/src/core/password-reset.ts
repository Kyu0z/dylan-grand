import {
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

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

function validMailbox(email: string) {
  return !/[\r\n]/.test(email) && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/.test(email);
}

const resetRoutes: Record<ResetPurpose, { env: string; path: string }> = {
  'customer-password-reset': { env: 'CUSTOMER_RESET_URL', path: '/account' },
  'staff-password-reset': { env: 'ADMIN_RESET_URL', path: '/reset-password' },
  'staff-activation': { env: 'ADMIN_ACTIVATE_URL', path: '/activate-account' },
};

export function resetEmailConfig(purpose: ResetPurpose = defaultPurpose) {
  const clientId = process.env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const sender = process.env.GMAIL_SENDER_EMAIL?.trim();
  try {
    const route = resetRoutes[purpose];
    const url = new URL(process.env[route.env] ?? '');
    const local = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
    if (
      !clientId || !clientSecret || !refreshToken || !sender || !validMailbox(sender) ||
      (!local && url.protocol !== 'https:') || url.username || url.password || url.hash || url.search || url.pathname !== route.path
    ) throw new Error();
    return { clientId, clientSecret, refreshToken, sender, url, purpose };
  } catch {
    throw new ServiceUnavailableException('Password reset is temporarily unavailable.');
  }
}

type ResetEmailConfig = ReturnType<typeof resetEmailConfig>;

async function getGmailAccessToken(config: ResetEmailConfig): Promise<string | null> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(7_000),
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) {
    logger.error(`Gmail OAuth token request returned HTTP ${response.status}.`);
    return null;
  }
  const payload = await response.json() as { access_token?: unknown };
  if (typeof payload.access_token !== 'string' || !payload.access_token || /\s/.test(payload.access_token)) {
    logger.error('Gmail OAuth token response did not contain a valid access token.');
    return null;
  }
  return payload.access_token;
}

function encodeMime(sender: string, email: string, subject: string, text: string) {
  const encodedSubject = Buffer.from(subject, 'utf8').toString('base64');
  const encodedBody = Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';
  const message = [
    `From: Dylan Grand Hotel <${sender}>`,
    `To: <${email}>`,
    `Subject: =?UTF-8?B?${encodedSubject}?=`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedBody,
    '',
  ].join('\r\n');
  return Buffer.from(message, 'utf8').toString('base64url');
}

export async function sendResetEmail(
  config: ResetEmailConfig,
  email: string,
  token: string,
  locale: 'en' | 'vi',
  purpose: ResetPurpose = defaultPurpose,
): Promise<boolean> {
  if (config.purpose !== purpose || !validMailbox(email)) {
    logger.error('Invalid reset email purpose or recipient.');
    return false;
  }
  const url = new URL(config.url);
  url.hash = new URLSearchParams({ resetToken: token }).toString();
  const vi = locale === 'vi';
  const activation = purpose === 'staff-activation';
  const subject = activation
    ? (vi ? 'Dylan Grand Hotel - Kích hoạt tài khoản' : 'Dylan Grand Hotel — Activate your account')
    : (vi ? 'Dylan Grand Hotel - Đặt lại mật khẩu' : 'Dylan Grand Hotel — Reset your password');
  const text = activation
    ? (vi
      ? `Sử dụng liên kết sau để kích hoạt tài khoản và thiết lập mật khẩu: ${url}\nLiên kết hết hạn sau 24 giờ. Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.`
      : `Use this link to activate your account and set your password: ${url}\nThe link expires in 24 hours. If you did not expect this invitation, ignore this email.`)
    : (vi
      ? `Sử dụng liên kết sau để đặt lại mật khẩu: ${url}\nLiên kết hết hạn sau 20 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`
      : `Use this link to reset your password: ${url}\nThe link expires in 20 minutes. If you did not request it, ignore this email.`);
  let stage = 'OAuth token';
  try {
    const accessToken = await getGmailAccessToken(config);
    if (!accessToken) return false;
    stage = 'delivery';
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ raw: encodeMime(config.sender, email, subject, text) }),
    });
    if (!response.ok) {
      logger.error(`Gmail reset email delivery returned HTTP ${response.status}.`);
      return false;
    }
    return true;
  } catch {
    logger.error(`Gmail reset email ${stage} request failed.`);
    return false;
  }
}

// Sandbox confirmation mail is restricted to an explicitly selected test recipient.
export async function sendBookingConfirmationEmail(email: string, subject: string, text: string): Promise<void> {
  if (!validMailbox(email) || email.toLowerCase() !== process.env.PAYMENT_TEST_EMAIL_RECIPIENT?.trim().toLowerCase()) {
    throw new Error('Booking test email recipient is not enabled.');
  }
  const config = resetEmailConfig();
  const accessToken = await getGmailAccessToken(config);
  if (!accessToken) throw new Error('Booking email token unavailable.');
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ raw: encodeMime(config.sender, email, subject, text) }),
  });
  if (!response.ok) throw new Error('Booking email delivery failed.');
}
