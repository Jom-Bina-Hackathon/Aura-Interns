export interface Person {
  id: string;
  householdId: string;
  name: string;
  /** How the elder knows them, written from the elder's side: "your daughter". */
  relation: string;
  phone?: string;
  /** Small JPEG data URL (about 256px), or empty for an initials tile. */
  photo?: string;
  /** One or two lines Mira can use: "Studies in Malaysia. Finishes next year." */
  about?: string;
  /** Things to talk about, written by the family. */
  talkingPoints: string[];
  /** Tile colour for the initials placeholder. */
  color?: string;
  sort?: number;
}

export interface Household {
  id: string;
  elderName: string;
  /** Optional photo of the elder, shown to family during calls. */
  elderPhoto?: string;
  settings: HouseholdSettings;
}

export interface HouseholdSettings {
  /** Mira listens during calls and helps when the elder is stuck. */
  miraListens: boolean;
  /** Mira speaks out loud (otherwise captions only). */
  miraSpeaks: boolean;
  /** Keep a short summary of each call so Mira can remember it next time. */
  miraRemembers: boolean;
  /** Language hint for speech: en, ms, zh, ta or auto. */
  language: string;
  /** The elder agreed (at setup) that Mira may listen and remember. */
  elderConsent: boolean;
}

export const DEFAULT_SETTINGS: HouseholdSettings = {
  miraListens: true,
  miraSpeaks: true,
  miraRemembers: true,
  language: 'en',
  elderConsent: false,
};

export interface TranscriptLine {
  who: 'elder' | 'caller' | 'mira';
  text: string;
  at: number;
}

export interface CallRecord {
  id: string;
  householdId: string;
  personId: string;
  direction: 'incoming' | 'outgoing';
  kind: 'voice' | 'video';
  startedAt: string;
  endedAt?: string;
  answered: boolean;
  transcript: TranscriptLine[];
  summary?: string;
  /** Number of times Mira stepped in to help. */
  helps: number;
}

export interface Memory {
  id: string;
  householdId: string;
  personId: string;
  text: string;
  createdAt: string;
}

/** Who is using this device. */
export type DeviceRole =
  | { kind: 'elder'; householdId: string }
  | { kind: 'family'; householdId: string; personId: string };
