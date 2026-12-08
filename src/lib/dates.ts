// Calendar days ("yyyy-MM-dd") and clock times ("HH:mm") as the contract sends them (medications, intakes).
// "Today" is the service's local day in Baku, not the server's time zone.
export const TIME_ZONE = 'Asia/Baku';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_KEY = /^([01]\d|2[0-3]):[0-5]\d$/;

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today in Baku: "2026-12-08". */
export const todayKey = (now = new Date()) => dayFormat.format(now);

/** "2026-12-31" + 1 → "2027-01-01". */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** A real calendar day: "2026-02-30" is rejected. */
export const isDateKey = (value: string) => DATE_KEY.test(value) && addDays(value, 0) === value;

export const isTimeKey = (value: string) => TIME_KEY.test(value);

/** 0 = Sunday … 6 = Saturday, as Date.getDay() and Medication.days. */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
