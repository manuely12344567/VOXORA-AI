import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ReceiverHealth } from './types';

export async function getReceiverHealth(): Promise<ReceiverHealth> {
  if (isTauri()) return invoke<ReceiverHealth>('receiver_health');
  const response = await fetch('/api/health', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Récepteur local : HTTP ${response.status}`);
  return response.json() as Promise<ReceiverHealth>;
}
