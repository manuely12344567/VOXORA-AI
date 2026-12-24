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
  extension?: string;
  role?: string;
  sha256?: string | null;
}

export interface ModelManifestRecord {
  id: string;
  name: string;
  category: string;
  architecture: string;
  engine: string;
  modelVersion: string;
  minimumEngineVersion: string | null;
  maximumEngineVersion: string | null;
  path: string;
  files: ModelFileInfo[];
  requiredFiles: string[];
  optionalFiles: string[];
  totalBytes: number;
  duplicateFiles: string[][];
  license: string;
  validationStatus: string;
  loadStatus: string;
}

export interface ModelInspection {
  id?: string;
  name?: string;
  engine: string;
  architecture?: string;
  category: 'ASR' | 'Translation' | 'TTS' | 'Voice Cloning' | 'VAD' | 'Other' | string;
  path: string;
  modelVersion?: string;
  minimumEngineVersion?: string | null;
  maximumEngineVersion?: string | null;
  license?: string;
  manifest?: ModelManifestRecord | null;
  requiredFiles?: string[];
  optionalFiles?: string[];
  duplicateFiles?: string[][];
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

export interface ModelMemorySnapshot {
  totalBytes: number;
  availableBytes: number;
  loadedModels?: Array<{ engine: string; path: string }>;
}

export interface ModelDubbingFileResult {
  status: 'completed';
  transcription: ModelTranscription;
  translation: ModelTranslation;
  speech: ModelSpeechSynthesis;
  timingsMs: { asr: number; translation: number; tts: number; total: number; chunkCount: number };
}

export interface ModelDiagnosticJournal {
  path: string;
  entries: string;
  lineCount: number;
  temporary: boolean;
}

export interface ModelTranslation {
  status: 'usable';
  engine: string;
  path: string;
  sourceText: string;
  translatedText: string;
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
  architecture?: string;
  modelVersion?: string;
  minimumEngineVersion?: string | null;
  maximumEngineVersion?: string | null;
  license?: string;
  manifest?: ModelManifestRecord | null;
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
