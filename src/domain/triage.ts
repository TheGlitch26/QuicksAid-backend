// Triage rules, ported from frontend/src/core/data/triageRules.js and triage.js.
// WARNING (same as the frontend): these rules are an EXAMPLE. A medical expert must approve the real ones
// (MPDS, CBD or 103's internal protocol) and fill approvedBy. The level is only Qırmızı (red) or Sadə (plain);
// the system only SUGGESTS it, the dispatcher decides, and every change is logged.

export interface TriageRules {
  version: string;
  approvedBy: { name: string; date: string } | null;
  redFlags: { symptoms: string[]; keywords: string[] };
  alarmRepeatSeconds: number;
}

export const TRIAGE_RULES: TriageRules = {
  version: 'demo-2',
  approvedBy: null,
  redFlags: {
    symptoms: ['chest', 'breath', 'bleeding', 'choking', 'infarct', 'stroke', 'heartpain', 'co', 'childbirth', 'foreign', 'poison'],
    keywords: ['huşunu itir', 'huşsuz', 'nəfəs almır', 'nəfəs ala bilmir', 'güclü qanaxma', 'doğuş', 'cavab vermir'],
  },
  alarmRepeatSeconds: 20,
};

export interface LevelResult {
  redFlag: boolean;
  /** "symptom" when the complaint itself is red, plus the keyword found in the note. */
  flags: string[];
}

/** Red when the call type is red or the note has a danger word. Medical conditions do not count. */
export function assessLevel(symptomId: string, note = '', rules: TriageRules = TRIAGE_RULES): LevelResult {
  const text = String(note || '').toLowerCase();
  const flags: string[] = [];
  if (rules.redFlags.symptoms.includes(symptomId)) flags.push('symptom');
  const keyword = rules.redFlags.keywords.find((word) => text.includes(word));
  if (keyword) flags.push(keyword);
  return { redFlag: flags.length > 0, flags };
}

/** The manager's call-type catalogue decides which types are red; the note keywords stay. */
export function rulesFromReasons(reasons: Array<{ id: string; redFlag: boolean }>, base: TriageRules = TRIAGE_RULES): TriageRules {
  if (!reasons.length) return base;
  return { ...base, redFlags: { ...base.redFlags, symptoms: reasons.filter((item) => item.redFlag).map((item) => item.id) } };
}

export const levelLabel = (redFlag: boolean): string => (redFlag ? 'Qırmızı' : 'Sadə');
