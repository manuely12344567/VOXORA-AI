import { useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle, AudioLines, Boxes, CheckCircle2, ChevronDown, Cpu, FileCheck2, FolderOpen,
  HardDrive, LoaderCircle, MapPin, Play, Power, RefreshCw, ShieldAlert, Trash2, Unplug,
} from 'lucide-react';
import { EmptyState, PageHeading, SectionCard } from '../components/Primitives';
import type { ManagedModel, ModelTranscription } from '../lib/types';

const STATUS_LABEL: Record<ManagedModel['status'], string> = {
  imported: 'Importé', verifying: 'Vérification en cours', incomplete: 'Incomplet', incompatible: 'Incompatible',
  ready_to_load: 'Prêt à charger', loading: 'Chargement en cours', loaded: 'Chargé', error_loading: 'Erreur de chargement',
};

function formatBytes(value: number): string {
  if (value < 1024) return `${value} o`;
  const units = ['Ko', 'Mo', 'Go', 'To'];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index++; }
  return `${size.toFixed(size >= 100 ? 0 : 1).replace('.', ',')} ${units[index]}`;
}

export function ModelsPage({
  models, onImport, onVerify, onLoad, onUnload, onTranscribe, onRemove,
}: {
  models: ManagedModel[];
  onImport: (path: string) => Promise<void>;
  onVerify: (model: ManagedModel) => Promise<void>;
  onLoad: (model: ManagedModel) => Promise<void>;
  onUnload: () => Promise<void>;
  onTranscribe: (audioPath: string) => Promise<ModelTranscription>;
  onRemove: (model: ManagedModel) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [transcription, setTranscription] = useState<ModelTranscription | null>(null);
  const desktop = isTauri();
  const loadedModel = models.find((model) => model.loaded);

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try { await action(); }
    catch (error) { setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Opération impossible.' }); }
    finally { setBusy(null); }
  };

  const chooseModelFolder = async () => {
    if (!desktop) {
      setMessage({ kind: 'error', text: 'La sélection de dossiers est disponible dans l’application VOXORA AI installée, pas dans l’aperçu navigateur.' });
      return;
    }
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choisir le dossier complet Faster-Whisper' });
      if (typeof selected === 'string') await run('import', () => onImport(selected));
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Impossible de sélectionner ce dossier.' });
    }
  };

  const chooseAudio = async () => {
    if (!desktop) return;
    try {
      const selected = await open({
        directory: false, multiple: false, title: 'Choisir un fichier audio pour la transcription de test',
        filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'opus', 'webm'] }],
      });
      if (typeof selected !== 'string') return;
      await run('transcribe', async () => {
        setTranscription(null);
        const result = await onTranscribe(selected);
        setTranscription(result);
        setMessage({ kind: 'success', text: 'Inférence effectuée : le modèle a traité le fichier audio sélectionné.' });
      });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'La transcription de test a échoué.' });
    }
  };

  return <>
    <PageHeading eyebrow="RESSOURCES LOCALES" title="Bibliothèque IA" description="Ajoutez un dossier de modèle local, vérifiez ses fichiers, puis lancez le chargement réel du moteur. Les modèles ne sont jamais téléchargés automatiquement." action={<button className="button button-primary" onClick={() => void chooseModelFolder()} disabled={!desktop || busy !== null}><FolderOpen size={16} /> Sélectionner un dossier</button>} />

    <section className="model-library-banner"><div className="model-library-symbol"><Boxes size={22} /></div><div><strong>Vérification de structure ≠ preuve d’inférence.</strong><p>Un modèle n’est marqué « Chargé » qu’après son initialisation dans Faster-Whisper. Le test de transcription exécute réellement l’inférence sur un fichier audio choisi par vous.</p></div><span className="metadata-only-badge">CPU · INT8</span></section>
    {!desktop ? <div className="model-runtime-alert"><ShieldAlert size={17} /><span>Les commandes natives et le moteur d’inférence ne sont pas disponibles dans l’aperçu navigateur. Utilisez le shell Tauri Windows.</span></div> : null}
    {message ? <div className={`import-message ${message.kind}`} role="status"><AlertTriangle size={16} />{message.text}<button aria-label="Fermer le message" onClick={() => setMessage(null)}>×</button></div> : null}

    <SectionCard title="Modèles locaux" subtitle={`${models.length} dossier${models.length === 1 ? '' : 's'} référencé${models.length === 1 ? '' : 's'}`}>
      {models.length === 0 ? <EmptyState title="Aucun modèle local ajouté" description="Sélectionnez le dossier complet d’un modèle Faster-Whisper/CTranslate2. VOXORA conserve le chemin et n’en fait pas de copie." /> : (
        <div className="managed-model-list">
          {models.map((model) => {
            const active = model.loaded;
            const canLoad = model.status === 'ready_to_load' || model.status === 'error_loading';
            return <article className={`managed-model-card ${active ? 'model-is-loaded' : ''}`} key={model.id}>
              <div className="managed-model-heading">
                <span className="managed-model-icon"><AudioLines size={19} /></span>
                <div className="managed-model-title"><strong>{model.name}</strong><span>{model.category} · {model.engine}</span></div>
                <span className={`model-state-pill state-${model.status}`}><i />{STATUS_LABEL[model.status]}</span>
              </div>
              <div className="managed-model-meta">
                <span><HardDrive size={14} />{formatBytes(model.totalBytes)}</span>
                <span><MapPin size={14} /><code title={model.path}>{model.path}</code></span>
                <span><Cpu size={14} />CPU · int8 · 1 worker</span>
              </div>

              {model.errors.length > 0 ? <ul className="model-findings errors">{model.errors.map((error) => <li key={error}><AlertTriangle size={13} />{error}</li>)}</ul> : null}
              {model.missingFiles.length > 0 ? <ul className="model-findings errors">{model.missingFiles.map((file) => <li key={file}><Unplug size={13} />Fichier requis absent : <code>{file}</code></li>)}</ul> : null}
              {model.warnings.map((warning) => <div className="model-finding-warning" key={warning}><AlertTriangle size={13} />{warning}</div>)}

              <details className="detected-files-details">
                <summary><FileCheck2 size={14} />{model.files.length} fichier{model.files.length === 1 ? '' : 's'} détecté{model.files.length === 1 ? '' : 's'} <ChevronDown size={14} /></summary>
                <div className="detected-file-list">{model.files.map((file) => <div className="detected-file" key={file.path}><span className={file.readable ? 'file-ok' : 'file-error'}>{file.readable ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}</span><code>{file.path}</code><small>{formatBytes(file.size)}</small></div>)}</div>
              </details>

              <div className="managed-model-actions">
                <button className="button button-outline button-small" onClick={() => void run(`verify:${model.id}`, () => onVerify(model))} disabled={!desktop || busy !== null}>
                  {busy === `verify:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}Vérifier
                </button>
                {active ? <>
                  <button className="button button-outline button-small" onClick={() => void chooseAudio()} disabled={!desktop || busy !== null}><Play size={14} />Tester une transcription</button>
                  <button className="button button-danger button-small" onClick={() => void run('unload', onUnload)} disabled={busy !== null}><Power size={14} />Décharger</button>
                </> : <button className="button button-primary button-small" onClick={() => void run(`load:${model.id}`, () => onLoad(model))} disabled={!desktop || !canLoad || busy !== null || Boolean(loadedModel)} title={!canLoad ? 'Le dossier ou ses dépendances ne sont pas prêts.' : undefined}>
                  {busy === `load:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <Play size={14} />}Charger le modèle
                </button>}
                <button className="icon-button danger-hover" onClick={() => { if (window.confirm(`Retirer « ${model.name} » de la bibliothèque ? Les fichiers du dossier ne seront pas supprimés.`)) onRemove(model); }} disabled={active || busy !== null} aria-label={`Retirer ${model.name} de la bibliothèque`} title="Retirer la référence, sans supprimer les fichiers"><Trash2 size={15} /></button>
              </div>
            </article>;
          })}
        </div>
      )}
    </SectionCard>

    {transcription ? <SectionCard title="Résultat du test d’inférence" subtitle={`${transcription.language} · ${transcription.duration.toFixed(1).replace('.', ',')} s audio · confiance langue ${(transcription.languageProbability * 100).toFixed(0)} %`}>
      <div className="transcription-result"><strong>{transcription.text || 'Aucun texte détecté dans l’audio.'}</strong>{transcription.segments.map((segment, index) => <p key={`${segment.start}-${index}`}><time>{segment.start.toFixed(2)}–{segment.end.toFixed(2)} s</time>{segment.text}</p>)}</div>
    </SectionCard> : null}

    <div className="manifest-help"><AlertTriangle size={16} /><div><strong>Premier moteur pris en charge : Faster-Whisper / CTranslate2</strong><span>Le test nécessite le runtime local et un dossier compatible. Traduction, Piper TTS, VAD, téléchargement et copie vers un répertoire central ne sont pas encore intégrés.</span></div></div>
  </>;
}
