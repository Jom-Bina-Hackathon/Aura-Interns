import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SETTINGS,
  type CallRecord,
  type Household,
  type Memory,
  type Person,
} from '../types';
import { DEMO_HOUSEHOLD_ID, DEMO_VERSION, demoSeed } from './demoData';

/**
 * Data store. Uses Supabase when it is configured, and falls back to this
 * browser's localStorage otherwise (and always for the demo household), so the
 * app runs end to end on one device with no backend at all.
 */
export interface Store {
  readonly kind: 'local' | 'supabase';
  getHousehold(id: string): Promise<Household | null>;
  createHousehold(elderName: string): Promise<Household>;
  updateHousehold(h: Household): Promise<void>;
  listPeople(householdId: string): Promise<Person[]>;
  upsertPerson(p: Person): Promise<void>;
  deletePerson(householdId: string, id: string): Promise<void>;
  listCalls(householdId: string, limit?: number): Promise<CallRecord[]>;
  saveCall(c: CallRecord): Promise<void>;
  listMemories(householdId: string, personId?: string): Promise<Memory[]>;
  addMemory(m: Memory): Promise<void>;
  /** Fires when anything in the household changes (any device). */
  subscribe(householdId: string, cb: () => void): () => void;
  /** Tell other devices that something changed. */
  notify(householdId: string): void;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newHouseholdCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const s = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export function normaliseCode(input: string): string {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : input.trim().toUpperCase();
}

export function uid(): string {
  return crypto.randomUUID();
}

/* ------------------------------------------------------------------ local */

interface LocalDb {
  households: Record<string, Household>;
  people: Person[];
  calls: CallRecord[];
  memories: Memory[];
  /** Which version of the demo people is stored, so an old demo is replaced. */
  demoVersion?: number;
}

const LS_KEY = 'anchor.db.v1';

function loadLocal(): LocalDb {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw) as LocalDb;
  } catch {
    /* corrupt: start fresh */
  }
  return { households: {}, people: [], calls: [], memories: [] };
}

function ensureDemo(db: LocalDb): LocalDb {
  if (db.households[DEMO_HOUSEHOLD_ID] && db.demoVersion !== DEMO_VERSION) {
    // An older demo is stored: replace it with the current one.
    const keep = <T extends { householdId: string }>(rows: T[]) => rows.filter((r) => r.householdId !== DEMO_HOUSEHOLD_ID);
    delete db.households[DEMO_HOUSEHOLD_ID];
    db.people = keep(db.people);
    db.memories = keep(db.memories);
    db.calls = keep(db.calls);
  }
  if (!db.households[DEMO_HOUSEHOLD_ID]) {
    db.demoVersion = DEMO_VERSION;
    const seed = demoSeed();
    db.households[DEMO_HOUSEHOLD_ID] = seed.household;
    db.people.push(...seed.people);
    db.memories.push(...seed.memories);
    db.calls.push(...seed.calls);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(db));
    } catch {
      /* storage full or blocked: the demo still works in memory */
    }
  }
  return db;
}

class LocalStore implements Store {
  readonly kind = 'local' as const;
  private chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('anchor-store') : null;

  private read(): LocalDb {
    return ensureDemo(loadLocal());
  }
  private write(db: LocalDb, householdId: string) {
    localStorage.setItem(LS_KEY, JSON.stringify(db));
    this.notify(householdId);
  }

  async getHousehold(id: string) {
    return this.read().households[id] ?? null;
  }
  async createHousehold(elderName: string) {
    const db = this.read();
    const h: Household = { id: newHouseholdCode(), elderName, settings: { ...DEFAULT_SETTINGS } };
    db.households[h.id] = h;
    this.write(db, h.id);
    return h;
  }
  async updateHousehold(h: Household) {
    const db = this.read();
    db.households[h.id] = h;
    this.write(db, h.id);
  }
  async listPeople(householdId: string) {
    return this.read()
      .people.filter((p) => p.householdId === householdId)
      .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  }
  async upsertPerson(p: Person) {
    const db = this.read();
    const i = db.people.findIndex((x) => x.id === p.id);
    if (i >= 0) db.people[i] = p;
    else db.people.push(p);
    this.write(db, p.householdId);
  }
  async deletePerson(householdId: string, id: string) {
    const db = this.read();
    db.people = db.people.filter((p) => p.id !== id);
    this.write(db, householdId);
  }
  async listCalls(householdId: string, limit = 50) {
    return this.read()
      .calls.filter((c) => c.householdId === householdId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit);
  }
  async saveCall(c: CallRecord) {
    const db = this.read();
    const i = db.calls.findIndex((x) => x.id === c.id);
    if (i >= 0) db.calls[i] = c;
    else db.calls.push(c);
    this.write(db, c.householdId);
  }
  async listMemories(householdId: string, personId?: string) {
    return this.read()
      .memories.filter((m) => m.householdId === householdId && (!personId || m.personId === personId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async addMemory(m: Memory) {
    const db = this.read();
    db.memories.push(m);
    this.write(db, m.householdId);
  }
  subscribe(householdId: string, cb: () => void) {
    const onMsg = (e: MessageEvent) => {
      if (e.data === householdId) cb();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) cb();
    };
    this.chan?.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    const local = (e: Event) => {
      if ((e as CustomEvent).detail === householdId) cb();
    };
    window.addEventListener('anchor-store', local);
    return () => {
      this.chan?.removeEventListener('message', onMsg);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('anchor-store', local);
    };
  }
  notify(householdId: string) {
    this.chan?.postMessage(householdId);
    window.dispatchEvent(new CustomEvent('anchor-store', { detail: householdId }));
  }
}

/* --------------------------------------------------------------- supabase */

type Row = Record<string, unknown>;

const toPerson = (r: Row): Person => ({
  id: r.id as string,
  householdId: r.household_id as string,
  name: r.name as string,
  relation: (r.relation as string) ?? '',
  phone: (r.phone as string) ?? '',
  photo: (r.photo as string) ?? '',
  about: (r.about as string) ?? '',
  talkingPoints: (r.talking_points as string[]) ?? [],
  color: (r.color as string) ?? undefined,
  sort: (r.sort as number) ?? 0,
});
const fromPerson = (p: Person): Row => ({
  id: p.id,
  household_id: p.householdId,
  name: p.name,
  relation: p.relation,
  phone: p.phone ?? '',
  photo: p.photo ?? '',
  about: p.about ?? '',
  talking_points: p.talkingPoints,
  color: p.color ?? null,
  sort: p.sort ?? 0,
});
const toCall = (r: Row): CallRecord => ({
  id: r.id as string,
  householdId: r.household_id as string,
  personId: r.person_id as string,
  direction: r.direction as CallRecord['direction'],
  kind: r.kind as CallRecord['kind'],
  startedAt: r.started_at as string,
  endedAt: (r.ended_at as string) ?? undefined,
  answered: !!r.answered,
  transcript: (r.transcript as CallRecord['transcript']) ?? [],
  summary: (r.summary as string) ?? undefined,
  helps: (r.helps as number) ?? 0,
});
const fromCall = (c: CallRecord): Row => ({
  id: c.id,
  household_id: c.householdId,
  person_id: c.personId,
  direction: c.direction,
  kind: c.kind,
  started_at: c.startedAt,
  ended_at: c.endedAt ?? null,
  answered: c.answered,
  transcript: c.transcript,
  summary: c.summary ?? null,
  helps: c.helps,
});

class SupabaseStore implements Store {
  readonly kind = 'supabase' as const;
  private clients = new Map<string, SupabaseClient>();
  private channels = new Map<string, ReturnType<SupabaseClient['channel']>>();
  private listeners = new Map<string, Set<() => void>>();

  constructor(
    private url: string,
    private key: string,
  ) {}

  /** One client per household: the household code travels as a header and row-level security only shows that household's rows. */
  client(householdId: string): SupabaseClient {
    let c = this.clients.get(householdId);
    if (!c) {
      c = createClient(this.url, this.key, {
        auth: { persistSession: false },
        global: { headers: { 'x-household': householdId } },
      });
      this.clients.set(householdId, c);
    }
    return c;
  }

  async getHousehold(id: string) {
    const { data, error } = await this.client(id).from('households').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      id: data.id,
      elderName: data.elder_name,
      settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
    } as Household;
  }
  async createHousehold(elderName: string) {
    const h: Household = { id: newHouseholdCode(), elderName, settings: { ...DEFAULT_SETTINGS } };
    const { error } = await this.client(h.id)
      .from('households')
      .insert({ id: h.id, elder_name: elderName, settings: h.settings });
    if (error) throw error;
    return h;
  }
  async updateHousehold(h: Household) {
    const { error } = await this.client(h.id)
      .from('households')
      .update({ elder_name: h.elderName, settings: h.settings })
      .eq('id', h.id);
    if (error) throw error;
    this.notify(h.id);
  }
  async listPeople(householdId: string) {
    const { data, error } = await this.client(householdId)
      .from('people')
      .select('*')
      .eq('household_id', householdId)
      .order('sort');
    if (error) throw error;
    return (data ?? []).map(toPerson);
  }
  async upsertPerson(p: Person) {
    const { error } = await this.client(p.householdId).from('people').upsert(fromPerson(p));
    if (error) throw error;
    this.notify(p.householdId);
  }
  async deletePerson(householdId: string, id: string) {
    const { error } = await this.client(householdId).from('people').delete().eq('id', id);
    if (error) throw error;
    this.notify(householdId);
  }
  async listCalls(householdId: string, limit = 50) {
    const { data, error } = await this.client(householdId)
      .from('calls')
      .select('*')
      .eq('household_id', householdId)
      .order('started_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map(toCall);
  }
  async saveCall(c: CallRecord) {
    const { error } = await this.client(c.householdId).from('calls').upsert(fromCall(c));
    if (error) throw error;
    this.notify(c.householdId);
  }
  async listMemories(householdId: string, personId?: string) {
    let q = this.client(householdId).from('memories').select('*').eq('household_id', householdId);
    if (personId) q = q.eq('person_id', personId);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    return (data ?? []).map((r: Row) => ({
      id: r.id as string,
      householdId: r.household_id as string,
      personId: r.person_id as string,
      text: r.text as string,
      createdAt: r.created_at as string,
    }));
  }
  async addMemory(m: Memory) {
    const { error } = await this.client(m.householdId).from('memories').insert({
      id: m.id,
      household_id: m.householdId,
      person_id: m.personId,
      text: m.text,
      created_at: m.createdAt,
    });
    if (error) throw error;
    this.notify(m.householdId);
  }

  private channel(householdId: string) {
    let ch = this.channels.get(householdId);
    if (!ch) {
      ch = this.client(householdId).channel(`sync-${householdId}`, { config: { broadcast: { self: false } } });
      ch.on('broadcast', { event: 'changed' }, () => {
        this.listeners.get(householdId)?.forEach((cb) => cb());
      }).subscribe();
      this.channels.set(householdId, ch);
    }
    return ch;
  }
  subscribe(householdId: string, cb: () => void) {
    this.channel(householdId);
    let set = this.listeners.get(householdId);
    if (!set) this.listeners.set(householdId, (set = new Set()));
    set.add(cb);
    return () => {
      set!.delete(cb);
    };
  }
  notify(householdId: string) {
    this.channel(householdId).send({ type: 'broadcast', event: 'changed', payload: {} });
    this.listeners.get(householdId)?.forEach((cb) => cb());
  }
}

/* ----------------------------------------------------------------- select */

const SB_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const localStore: Store = new LocalStore();
export const cloudStore: Store | null = SB_URL && SB_KEY ? new SupabaseStore(SB_URL, SB_KEY) : null;

/** The demo household always lives in this browser; real households use the cloud when it is set up. */
export function storeFor(householdId: string): Store {
  if (householdId === DEMO_HOUSEHOLD_ID || !cloudStore) return localStore;
  return cloudStore;
}

export function supabaseFor(householdId: string): SupabaseClient | null {
  if (householdId === DEMO_HOUSEHOLD_ID || !cloudStore) return null;
  return (cloudStore as SupabaseStore).client(householdId);
}

export const hasCloud = !!cloudStore;
