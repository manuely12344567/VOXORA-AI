import type { ManagedModel, ModelInspection, ModelManifest, ModelTask, StoredModel } from './types';

export const MODELS_KEY = 'voxora.models.v1';
export const MANAGED_MODELS_KEY = 'voxora.managed-models.v1';
const TASKS = new Set<ModelTask>(['transcription', 'translation', 'speech']);

export function parseModelManifest(value: unknown): ModelManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Le manifeste doit être un objet JSON.');
  const record = value as Record<string, unknown>;
  const required = ['id', 'name', 'task', 'engine', 'version', 'license'];
  for (const key of required) {
    if (typeof record[key] !== 'string' || !record[key].trim()) throw new Error(`Champ obligatoire absent ou invalide : ${key}.`);
  }
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(record.id as string)) throw new Error('L’identifiant doit utiliser 2 à 80 caractères minuscules, chiffres, points, tirets ou underscores.');
  if (!TASKS.has(record.task as ModelTask)) throw new Error('Tâche inconnue : choisissez transcription, translation ou speech.');
  if (!Array.isArray(record.files) || record.files.length === 0 || record.files.some((file) => typeof file !== 'string' || !file.trim() || file.startsWith('/') || file.startsWith('\\\\') || file.startsWith('//') || /^[a-z]:[\\/]/i.test(file) || file.split(/[\\/]/).includes('..'))) {
    throw new Error('Le manifeste doit contenir au moins un chemin de fichier relatif et sûr dans « files ».');
  }
  return {
    id: (record.id as string).trim(),
    name: (record.name as string).trim(),
    task: record.task as ModelTask,
    engine: (record.engine as string).trim(),
    version: (record.version as string).trim(),
    license: (record.license as string).trim(),
    files: (record.files as string[]).map((file) => file.trim()),
  };
}

export function readStoredModels(storage: Pick<Storage, 'getItem'> = localStorage): StoredModel[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(MODELS_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.flatMap((item): StoredModel[] => {
      try {
        const record = item as Record<string, unknown>;
        const manifest = parseModelManifest(record.manifest);
        if (typeof record.manifestFile !== 'string' || typeof record.importedAt !== 'string') return [];
        return [{ manifest, manifestFile: record.manifestFile, importedAt: record.importedAt }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function saveStoredModels(models: StoredModel[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(MODELS_KEY, JSON.stringify(models));
}

export function readManagedModels(storage: Pick<Storage, 'getItem'> = localStorage): ManagedModel[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(MANAGED_MODELS_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is ManagedModel => Boolean(item && typeof item === 'object'
      && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.path === 'string'
      && typeof item.engine === 'string' && typeof item.category === 'string'
      && typeof item.importedAt === 'string' && Array.isArray(item.files)
      && Array.isArray(item.missingFiles) && Array.isArray(item.errors) && Array.isArray(item.warnings)
      && ['imported', 'verifying', 'incomplete', 'incompatible', 'ready_to_load', 'loading', 'loaded', 'error_loading'].includes(item.status)))
      .map((item) => item.status === 'loaded' || item.status === 'loading' || item.loaded
      ? { ...item, status: 'imported' as const, loaded: false, manifest: item.manifest ? { ...item.manifest, loadStatus: 'not_loaded' } : item.manifest }
      : item);
  } catch {
    return [];
  }
}

export function saveManagedModels(models: ManagedModel[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(MANAGED_MODELS_KEY, JSON.stringify(models));
}

export function adapterHintForVerification(model: Pick<ManagedModel, 'engine'>, selectedAdapter: string): string | undefined {
  if (model.engine !== 'unknown') return model.engine;
  return selectedAdapter === 'auto' ? undefined : selectedAdapter;
}

export function missingPipelineRoles(models: Pick<ManagedModel, 'engine' | 'loaded'>[]): string[] {
  const engines = new Set(models.filter((model) => model.loaded).map((model) => model.engine));
  return [
    !engines.has('faster-whisper') ? 'ASR / Faster-Whisper' : '',
    !engines.has('transformers') ? 'traduction / MarianMT' : '',
    !engines.has('piper-onnxruntime') && !engines.has('piper') ? 'TTS / Piper' : '',
  ].filter(Boolean);
}

export function managedModelFromInspection(id: string, name: string, inspection: ModelInspection): ManagedModel {
  return {
    id,
    name,
    path: inspection.path,
    engine: inspection.engine,
    category: inspection.category,
    architecture: inspection.architecture,
    modelVersion: inspection.modelVersion,
    minimumEngineVersion: inspection.minimumEngineVersion,
    maximumEngineVersion: inspection.maximumEngineVersion,
    license: inspection.license,
    manifest: inspection.manifest,
    totalBytes: inspection.totalBytes,
    files: inspection.files,
    missingFiles: inspection.missingFiles,
    status: inspection.status,
    loaded: false,
    importedAt: new Date().toISOString(),
    errors: inspection.errors,
    warnings: inspection.warnings,
  };
}
