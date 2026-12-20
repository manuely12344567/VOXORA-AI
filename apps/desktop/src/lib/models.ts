import type { ModelManifest, ModelTask, StoredModel } from './types';

export const MODELS_KEY = 'voxora.models.v1';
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
