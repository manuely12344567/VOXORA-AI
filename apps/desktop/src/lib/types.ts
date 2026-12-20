export type PageId = 'overview' | 'studio' | 'mixer' | 'models' | 'history' | 'settings';

export interface ReceiverHealth {
  ok: boolean;
  connected: boolean;
  frames: number;
  missing: number;
  resampledSamples: number;
  sampleRate: number | null;
  startedAt: string | null;
  lastPacketAt: string | null;
  mixer?: { originalVolume: number; originalMuted: boolean };
}

export type ModelTask = 'transcription' | 'translation' | 'speech';

export interface ModelManifest {
  id: string;
  name: string;
  task: ModelTask;
  engine: string;
  version: string;
  license: string;
  files: string[];
}

export interface StoredModel {
  manifest: ModelManifest;
  manifestFile: string;
  importedAt: string;
}

export interface UserSettings {
  sourceLanguage: string;
  targetLanguage: string;
  audioDelayMs: number;
  originalVolume: number;
  originalMuted: boolean;
  compactMeters: boolean;
}
