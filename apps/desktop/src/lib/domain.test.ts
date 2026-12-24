import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, readSettings } from './settings';
import { readableError } from './errors';
import { adapterHintForVerification, managedModelFromInspection, missingPipelineRoles, parseModelManifest, readManagedModels, readStoredModels } from './models';

const memory = (value: string | null) => ({ getItem: () => value });
const manifest = {
  id: 'faster-whisper-base-en', name: 'Whisper Base English', task: 'transcription',
  engine: 'faster-whisper', version: '1.0.0', license: 'MIT', files: ['model.bin', 'config.json'],
};

describe('messages d’erreur natifs', () => {
  it('préserve les erreurs rejetées comme chaînes et les messages structurés', () => {
    expect(readableError('La transcription dépasse la limite.', 'fallback')).toBe('La transcription dépasse la limite.');
    expect(readableError({ message: 'Mémoire insuffisante.' }, 'fallback')).toBe('Mémoire insuffisante.');
    expect(readableError({}, 'fallback')).toBe('fallback');
  });
});

describe('préférences locales', () => {
  it('utilise les valeurs sûres par défaut si le stockage est vide ou invalide', () => {
    expect(readSettings(memory(null))).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(memory('{invalid')).targetLanguage).toBe('fr');
  });
  it('borne le délai et le volume original, et restaure le mute', () => {
    const settings = readSettings(memory(JSON.stringify({ audioDelayMs: 5000, originalVolume: -2, originalMuted: true })));
    expect(settings.audioDelayMs).toBe(2000);
    expect(settings.originalVolume).toBe(0);
    expect(settings.originalMuted).toBe(true);
    expect(settings.targetLanguage).toBe('fr');
  });
});

describe('bibliothèque de manifestes historiques', () => {
  it('valide les champs de métadonnées sans les présenter comme un modèle exécutable', () => {
    expect(parseModelManifest(manifest)).toMatchObject({ id: manifest.id, task: 'transcription', files: manifest.files });
  });
  it('refuse les tâches inconnues, les identifiants et chemins dangereux', () => {
    expect(() => parseModelManifest({ ...manifest, task: 'unknown' })).toThrow(/Tâche inconnue/);
    expect(() => parseModelManifest({ ...manifest, id: '../escape' })).toThrow(/identifiant/);
    expect(() => parseModelManifest({ ...manifest, files: ['../outside.bin'] })).toThrow(/chemin/);
    expect(() => parseModelManifest({ ...manifest, files: ['C:\\models\\weights.bin'] })).toThrow(/chemin/);
    expect(() => parseModelManifest({ ...manifest, files: ['\\\\server\\share\\weights.bin'] })).toThrow(/chemin/);
  });
  it('ignore les entrées corrompues lors du chargement local', () => {
    const data = JSON.stringify([{ manifest, manifestFile: 'model.json', importedAt: '2026-12-20T00:00:00.000Z' }, { manifest: {} }]);
    expect(readStoredModels(memory(data))).toHaveLength(1);
  });
});

describe('gestion des dossiers locaux', () => {
  it('vérifie un modèle connu avec son propre moteur et réserve le choix manuel aux inconnus', () => {
    expect(adapterHintForVerification({ engine: 'faster-whisper' }, 'piper-onnxruntime')).toBe('faster-whisper');
    expect(adapterHintForVerification({ engine: 'unknown' }, 'piper-onnxruntime')).toBe('piper-onnxruntime');
    expect(adapterHintForVerification({ engine: 'unknown' }, 'auto')).toBeUndefined();
  });

  it('énumère précisément les rôles manquants de la chaîne complète', () => {
    expect(missingPipelineRoles([])).toEqual(['ASR / Faster-Whisper', 'traduction / MarianMT', 'TTS / Piper']);
    expect(missingPipelineRoles([
      { engine: 'faster-whisper', loaded: true },
      { engine: 'transformers', loaded: true },
      { engine: 'piper-onnxruntime', loaded: true },
    ])).toEqual([]);
  });

  const inspection = {
    engine: 'faster-whisper', category: 'ASR', path: 'D:/models/base.en', status: 'ready_to_load' as const,
    totalBytes: 1024, files: [{ path: 'model.bin', size: 1024, readable: true }], detectedFiles: ['model.bin'],
    missingFiles: [], errors: [], warnings: [], dependencies: { faster_whisper: true, ctranslate2: true },
  };
  it('enregistre le chemin externe et le résultat de l’inspection, sans dupliquer les poids', () => {
    const record = managedModelFromInspection('id-1', 'base.en', inspection);
    expect(record).toMatchObject({ path: inspection.path, totalBytes: 1024, status: 'ready_to_load', loaded: false });
  });
  it('ne restaure jamais un état chargé après redémarrage du shell', () => {
    const saved = [{ id: 'id-2', name: 'base', path: 'D:/base', engine: 'faster-whisper', category: 'ASR', totalBytes: 1, files: [], missingFiles: [], status: 'loaded', loaded: true, importedAt: 'date', errors: [], warnings: [] }];
    expect(readManagedModels(memory(JSON.stringify(saved)))[0]).toMatchObject({ status: 'imported', loaded: false });
  });
});
