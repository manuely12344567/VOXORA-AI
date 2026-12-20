import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ReceiverHealth } from './types';

export interface MixerResult {
  ok: boolean;
  applied: boolean;
  mixer: { originalVolume: number; originalMuted: boolean };
}

export async function getReceiverHealth(): Promise<ReceiverHealth> {
  if (isTauri()) return invoke<ReceiverHealth>('receiver_health');
  const response = await fetch('/api/health', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Récepteur local : HTTP ${response.status}`);
  return response.json() as Promise<ReceiverHealth>;
}

export async function setOriginalMix(originalVolume: number, originalMuted: boolean): Promise<MixerResult> {
  if (isTauri()) return invoke<MixerResult>('set_original_mix', { originalVolume, originalMuted });
  const response = await fetch('/api/mixer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalVolume, originalMuted }),
  });
  const result = await response.json() as MixerResult & { error?: string };
  if (!response.ok) throw new Error(result.error || `Récepteur local : HTTP ${response.status}`);
  return result;
}
