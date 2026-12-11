// Azerbaijani ID card: FİN (7 letters/digits) and serial (AZE + 8 digits, or the old AA + 7 digits).
const FIN = /^[A-Z0-9]{7}$/;
const SERIAL = /^(AZE\d{8}|AA\d{7})$/;

export const normalizeFin = (input: string) => input.trim().toUpperCase();
export const isValidFin = (fin: string) => FIN.test(fin);

export const normalizeSerial = (input: string) => input.toUpperCase().replace(/\s/g, '');
export const isValidSerial = (serial: string) => SERIAL.test(serial);

/** "5ZK8H2P" → "5Z•••2P". The full FIN is never sent before the account exists. */
export const maskFin = (fin: string) => `${fin.slice(0, 2)}•••${fin.slice(-2)}`;

export const MAX_AGE = 120;

/**
 * Age in whole years from a date "dd.MM.yyyy". null when there is no date, it is not a real calendar day,
 * it lies in the future or it is more than MAX_AGE years ago.
 */
export function ageFrom(birthDate: string | null | undefined, today = new Date()): number | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(birthDate ?? '');
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const m = today.getMonth() + 1;
  const beforeBirthday = m < month || (m === month && today.getDate() < day);
  const age = today.getFullYear() - year - (beforeBirthday ? 1 : 0);
  return age >= 0 && age <= MAX_AGE ? age : null;
}

/** Placeholder ID photo (same silhouette as the frontend's demoIdPhoto) until the registry gives real photos. */
const PALETTES: Array<[string, string]> = [
  ['#dbe8ff', '#3b6fd8'],
  ['#ffe3dc', '#c2500b'],
  ['#dff5ea', '#16794c'],
  ['#efe4ff', '#6b46c1'],
];

export function placeholderIdPhoto(seed: string): string {
  const index = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % PALETTES.length;
  const [bg, fg] = PALETTES[index]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150"><rect width="120" height="150" fill="${bg}"/><circle cx="60" cy="58" r="26" fill="${fg}" opacity="0.85"/><path d="M14 150c4-34 22-50 46-50s42 16 46 50z" fill="${fg}" opacity="0.85"/><text x="60" y="142" text-anchor="middle" font-family="Arial" font-size="10" font-weight="700" fill="#fff" opacity="0.9">DEMO</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
