const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Parse the date part of an ISO-8601 string. No Date object, so no time
 * zone or clock can leak in. */
export function parseIsoDate(value: unknown): { year: number; month: number; day: number } | null {
  if (typeof value !== "string") return null;
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

const TOKEN = /yyyy|yy|MMMM|MMM|MM|M|dd|d|'[^']*'/g;

/**
 * Format an ISO date with a closed set of tokens: yyyy yy MMMM MMM MM M dd d,
 * plus 'quoted literals'. Month names are English — templates are the only
 * place a different language could come from, and they don't ask yet.
 * Returns null when the value isn't an ISO date.
 */
export function formatDate(value: unknown, format: string): string | null {
  const date = parseIsoDate(value);
  if (!date) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return format.replace(TOKEN, (token) => {
    switch (token) {
      case "yyyy": return String(date.year);
      case "yy": return pad(date.year % 100);
      case "MMMM": return MONTHS[date.month - 1];
      case "MMM": return MONTHS[date.month - 1].slice(0, 3);
      case "MM": return pad(date.month);
      case "M": return String(date.month);
      case "dd": return pad(date.day);
      case "d": return String(date.day);
      default: return token.slice(1, -1); // 'literal'
    }
  });
}
