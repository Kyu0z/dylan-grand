import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { emailLogoPng } from './email-logo';
import { EmailContent, renderEmail } from './email-template';

const logger = new Logger('EmailDelivery');
export function validMailbox(email: string): boolean {
  return !/[\r\n]/.test(email) && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/.test(email);
}
export function gmailConfig() {
  const clientId = process.env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const sender = process.env.GMAIL_SENDER_EMAIL?.trim();
  if (!clientId || !clientSecret || !refreshToken || !sender || !validMailbox(sender)) throw new Error('Gmail configuration is unavailable.');
  return { clientId, clientSecret, refreshToken, sender };
}
export type GmailConfig = ReturnType<typeof gmailConfig>;
const fold = (encoded: string) => encoded.match(/.{1,76}/g)?.join('\r\n') ?? '';
const base64 = (text: string) => fold(Buffer.from(text, 'utf8').toString('base64'));
export function encodeEmail(sender: string, recipient: string, content: EmailContent): string {
  if (!validMailbox(sender) || !validMailbox(recipient)) throw new Error('Invalid email address.');
  const { text, html } = renderEmail(content);
  const alt = `alt-${randomBytes(18).toString('hex')}`;
  const related = `related-${randomBytes(18).toString('hex')}`;
  return Buffer.from([
    `From: Dylan Grand Hotel <${sender}>`, `To: <${recipient}>`,
    `Subject: =?UTF-8?B?${Buffer.from(content.subject).toString('base64')}?=`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', base64(text),
    `--${alt}`, `Content-Type: multipart/related; boundary="${related}"; type="text/html"`, '',
    `--${related}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', base64(html),
    `--${related}`, 'Content-Type: image/png; name="dylan-logo.png"', 'Content-Transfer-Encoding: base64', 'Content-ID: <dylan-logo>', 'Content-Disposition: inline; filename="dylan-logo.png"', '', fold(emailLogoPng), `--${related}--`, `--${alt}--`, '',
  ].join('\r\n'), 'utf8').toString('base64url');
}

export async function deliverEmail(config: GmailConfig, email: string, content: EmailContent): Promise<boolean> {
  if (!validMailbox(email)) return false;
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(7_000),
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: config.refreshToken, grant_type: 'refresh_token' }),
    });
    if (!response.ok) { logger.error(`Gmail OAuth returned HTTP ${response.status}.`); return false; }
    const payload = await response.json() as { access_token?: unknown };
    if (typeof payload.access_token !== 'string' || !payload.access_token || /\s/.test(payload.access_token)) return false;
    const sent = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${payload.access_token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000), body: JSON.stringify({ raw: encodeEmail(config.sender, email, content) }),
    });
    if (!sent.ok) logger.error(`Gmail delivery returned HTTP ${sent.status}.`);
    return sent.ok;
  } catch { logger.error('Gmail delivery failed or could not be verified.'); return false; }
}

// Preserve the sandbox recipient restriction unless explicitly enabled for all guests.
export function transactionEmailsEnabled(): boolean {
  return process.env.TRANSACTION_EMAIL_ENABLED !== 'false' && (process.env.TRANSACTION_EMAIL_ENABLED === 'true' || !!process.env.PAYMENT_TEST_EMAIL_RECIPIENT?.trim());
}
export function transactionRecipientAllowed(email: string): boolean {
  const test = process.env.PAYMENT_TEST_EMAIL_RECIPIENT?.trim().toLowerCase();
  return transactionEmailsEnabled() && validMailbox(email) && (!test || email.toLowerCase() === test);
}
