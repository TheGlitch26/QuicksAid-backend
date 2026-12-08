// Triage rules, ported from frontend/src/core/data/triageRules.js and triage.js.
// WARNING (same as the frontend): these rules are an EXAMPLE. A medical expert must approve the real ones
// (MPDS, CBD or 103's internal protocol) and fill approvedBy. The system only SUGGESTS a priority;
// the dispatcher decides, and every change is logged.

export interface TriageRules {
  version: string;
  approvedBy: { name: string; date: string } | null;
  defaultScore: number;
  baseScore: Record<string, number>;
  riskPattern: string;
  redFlags: { symptoms: string[]; keywords: string[] };
  alarmRepeatSeconds: number;
}

export const TRIAGE_RULES: TriageRules = {
  version: 'demo-1',
  approvedBy: null,
  defaultScore: 3,
  baseScore: {
    chest: 5, breath: 5, bleeding: 5, choking: 5, infarct: 5, stroke: 5, heartpain: 5, co: 5, childbirth: 5,
    seizure: 4, pedestrian: 4, car: 4, injury: 4, pressure: 4, pregnancy: 4,
    burn: 3, fever: 3, other: 3,
    allergy: 4, foreign: 5, poison: 5, snake: 4, febrile: 4, heatstroke: 3, abdominal: 3, fracture: 3, animal: 3, insect: 3, nosebleed: 2, headache: 2,
  },
  riskPattern: 'hipertoniya|koah|diabet|ürək|allerg',
  redFlags: {
    symptoms: ['infarct', 'stroke', 'choking', 'childbirth', 'bleeding', 'co', 'foreign', 'poison'],
    keywords: ['huşunu itir', 'huşsuz', 'nəfəs almır', 'nəfəs ala bilmir', 'güclü qanaxma', 'doğuş', 'cavab vermir'],
  },
  alarmRepeatSeconds: 20,
};

export interface TriageResult {
  score: number;
  hasRisk: boolean;
  redFlag: boolean;
  /** "symptom" when the complaint itself is red, plus the keyword found in the note. */
  flags: string[];
}

export function calculateSeverity(symptomId: string, conditions = '', note = '', rules: TriageRules = TRIAGE_RULES): TriageResult {
  const base = rules.baseScore[symptomId] ?? rules.defaultScore;
  const hasRisk = new RegExp(rules.riskPattern, 'i').test(conditions || '');
  const text = String(note || '').toLowerCase();
  const flags: string[] = [];
  if (rules.redFlags.symptoms.includes(symptomId)) flags.push('symptom');
  const keyword = rules.redFlags.keywords.find((word) => text.includes(word));
  if (keyword) flags.push(keyword);
  return { score: Math.min(5, hasRisk ? base + 1 : base), hasRisk, redFlag: flags.length > 0, flags };
}

/** The manager's call-type catalogue drives the starting score and red complaints; keywords and risk words stay. */
export function rulesFromReasons(reasons: Array<{ id: string; priority: number; redFlag: boolean }>, base: TriageRules = TRIAGE_RULES): TriageRules {
  if (!reasons.length) return base;
  return {
    ...base,
    baseScore: Object.fromEntries(reasons.map((item) => [item.id, item.priority])),
    redFlags: { ...base.redFlags, symptoms: reasons.filter((item) => item.redFlag).map((item) => item.id) },
  };
}
