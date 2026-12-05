import { useCallback, useEffect, useState } from 'react';
import { storeFor } from './store';
import type { CallRecord, Household, Memory, Person } from '../types';

export interface HouseholdData {
  loading: boolean;
  error?: string;
  household: Household | null;
  people: Person[];
  calls: CallRecord[];
  memories: Memory[];
  reload: () => void;
}

/** Live view of one household: reloads whenever any device changes something. */
export function useHousehold(householdId: string | undefined): HouseholdData {
  const [state, setState] = useState<Omit<HouseholdData, 'reload'>>({
    loading: true,
    household: null,
    people: [],
    calls: [],
    memories: [],
  });
  const load = useCallback(async () => {
    if (!householdId) return;
    const s = storeFor(householdId);
    try {
      const [household, people, calls, memories] = await Promise.all([
        s.getHousehold(householdId),
        s.listPeople(householdId),
        s.listCalls(householdId, 40),
        s.listMemories(householdId),
      ]);
      setState({ loading: false, household, people, calls, memories });
    } catch (e) {
      setState((p) => ({ ...p, loading: false, error: String((e as Error).message ?? e) }));
    }
  }, [householdId]);
  useEffect(() => {
    if (!householdId) return;
    load();
    return storeFor(householdId).subscribe(householdId, load);
  }, [householdId, load]);
  return { ...state, reload: load };
}
