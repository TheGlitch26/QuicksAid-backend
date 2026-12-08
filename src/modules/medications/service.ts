// Medications and dose log (API.md → "Dərmanlar, bildirişlər"). Rules follow the frontend's MedicationForm and
// medSchedule.js: 1–6 times a day, amounts in ½ steps (0.5–10), at least one weekday, end not before start.
import type { AppContext } from '../../context.js';
import type { Intake, Medication, Meal, Prisma } from '../../generated/prisma/client.js';
import { addDays, isDateKey, isTimeKey, todayKey } from '../../lib/dates.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { T } from '../../lib/texts.js';

export const MAX_TIMES = 6;
export const MIN_AMOUNT = 0.5;
export const MAX_AMOUNT = 10;
/** GET /intakes: the contract asks for at least the last 7 days. */
export const INTAKE_DAYS = 60;

export interface MedicationInput {
  name: string;
  dose: string;
  times: string[];
  amounts?: Record<string, number> | undefined;
  meal?: Meal | undefined;
  days: number[];
  start?: string | undefined;
  end?: string | null | undefined;
}

export function toMedication(row: Medication) {
  return {
    id: row.id,
    name: row.name,
    dose: row.dose,
    times: row.times,
    amounts: row.amounts as Record<string, number>,
    meal: row.meal,
    days: row.days,
    start: row.start,
    end: row.end,
  };
}

export const toIntake = (row: Intake) => ({ id: row.id, medId: row.medId, date: row.date, time: row.time, status: row.status });

const invalid = () => badRequest(T.requestFailed, 'validation');

/** Checks a whole medication (after a PATCH is merged in) and returns it in stored form. */
export function checkMedication(input: MedicationInput, today = todayKey()) {
  const name = input.name.trim();
  if (!name) throw badRequest(T.medNameRequired, 'name_required');
  const dose = input.dose.trim();
  if (!dose) throw badRequest(T.doseRequired, 'dose_required');

  if (input.times.length < 1 || input.times.length > MAX_TIMES || !input.times.every(isTimeKey)) throw invalid();
  if (new Set(input.times).size !== input.times.length) throw badRequest(T.duplicateTimes, 'duplicate_times');
  const times = [...input.times].sort();

  // Only amounts for the chosen times, and only the ones other than 1 (as the frontend stores them).
  const amounts: Record<string, number> = {};
  for (const [time, amount] of Object.entries(input.amounts ?? {})) {
    if (!times.includes(time)) continue;
    if (!(amount >= MIN_AMOUNT && amount <= MAX_AMOUNT) || !Number.isInteger(amount * 2)) throw invalid();
    if (amount !== 1) amounts[time] = amount;
  }

  if (!input.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) throw invalid();
  const days = [...new Set(input.days)].sort((a, b) => a - b);
  if (days.length === 0) throw badRequest(T.daysRequired, 'days_required');

  const start = input.start ?? today;
  const end = input.end ?? null;
  if (!isDateKey(start) || (end !== null && !isDateKey(end))) throw invalid();
  if (end !== null && end < start) throw badRequest(T.endBeforeStart, 'end_before_start');

  return { name, dose, times, amounts, meal: input.meal ?? 'any', days, start, end };
}

export function createMedicationService({ db }: AppContext) {
  async function own(userId: string, id: string) {
    const row = await db.medication.findFirst({ where: { id, userId } });
    if (!row) throw notFound(T.medicationNotFound, 'medication_not_found');
    return row;
  }

  async function list(userId: string) {
    const rows = await db.medication.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toMedication);
  }

  async function add(userId: string, input: MedicationInput) {
    const data = checkMedication(input);
    const row = await db.medication.create({ data: { id: newId('med'), userId, ...data, amounts: data.amounts as Prisma.InputJsonValue } });
    return toMedication(row);
  }

  /** Extend (`end`), restart (`start` + `end`) or change any field; the result is checked as a whole. */
  async function update(userId: string, id: string, patch: Partial<MedicationInput>) {
    const current = toMedication(await own(userId, id));
    const merged: MedicationInput = { ...current };
    for (const [key, value] of Object.entries(patch)) if (value !== undefined) Object.assign(merged, { [key]: value });
    const data = checkMedication(merged);
    const row = await db.medication.update({ where: { id }, data: { ...data, amounts: data.amounts as Prisma.InputJsonValue } });
    return toMedication(row);
  }

  /** The dose log goes with it (cascade). */
  async function remove(userId: string, id: string) {
    await db.medication.deleteMany({ where: { id, userId } });
    return { ok: true as const };
  }

  async function intakes(userId: string) {
    const rows = await db.intake.findMany({
      where: { userId, date: { gte: addDays(todayKey(), -INTAKE_DAYS) } },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
    });
    return rows.map(toIntake);
  }

  /** One row per medication + day + time: a second answer replaces the first. */
  async function logIntake(userId: string, input: { medId: string; date: string; time: string; status: 'taken' | 'skipped' }) {
    if (!isDateKey(input.date) || !isTimeKey(input.time)) throw invalid();
    await own(userId, input.medId);
    const row = await db.intake.upsert({
      where: { medId_date_time: { medId: input.medId, date: input.date, time: input.time } },
      update: { status: input.status, at: new Date() },
      create: { id: newId('in'), userId, medId: input.medId, date: input.date, time: input.time, status: input.status },
    });
    return toIntake(row);
  }

  return { list, add, update, remove, intakes, logIntake };
}
