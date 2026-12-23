import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ModelDiagnosticJournal, ModelDubbingFileResult, ModelInspection, ModelMemorySnapshot, ModelSpeechSynthesis, ModelTranscription, ModelTranslation } from './types';

function assertDesktop(): void {
  if (!isTauri()) throw new Error('La gestion des dossiers et l’inférence nécessitent le shell VOXORA AI installé.');
}

export async function readModelDiagnostics(): Promise<ModelDiagnosticJournal> {
  assertDesktop();
  return invoke<ModelDiagnosticJournal>('read_model_diagnostics');
}

export async function clearModelDiagnostics(): Promise<void> {
  assertDesktop();
  await invoke('clear_model_diagnostics');
}

export async function recordModelDiagnostic(source: string, message: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('record_model_diagnostic', { source, message: message.slice(0, 4000) });
}

export async function copyModelToLibrary(path: string, category: string, name: string): Promise<string> {
  assertDesktop();
  return invoke<string>('copy_model_to_library', { path, category, name });
}

export async function getModelMemoryStatus(): Promise<ModelMemorySnapshot | null> {
  assertDesktop();
  return invoke<ModelMemorySnapshot | null>('model_memory_status');
}

export async function inspectModelDirectory(path: string, adapterHint?: string, categoryHint?: string): Promise<ModelInspection> {
  assertDesktop();
  return invoke<ModelInspection>('inspect_model_directory', { path, adapterHint: adapterHint || null, categoryHint: categoryHint || null });
}

export async function loadModel(path: string, adapterHint?: string): Promise<{ status: 'loaded'; path: string; engine: string; device: string; computeType?: string }> {
  assertDesktop();
  return invoke('load_model', { path, adapterHint: adapterHint || null });
}

export async function unloadModel(path?: string): Promise<{ status: 'unloaded'; alreadyUnloaded: boolean; loadedModels?: Array<{ engine: string; path: string }> }> {
  assertDesktop();
  return invoke('unload_model', { path: path || null });
}

export async function transcribeModelAudio(audioPath: string, language?: string): Promise<ModelTranscription> {
  assertDesktop();
  return invoke<ModelTranscription>('transcribe_model_audio', { audioPath, language: language || null });
}

export async function translateModelText(text: string): Promise<ModelTranslation> {
  assertDesktop();
  return invoke<ModelTranslation>('translate_model_text', { text });
}

export async function synthesizeModelSpeech(text: string): Promise<ModelSpeechSynthesis> {
  assertDesktop();
  return invoke<ModelSpeechSynthesis>('synthesize_model_speech', { text });
}

export async function processDubbingFile(audioPath: string, language = 'en'): Promise<ModelDubbingFileResult> {
  assertDesktop();
  return invoke<ModelDubbingFileResult>('process_dubbing_file', { audioPath, language });
}
