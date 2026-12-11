/** Best-effort screening, not a general-purpose PII detector. */
export function containsPrivateData(text: string): boolean {
  const withoutDates = text.replace(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/g, ' DATE ');
  return /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bDGH-[A-Z0-9]{6,}\b|\b(?:gsk_|eyJ)[\w.-]{12,}|\b[a-f0-9]{32,}\b|(?:\+?\d[\s().-]*){9,}/i.test(withoutDates);
}


/** Log only safe diagnostic fields; never log prompts, response bodies or credentials. */
export function describeConciergeError(error: unknown): {
  code: string;
  status: number;
  log: string;
} {
  const fields = error && typeof error === 'object'
    ? error as { name?: unknown; statusCode?: unknown; status?: unknown; cause?: unknown }
    : {};
  const cause = fields.cause && typeof fields.cause === 'object'
    ? fields.cause as { statusCode?: unknown; status?: unknown }
    : {};
  const rawStatus = fields.statusCode ?? fields.status ?? cause.statusCode ?? cause.status;
  const status = typeof rawStatus === 'number' && Number.isInteger(rawStatus)
    && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : undefined;
  const name = typeof fields.name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(fields.name)
    ? fields.name : 'UnknownError';
  return {
    code: status === 429 ? 'CONCIERGE_PROVIDER_RATE_LIMIT' : 'CONCIERGE_UNAVAILABLE',
    status: status === 429 ? 429 : 503,
    log: `${name}${status === undefined ? '' : ` (HTTP ${status})`}`,
  };
}
