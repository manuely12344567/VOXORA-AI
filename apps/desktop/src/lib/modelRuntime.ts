import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ModelInspection, ModelSpeechSynthesis, ModelTranscription } from './types';

function assertDesktop(): void {
  if (!isTauri()) throw new Error('La gestion des dossiers et l’inférence nécessitent le shell VOXORA AI installé.');
}

export async function inspectModelDirectory(path: string): Promise<ModelInspection> {
  assertDesktop();
  return invoke<ModelInspection>('inspect_model_directory', { path });
}

export async function loadModel(path: string): Promise<{ status: 'loaded'; path: string; engine: string; device: string; computeType?: string }> {
  assertDesktop();
  return invoke('load_model', { path });
}

export async function unloadModel(): Promise<{ status: 'unloaded'; alreadyUnloaded: boolean }> {
  assertDesktop();
  return invoke('unload_model');
}

export async function transcribeModelAudio(audioPath: string, language?: string): Promise<ModelTranscription> {
  assertDesktop();
  return invoke<ModelTranscription>('transcribe_model_audio', { audioPath, language: language || null });
}

export async function synthesizeModelSpeech(text: string): Promise<ModelSpeechSynthesis> {
  assertDesktop();
  return invoke<ModelSpeechSynthesis>('synthesize_model_speech', { text });
}
