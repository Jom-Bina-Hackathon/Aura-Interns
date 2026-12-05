import { useEffect, useState } from 'react';
import { openBus } from './bus';
import { CallEngine, type CallState } from './call';

const IDLE: CallState = { phase: 'idle', kind: 'video', muted: false, cameraOff: false };

/** One call engine per mounted screen, with its own signalling connection. */
export function useCallEngine(householdId: string, selfId: string) {
  const [engine, setEngine] = useState<CallEngine | null>(null);
  const [call, setCall] = useState<CallState>(IDLE);
  const [online, setOnline] = useState<Set<string>>(new Set());
  useEffect(() => {
    const bus = openBus(householdId, selfId);
    const e = new CallEngine(bus, selfId);
    setEngine(e);
    const offState = e.subscribe(setCall);
    const offPresence = bus.onPresence((o) => setOnline(new Set(o)));
    return () => {
      offState();
      offPresence();
      e.destroy();
      bus.close();
      setEngine(null);
    };
  }, [householdId, selfId]);
  return { engine, call, online };
}
