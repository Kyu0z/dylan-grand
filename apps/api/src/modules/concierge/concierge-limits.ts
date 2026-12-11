export const MAX_STEPS = 4;
export const MAX_CONTEXT_CHARS = 6000;
export const MAX_MESSAGE_CHARS = 1500;
/** Conservative in-process budget: reserve the worst-case model calls before streaming. */
export class ConciergeBudget {
  private day = '';
  private used = 0;
  private minute = 0;
  private minuteUsed = 0;
  private active = new Set<string>();
  private clients = new Map<string, {
    until: number;
    count: number;
  }>();
  acquire(key: string, dailyLimit: number, now = Date.now()): (() => void) | null {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
    const minute = Math.floor(now / 60000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.minuteUsed = 0;
    }
    for (const [client, entry] of this.clients) {
      if (entry.until <= now)
        this.clients.delete(client);
    }
    const entry = this.clients.get(key) ?? { until: now + 60000, count: 0 };
    if (this.active.has(key) || this.active.size >= 2 || entry.count >= 3 ||
      this.clients.size >= 1000 || this.used + MAX_STEPS > dailyLimit ||
      this.minuteUsed + MAX_STEPS > 12)
      return null;
    entry.count++;
    this.clients.set(key, entry);
    this.used += MAX_STEPS;
    this.minuteUsed += MAX_STEPS;
    this.active.add(key);
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.active.delete(key);
      }
    };
  }
}
/** Best-effort screening, not a general-purpose PII detector. */
export function containsPrivateData(text: string): boolean {
  const withoutDates = text.replace(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/g, ' DATE ');
  return /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bDGH-[A-Z0-9]{6,}\b|\b(?:gsk_|eyJ)[\w.-]{12,}|\b[a-f0-9]{32,}\b|(?:\+?\d[\s().-]*){9,}/i.test(withoutDates);
}
