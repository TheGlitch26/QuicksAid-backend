// Fixed reference data, ported from frontend/src/core/data/reference.js. Labels are Azerbaijani and double as
// translation keys in the frontend, so they must stay word for word the same.

export interface ReasonDef {
  id: string;
  label: string;
  icon: string;
}

/** SOS complaints shown in the citizen app (the order is the order of the cards). */
export const SYMPTOMS: ReasonDef[] = [
  { id: 'chest', label: 'Sinə ağrısı', icon: 'heart-pulse' },
  { id: 'breath', label: 'Nəfəs darlığı', icon: 'lungs' },
  { id: 'bleeding', label: 'Güclü qanaxma', icon: 'droplet' },
  { id: 'injury', label: 'Travma, yıxılma', icon: 'cross' },
  { id: 'infarct', label: 'İnfarkt', icon: 'heart-pulse' },
  { id: 'stroke', label: 'İnsult-qanaxma', icon: 'brain' },
  { id: 'heartpain', label: 'Ürək ağrısı', icon: 'activity' },
  { id: 'burn', label: 'Yanıq', icon: 'flame' },
  { id: 'choking', label: 'Boğulma', icon: 'alert-circle' },
  { id: 'seizure', label: 'Qıcolma', icon: 'zap' },
  { id: 'fever', label: 'Temperatur', icon: 'thermometer' },
  { id: 'childbirth', label: 'Doğuş', icon: 'baby' },
  { id: 'pregnancy', label: 'Hamiləlik patologiyası', icon: 'baby' },
  { id: 'pressure', label: 'Arterial təzyiq', icon: 'activity' },
  { id: 'car', label: 'Avtoqəza', icon: 'car' },
  { id: 'pedestrian', label: 'Piyada vurma', icon: 'walk' },
  { id: 'co', label: 'Dəm qazı', icon: 'wind' },
  { id: 'other', label: 'Digər', icon: 'aid' },
];

/** Extra reasons on the phone dispatcher's call sheet (not on the citizen's SOS screen by default). */
export const EXTRA_REASONS: ReasonDef[] = [
  { id: 'allergy', label: 'Allergik reaksiya', icon: 'alert-circle' },
  { id: 'nosebleed', label: 'Burun qanaxması', icon: 'droplet' },
  { id: 'foreign', label: 'Çeçəmə (yad cisim)', icon: 'alert-circle' },
  { id: 'febrile', label: 'Febril qıcolma', icon: 'thermometer' },
  { id: 'heatstroke', label: 'Günvurma', icon: 'thermometer' },
  { id: 'animal', label: 'Heyvan dişləməsi', icon: 'alert-circle' },
  { id: 'insect', label: 'Həşərat sancması', icon: 'alert-circle' },
  { id: 'snake', label: 'İlan dişləməsi', icon: 'alert-circle' },
  { id: 'poison', label: 'İnhalyasion zəhərlənmə', icon: 'wind' },
  { id: 'abdominal', label: 'Qarın ağrısı', icon: 'activity' },
  { id: 'fracture', label: 'Sınıq və çıxıqlar', icon: 'cross' },
  { id: 'headache', label: 'Baş ağrısı', icon: 'brain' },
];

export const CALL_REASONS: ReasonDef[] = [...SYMPTOMS, ...EXTRA_REASONS];
export const OTHER_REASON_ID = 'other';

/** Complaints where a non-urgent service (home doctor, transport) gets a warning. */
export const SEVERE_SYMPTOMS = ['chest', 'breath', 'bleeding', 'choking', 'infarct', 'stroke', 'heartpain', 'co', 'childbirth', 'seizure', 'pedestrian', 'car'];

export type Provider = 'government' | 'private';
export type ServiceType = 'ambulance' | 'moto' | 'air' | 'disaster' | 'doctor' | 'transport';

export interface ServiceDef {
  id: ServiceType;
  provider: Provider;
  label: string;
  urgent: boolean;
}

/** Service types per provider (API.md → "Xidmət növləri"). */
export const SERVICES: ServiceDef[] = [
  { id: 'ambulance', provider: 'government', label: 'Ambulans', urgent: true },
  { id: 'moto', provider: 'government', label: 'Moto-Tibb Briqadası', urgent: true },
  { id: 'air', provider: 'government', label: 'Hava Təcili Tibbi Yardımı', urgent: true },
  { id: 'disaster', provider: 'government', label: 'Fövqəladə Tibbi Briqada', urgent: true },
  { id: 'ambulance', provider: 'private', label: 'Ambulans', urgent: true },
  { id: 'doctor', provider: 'private', label: 'Evə həkim çağırışı', urgent: false },
  { id: 'transport', provider: 'private', label: 'Tibbi Nəqliyyat', urgent: false },
];

export const findService = (provider: string, id: string) => SERVICES.find((item) => item.provider === provider && item.id === id) ?? null;

export interface District {
  id: string;
  label: string;
}

/** Baku districts (call sheet address, address search). */
export const DISTRICTS: District[] = [
  { id: 'binagadi', label: 'Binəqədi' },
  { id: 'xatai', label: 'Xətai' },
  { id: 'xazar', label: 'Xəzər' },
  { id: 'qaradag', label: 'Qaradağ' },
  { id: 'narimanov', label: 'Nərimanov' },
  { id: 'nasimi', label: 'Nəsimi' },
  { id: 'nizami', label: 'Nizami' },
  { id: 'pirallahi', label: 'Pirallahı' },
  { id: 'sabunchu', label: 'Sabunçu' },
  { id: 'sabail', label: 'Səbail' },
  { id: 'suraxani', label: 'Suraxanı' },
  { id: 'yasamal', label: 'Yasamal' },
];

export const districtOf = (id: string | null | undefined) => DISTRICTS.find((item) => item.id === id) ?? null;

/** Hospital emergency intake labels (used in audit texts, as in the mock). */
export const EMERGENCY_LABELS = { open: 'Qəbul edir', limited: 'Məhdud', closed: 'Qəbul yoxdur' } as const;

/** Profile.blood (CONTRACT.md: 8 values). The minus sign is U+2212, as the frontend writes it. */
export const BLOOD_GROUPS = ['0(I) Rh+', '0(I) Rh−', 'A(II) Rh+', 'A(II) Rh−', 'B(III) Rh+', 'B(III) Rh−', 'AB(IV) Rh+', 'AB(IV) Rh−'] as const;
