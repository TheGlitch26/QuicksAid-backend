// Azerbaijani phone numbers. Same rule as the frontend (core/utils/validation.js):
// +994 50 123 45 67, 050 123 45 67, +994 12 400 01 03 — spaces, brackets and dashes are ignored.
const PHONE = /^(\+994|0)(10|12|50|51|55|60|70|77|99)(\d{7})$/;

/** "+994 50 555 12 34" / "050-555-12-34" → "+994505551234", or null when the number is not valid. */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s()-]/g, '');
  const match = PHONE.exec(compact);
  if (!match) return null;
  return `+994${match[2]}${match[3]}`;
}

/** "+994505551234" → "+994 50 555 12 34" (the form the contract shows). */
export function formatPhone(normalized: string): string {
  const digits = normalized.replace(/^\+994/, '');
  return `+994 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
}

/** Hides all digits except the last four: "+994 12 400 00 01" → "+••• •• ••• 00 01" (same as the mock). */
export function maskPhone(phone: string): string {
  return phone.replace(/\d(?=(?:\D*\d){4})/g, '•');
}
