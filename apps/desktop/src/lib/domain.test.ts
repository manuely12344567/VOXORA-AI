import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, readSettings } from './settings';
import { parseModelManifest, readStoredModels } from './models';

const memory = (value: string | null) => ({ getItem: () => value });

const manifest = {
  id: 'faster-whisper-base-en',
  name: 'Whisper Base English',
  task: 'transcription',
  engine: 'faster-whisper',
  version: '1.0.0',
  license: 'MIT',
  files: ['model.bin', 'config.json'],
};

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

describe('bibliothèque de manifestes', () => {
  it('valide les métadonnées sans prétendre charger les poids du modèle', () => {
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
