import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle, Boxes, CheckCircle2, ChevronDown, Cpu, FileCheck2, FolderOpen,
  HardDrive, Languages, LoaderCircle, MapPin, Mic2, Play, Power, RefreshCw, ShieldAlert,
  Trash2, Unplug, Volume2,
} from 'lucide-react';
import { EmptyState, PageHeading, SectionCard } from '../components/Primitives';
import type { ManagedModel, ModelSpeechSynthesis, ModelTranscription } from '../lib/types';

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

function wavObjectUrl(encoded: string): string {
  const decoded = atob(encoded);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' }));
}

export function ModelsPage({
  models, onImport, onVerify, onLoad, onUnload, onTranscribe, onSynthesize, onRemove,
}: {
  models: ManagedModel[];
  onImport: (path: string) => Promise<void>;
  onVerify: (model: ManagedModel) => Promise<void>;
  onLoad: (model: ManagedModel) => Promise<void>;
  onUnload: () => Promise<void>;
  onTranscribe: (audioPath: string) => Promise<ModelTranscription>;
  onSynthesize: (text: string) => Promise<ModelSpeechSynthesis>;
  onRemove: (model: ManagedModel) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [transcription, setTranscription] = useState<ModelTranscription | null>(null);
  const [speechText, setSpeechText] = useState('Bonjour. Ceci est un essai de synthèse vocale française avec Piper.');
  const [speechAudio, setSpeechAudio] = useState<{ url: string; result: ModelSpeechSynthesis; modelId: string } | null>(null);
  const desktop = isTauri();
  const loadedModel = models.find((model) => model.loaded);

  useEffect(() => {
    const url = speechAudio?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [speechAudio?.url]);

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
      const selected = await open({ directory: true, multiple: false, title: 'Choisir le dossier complet du modèle local' });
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
        setMessage(result.text.trim()
          ? { kind: 'success', text: 'Transcription terminée. Le texte et les segments sont affichés ci-dessous.' }
          : { kind: 'info', text: 'Le moteur a traité l’audio, mais n’a détecté aucun texte. Vérifie le fichier ou essaie un extrait avec de la parole claire.' });
      });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'La transcription de test a échoué.' });
    }
  };

  const synthesize = (modelId: string) => run(`synthesize:${modelId}`, async () => {
    setSpeechAudio(null);
    const result = await onSynthesize(speechText);
    const url = wavObjectUrl(result.wavBase64);
    setSpeechAudio({ url, result, modelId });
    setMessage({ kind: 'success', text: `Synthèse Piper terminée : ${result.duration.toFixed(1).replace('.', ',')} s d’audio WAV généré localement.` });
  });

  const audioResult = speechAudio ? models.find((model) => model.id === speechAudio.modelId) : undefined;

  return <>
    <PageHeading eyebrow="RESSOURCES LOCALES" title="Bibliothèque IA" description="Ajoutez un dossier local, vérifiez ses composants, puis chargez le moteur adapté à sa catégorie. Aucun poids n’est téléchargé automatiquement." action={<button className="button button-primary" onClick={() => void chooseModelFolder()} disabled={!desktop || busy !== null}><FolderOpen size={16} /> Sélectionner un dossier</button>} />

    <section className="model-library-banner"><div className="model-library-symbol"><Boxes size={22} /></div><div><strong>Le statut « chargé » exige l’initialisation du moteur.</strong><p>Faster-Whisper sert à tester une transcription; Piper produit un fichier audio local distinct, avec lecteur intégré. Aucun audio généré n’est renvoyé vers le canal de capture.</p></div><span className="metadata-only-badge">ASR · TTS</span></section>
    {!desktop ? <div className="model-runtime-alert"><ShieldAlert size={17} /><span>Les commandes natives et l’inférence ne sont pas disponibles dans l’aperçu navigateur. Utilise le shell Tauri Windows.</span></div> : null}
    {message ? <div className={`import-message ${message.kind}`} role="status"><AlertTriangle size={16} />{message.text}<button aria-label="Fermer le message" onClick={() => setMessage(null)}>×</button></div> : null}

    {transcription ? <SectionCard title="Transcription du test audio" subtitle={`${transcription.language} · ${transcription.duration.toFixed(1).replace('.', ',')} s audio · confiance langue ${(transcription.languageProbability * 100).toFixed(0)} %`}>
      <div className="transcription-result"><strong>{transcription.text || 'Aucun texte détecté dans cet audio.'}</strong>{transcription.segments.map((segment, index) => <p key={`${segment.start}-${index}`}><time>{segment.start.toFixed(2)}–{segment.end.toFixed(2)} s</time>{segment.text}</p>)}</div>
    </SectionCard> : null}

    {speechAudio && audioResult ? <SectionCard title="Écouter la synthèse française" subtitle={`${audioResult.name} · ${speechAudio.result.sampleRate.toLocaleString('fr-FR')} Hz · ${speechAudio.result.duration.toFixed(1).replace('.', ',')} s`}>
      <div className="speech-test-result"><p>{speechAudio.result.text}</p><audio controls preload="metadata" src={speechAudio.url}>Lecture audio non prise en charge par ce navigateur.</audio><small>WAV généré localement. Ce retour vocal reste séparé de l’audio source et n’est pas envoyé au récepteur.</small></div>
    </SectionCard> : null}

    <SectionCard title="Modèles locaux" subtitle={`${models.length} dossier${models.length === 1 ? '' : 's'} référencé${models.length === 1 ? '' : 's'}`}>
      {models.length === 0 ? <EmptyState title="Aucun modèle local ajouté" description="Sélectionne le dossier complet d’un modèle Faster-Whisper ou Piper. VOXORA conserve le chemin sans copier les poids." /> : (
        <div className="managed-model-list">
          {models.map((model) => {
            const active = model.loaded;
            const tts = model.category === 'TTS' || model.engine === 'piper';
            const canLoad = model.status === 'ready_to_load' || model.status === 'error_loading';
            const TaskIcon = tts ? Volume2 : model.category === 'ASR' ? Mic2 : Languages;
            return <article className={`managed-model-card ${active ? 'model-is-loaded' : ''}`} key={model.id}>
              <div className="managed-model-heading">
                <span className="managed-model-icon"><TaskIcon size={19} /></span>
                <div className="managed-model-title"><strong>{model.name}</strong><span>{model.category} · {model.engine}</span></div>
                <span className={`model-state-pill state-${model.status}`}><i />{STATUS_LABEL[model.status]}</span>
              </div>
              <div className="managed-model-meta">
                <span><HardDrive size={14} />{formatBytes(model.totalBytes)}</span>
                <span><MapPin size={14} /><code title={model.path}>{model.path}</code></span>
                <span><Cpu size={14} />{tts ? 'CPU · ONNX Runtime' : 'CPU · int8 · 1 worker'}</span>
              </div>

              {model.errors.length > 0 ? <ul className="model-findings errors">{model.errors.map((error) => <li key={error}><AlertTriangle size={13} />{error}</li>)}</ul> : null}
              {model.missingFiles.length > 0 ? <ul className="model-findings errors">{model.missingFiles.map((file) => <li key={file}><Unplug size={13} />Fichier requis absent : <code>{file}</code></li>)}</ul> : null}
              {model.warnings.map((warning) => <div className="model-finding-warning" key={warning}><AlertTriangle size={13} />{warning}</div>)}

              <details className="detected-files-details">
                <summary><FileCheck2 size={14} />{model.files.length} fichier{model.files.length === 1 ? '' : 's'} détecté{model.files.length === 1 ? '' : 's'} <ChevronDown size={14} /></summary>
                <div className="detected-file-list">{model.files.map((file) => <div className="detected-file" key={file.path}><span className={file.readable ? 'file-ok' : 'file-error'}>{file.readable ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}</span><code>{file.path}</code><small>{formatBytes(file.size)}</small></div>)}</div>
              </details>

              {active && tts ? <div className="piper-test-form"><label htmlFor={`piper-text-${model.id}`}>Texte de test en français</label><textarea id={`piper-text-${model.id}`} rows={3} maxLength={1000} value={speechText} onChange={(event) => setSpeechText(event.currentTarget.value)} placeholder="Écris une phrase courte à faire prononcer…"/><div><small>{speechText.length}/1000 caractères · sortie locale séparée</small><button className="button button-primary button-small" onClick={() => void synthesize(model.id)} disabled={!desktop || busy !== null || !speechText.trim()}>{busy === `synthesize:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <Volume2 size={14} />}Générer et écouter</button></div></div> : null}

              <div className="managed-model-actions">
                <button className="button button-outline button-small" onClick={() => void run(`verify:${model.id}`, () => onVerify(model))} disabled={!desktop || busy !== null}>
                  {busy === `verify:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}Vérifier
                </button>
                {active ? <>
                  {!tts ? <button className="button button-outline button-small" onClick={() => void chooseAudio()} disabled={!desktop || busy !== null}><Play size={14} />Tester une transcription</button> : null}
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

    <div className="manifest-help"><AlertTriangle size={16} /><div><strong>Moteurs intégrés à cette étape : Faster-Whisper et Piper</strong><span>Piper attend un fichier ONNX et son sidecar JSON. OPUS-MT/Transformers et Silero VAD ne sont pas encore intégrés. Le téléchargement et le répertoire central restent à venir.</span></div></div>
  </>;
}
