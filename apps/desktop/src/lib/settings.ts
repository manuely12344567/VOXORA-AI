import type { UserSettings } from './types';

export const SETTINGS_KEY = 'voxora.settings.v1';
export const DEFAULT_SETTINGS: UserSettings = {
  sourceLanguage: 'auto',
  targetLanguage: 'fr',
  audioDelayMs: 0,
  originalVolume: 1,
  originalMuted: false,
  compactMeters: false,
};

export function readSettings(storage: Pick<Storage, 'getItem'> = localStorage): UserSettings {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SETTINGS_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SETTINGS;
    const value = parsed as Partial<UserSettings>;
    return {
      sourceLanguage: typeof value.sourceLanguage === 'string' ? value.sourceLanguage : DEFAULT_SETTINGS.sourceLanguage,
      targetLanguage: typeof value.targetLanguage === 'string' ? value.targetLanguage : DEFAULT_SETTINGS.targetLanguage,
      audioDelayMs: Number.isFinite(value.audioDelayMs) ? Math.max(-500, Math.min(2000, Number(value.audioDelayMs))) : 0,
      originalVolume: Number.isFinite(value.originalVolume) ? Math.max(0, Math.min(1, Number(value.originalVolume))) : 1,
      originalMuted: typeof value.originalMuted === 'boolean' ? value.originalMuted : false,
      compactMeters: typeof value.compactMeters === 'boolean' ? value.compactMeters : false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: UserSettings, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
