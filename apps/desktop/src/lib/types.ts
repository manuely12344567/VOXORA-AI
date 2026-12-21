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

export type ModelStatus = 'imported' | 'verifying' | 'incomplete' | 'incompatible' | 'ready_to_load' | 'loading' | 'loaded' | 'error_loading';

export interface ModelFileInfo {
  path: string;
  size: number;
  readable: boolean;
  error?: string;
}

export interface ModelInspection {
  engine: string;
  category: 'ASR' | 'Translation' | 'TTS' | 'VAD' | string;
  path: string;
  status: 'incomplete' | 'incompatible' | 'ready_to_load';
  totalBytes: number;
  files: ModelFileInfo[];
  detectedFiles: string[];
  missingFiles: string[];
  errors: string[];
  warnings: string[];
  dependencies: Record<string, boolean>;
  modelFile?: string | null;
  configFile?: string | null;
}

export interface ModelSpeechSynthesis {
  status: 'usable';
  engine: string;
  text: string;
  sampleRate: number;
  channels: number;
  duration: number;
  wavBase64: string;
}

export interface ManagedModel {
  id: string;
  name: string;
  path: string;
  engine: string;
  category: string;
  totalBytes: number;
  files: ModelFileInfo[];
  missingFiles: string[];
  status: ModelStatus;
  loaded: boolean;
  importedAt: string;
  errors: string[];
  warnings: string[];
}

export interface ModelTranscription {
  status: 'usable';
  path: string;
  language: string;
  languageProbability: number;
  duration: number;
  segments: { start: number; end: number; text: string }[];
  text: string;
}

export interface UserSettings {
  sourceLanguage: string;
  targetLanguage: string;
  audioDelayMs: number;
  originalVolume: number;
  originalMuted: boolean;
  compactMeters: boolean;
}
