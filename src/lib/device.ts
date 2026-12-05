import type { DeviceRole } from '../types';

const KEY = 'anchor.device.v1';

/** Who uses this device: the elder's phone, or a family member. Stored locally only. */
export function getRole(): DeviceRole | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as DeviceRole) : null;
  } catch {
    return null;
  }
}
export function setRole(r: DeviceRole | null) {
  if (r) localStorage.setItem(KEY, JSON.stringify(r));
  else localStorage.removeItem(KEY);
}

/** Device id used for calling: 'elder' for the elder's phone, else the family member's person id. */
export function selfIdOf(r: DeviceRole) {
  return r.kind === 'elder' ? 'elder' : r.personId;
}
