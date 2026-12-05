/** UTC calendar date, YYYY-MM-DD. */
export function utcDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function isDateString(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}
