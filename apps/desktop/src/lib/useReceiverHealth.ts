import { useEffect, useState } from 'react';
import { getReceiverHealth } from './receiver';
import type { ReceiverHealth } from './types';

export function useReceiverHealth() {
  const [health, setHealth] = useState<ReceiverHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const result = await getReceiverHealth();
        if (!active) return;
        setHealth(result);
        setError(null);
      } catch (reason) {
        if (!active) return;
        setHealth(null);
        setError(reason instanceof Error ? reason.message : 'Récepteur local indisponible.');
      } finally {
        if (active) {
          setChecking(false);
          timer = setTimeout(refresh, 2500);
        }
      }
    };
    void refresh();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  return { health, error, checking };
}
