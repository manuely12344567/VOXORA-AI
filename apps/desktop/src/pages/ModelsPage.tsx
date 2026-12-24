import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle, Boxes, CheckCircle2, ChevronDown, ClipboardCopy, Cpu, FileCheck2, FileText, FolderOpen,
  HardDrive, Languages, LoaderCircle, MapPin, Mic2, Play, Power, RefreshCw, ShieldAlert,
  Trash2, Unplug, Volume2,
} from 'lucide-react';
import { EmptyState, PageHeading, SectionCard } from '../components/Primitives';
import { clearModelDiagnostics, getModelMemoryStatus, readModelDiagnostics, recordModelDiagnostic } from '../lib/modelRuntime';
import { adapterHintForVerification, missingPipelineRoles } from '../lib/models';
import { readableError } from '../lib/errors';
import type { ManagedModel, ModelDiagnosticJournal, ModelDubbingFileResult, ModelMemorySnapshot, ModelSpeechSynthesis, ModelTranscription, ModelTranslation } from '../lib/types';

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
  models, onImport, onVerify, onLoad, onUnload, onTranscribe, onTranslate, onSynthesize, onPipelineTest, onRemove,
}: {
  models: ManagedModel[];
  onImport: (path: string, adapterHint?: string, mode?: 'reference' | 'copy', categoryHint?: string) => Promise<void>;
  onVerify: (model: ManagedModel, adapterHint?: string) => Promise<void>;
  onLoad: (model: ManagedModel) => Promise<void>;
  onUnload: (model: ManagedModel) => Promise<void>;
  onTranscribe: (audioPath: string) => Promise<ModelTranscription>;
  onTranslate: (text: string) => Promise<ModelTranslation>;
  onSynthesize: (text: string) => Promise<ModelSpeechSynthesis>;
  onPipelineTest: (audioPath: string) => Promise<ModelDubbingFileResult>;
  onRemove: (model: ManagedModel) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [transcription, setTranscription] = useState<ModelTranscription | null>(null);
  const [speechText, setSpeechText] = useState('Bonjour. Ceci est un essai de synthèse vocale française avec Piper.');
  const [translationText, setTranslationText] = useState('Hello, this is a local translation test.');
  const [translationResult, setTranslationResult] = useState<{ result: ModelTranslation; modelId: string } | null>(null);
  const [groupFilter, setGroupFilter] = useState('all');
  const [importGroup, setImportGroup] = useState('auto');
  const [adapterChoice, setAdapterChoice] = useState('auto');
  const [importMode, setImportMode] = useState<'reference' | 'copy'>('reference');
  const [memory, setMemory] = useState<ModelMemorySnapshot | null>(null);
  const [journalVisible, setJournalVisible] = useState(false);
  const [journal, setJournal] = useState<ModelDiagnosticJournal | null>(null);
  const [journalBusy, setJournalBusy] = useState(false);
  const [speechAudio, setSpeechAudio] = useState<{ url: string; result: ModelSpeechSynthesis; modelId: string } | null>(null);
  const [pipelineTimings, setPipelineTimings] = useState<ModelDubbingFileResult['timingsMs'] | null>(null);
  const [pipelineSelecting, setPipelineSelecting] = useState(false);
  const desktop = isTauri();
  const loadedAsr = models.some((model) => model.loaded && model.engine === 'faster-whisper');
  const loadedTranslation = models.some((model) => model.loaded && model.engine === 'transformers');
  const loadedTts = models.some((model) => model.loaded && (model.engine === 'piper-onnxruntime' || model.engine === 'piper'));
  const pipelineReady = loadedAsr && loadedTranslation && loadedTts;

  useEffect(() => {
    const url = speechAudio?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [speechAudio?.url]);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    const refresh = () => { void getModelMemoryStatus().then((value) => { if (alive) setMemory(value); }).catch(() => undefined); };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [desktop]);

  const refreshJournal = async () => {
    setJournalBusy(true);
    try { setJournal(await readModelDiagnostics()); }
    catch (error) { setMessage({ kind: 'error', text: readableError(error, 'Impossible de lire le journal temporaire.') }); }
    finally { setJournalBusy(false); }
  };

  const toggleJournal = async () => {
    const show = !journalVisible;
    setJournalVisible(show);
    if (show) await refreshJournal();
  };

  const copyJournal = async () => {
    if (!journal) return;
    try {
      await navigator.clipboard.writeText(`Journal temporaire VOXORA AI\n${journal.path}\n\n${journal.entries}`);
      setMessage({ kind: 'success', text: 'Le journal a été copié dans le presse-papiers. Vérifie son contenu avant de le partager.' });
    } catch {
      setMessage({ kind: 'error', text: 'Impossible de copier le journal. Sélectionne son texte manuellement.' });
    }
  };

  const clearJournal = async () => {
    if (!window.confirm('Effacer les événements du journal temporaire ? Cette action ne supprime aucun modèle.')) return;
    setJournalBusy(true);
    try { await clearModelDiagnostics(); await refreshJournal(); }
    catch (error) { setMessage({ kind: 'error', text: readableError(error, 'Impossible d’effacer le journal temporaire.') }); }
    finally { setJournalBusy(false); }
  };

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try { await action(); }
    catch (error) {
      const detail = readableError(error, 'Opération impossible.');
      void recordModelDiagnostic(label, detail).catch(() => undefined);
      setMessage({ kind: 'error', text: detail });
      if (journalVisible) void refreshJournal();
    }
    finally { setBusy(null); }
  };

  const chooseModelFolder = async () => {
    if (!desktop) {
      setMessage({ kind: 'error', text: 'La sélection de dossiers est disponible dans l’application VOXORA AI installée, pas dans l’aperçu navigateur.' });
      return;
    }
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choisir le dossier complet du modèle local' });
      if (typeof selected === 'string') await run('import', () => onImport(selected, adapterChoice === 'auto' ? undefined : adapterChoice, importMode, importGroup === 'auto' ? undefined : importGroup));
    } catch (error) {
      const detail = readableError(error, 'Impossible de sélectionner ce dossier.');
      void recordModelDiagnostic('model_folder_dialog', detail).catch(() => undefined);
      setMessage({ kind: 'error', text: detail });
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
      setMessage({ kind: 'error', text: readableError(error, 'La transcription de test a échoué.') });
    }
  };

  const choosePipelineAudio = async () => {
    if (!desktop) {
      setMessage({ kind: 'error', text: 'Le test de chaîne complète doit être lancé depuis l’application VOXORA AI installée.' });
      return;
    }
    const missingRoles = missingPipelineRoles(models);
    if (missingRoles.length) {
      setMessage({ kind: 'info', text: `Charge d’abord les rôles manquants : ${missingRoles.join(', ')}. Les rôles déjà chargés restent en mémoire.` });
      return;
    }

    setPipelineSelecting(true);
    let selected: string | null;
    try {
      const result = await open({
        directory: false, multiple: false, title: 'Choisir un court extrait audio pour la chaîne complète',
        filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'opus', 'webm'] }],
      });
      selected = typeof result === 'string' ? result : null;
    } catch (error) {
      const detail = readableError(error, 'Impossible d’ouvrir la sélection audio.');
      void recordModelDiagnostic('pipeline_audio_picker', detail).catch(() => undefined);
      setMessage({ kind: 'error', text: detail });
      setPipelineSelecting(false);
      return;
    }
    setPipelineSelecting(false);
    if (!selected) return;

    await run('pipeline-test', async () => {
      setTranscription(null);
      setTranslationResult(null);
      setSpeechAudio(null);
      setPipelineTimings(null);
      const result = await onPipelineTest(selected);
      const translationModel = models.find((model) => model.loaded && model.engine === 'transformers');
      const ttsModel = models.find((model) => model.loaded && (model.engine === 'piper-onnxruntime' || model.engine === 'piper'));
      setTranscription(result.transcription);
      if (translationModel) setTranslationResult({ result: result.translation, modelId: translationModel.id });
      if (ttsModel) setSpeechAudio({ url: wavObjectUrl(result.speech.wavBase64), result: result.speech, modelId: ttsModel.id });
      setPipelineTimings(result.timingsMs);
      setMessage({ kind: 'success', text: `Chaîne ASR → traduction → Piper terminée en ${(result.timingsMs.total / 1000).toFixed(1).replace('.', ',')} s (${result.timingsMs.chunkCount} segments traités en ordre). Ce test traite un fichier complet, pas encore le flux live.` });
    });
  };

  const synthesize = (modelId: string) => run(`synthesize:${modelId}`, async () => {
    setSpeechAudio(null);
    const result = await onSynthesize(speechText);
    const url = wavObjectUrl(result.wavBase64);
    setSpeechAudio({ url, result, modelId });
    setMessage({ kind: 'success', text: `Synthèse Piper terminée : ${result.duration.toFixed(1).replace('.', ',')} s d’audio WAV généré localement.` });
  });

  const translate = (modelId: string) => run(`translate:${modelId}`, async () => {
    setTranslationResult(null);
    const result = await onTranslate(translationText);
    setTranslationResult({ result, modelId });
    setMessage({ kind: 'success', text: 'Traduction exécutée localement par le modèle chargé.' });
  });

  const visibleModels = groupFilter === 'all' ? models : models.filter((model) => model.category.toLocaleLowerCase() === groupFilter.toLocaleLowerCase());
  const groupOptions = ['all', 'ASR', 'Translation', 'TTS', 'Voice Cloning', 'VAD', 'Other', 'Inconnu'];
  const allowedAdapters: Record<string, { id: string; name: string }[]> = {
    auto: [], ASR: [{ id: 'faster-whisper', name: 'Faster-Whisper / CTranslate2' }],
    Translation: [{ id: 'transformers', name: 'Transformers / MarianMT' }],
    TTS: [{ id: 'piper-onnxruntime', name: 'Piper / ONNX Runtime' }],
    'Voice Cloning': [], VAD: [], Other: [],
  };
  const adapterOptions = importGroup === 'auto'
    ? [{ id: 'auto', name: 'Détection automatique' }, ...Object.values(allowedAdapters).flat()]
    : [{ id: 'auto', name: 'Détection automatique' }, ...(allowedAdapters[importGroup] || [])];
  const audioResult = speechAudio ? models.find((model) => model.id === speechAudio.modelId) : undefined;

  return <>
    <PageHeading eyebrow="RESSOURCES LOCALES" title="Bibliothèque IA" description="Ajoutez un dossier local, vérifiez ses composants, puis chargez le moteur adapté à sa catégorie. Aucun poids n’est téléchargé automatiquement." action={<button className="button button-primary" onClick={() => void chooseModelFolder()} disabled={!desktop || busy !== null}>{busy === 'import' ? <LoaderCircle className="spin" size={16} /> : <FolderOpen size={16} />}{busy === 'import' ? 'Analyse / importation…' : 'Sélectionner un dossier'}</button>} />

    <section className="model-library-banner"><div className="model-library-symbol"><Boxes size={22} /></div><div><strong>VOXORA AI Model Manager · bibliothèques séparées par groupe.</strong><p>Un inventaire générique construit un manifeste; des adaptateurs valident Faster-Whisper, MarianMT/Transformers ou Piper. Un modèle par rôle peut rester résident; les requêtes CPU s’exécutent en séquence pour éviter de lancer trois inférences simultanées.</p></div><span className="metadata-only-badge">ASR · TR · TTS</span></section>
    {!desktop ? <div className="model-runtime-alert"><ShieldAlert size={17} /><span>Les commandes natives et l’inférence ne sont pas disponibles dans l’aperçu navigateur. Utilise le shell Tauri Windows.</span></div> : null}
    {message ? <div className={`import-message ${message.kind}`} role="status"><AlertTriangle size={16} />{message.text}<button aria-label="Fermer le message" onClick={() => setMessage(null)}>×</button></div> : null}

    <div className="model-manager-toolbar">
      <label>Groupe affiché<select value={groupFilter} onChange={(event) => setGroupFilter(event.currentTarget.value)}>{groupOptions.map((group) => <option key={group} value={group}>{group === 'all' ? 'Tous les groupes' : group}</option>)}</select></label>
      <label>Groupe à importer<select value={importGroup} onChange={(event) => { setImportGroup(event.currentTarget.value); setAdapterChoice('auto'); }}>{['auto', 'ASR', 'Translation', 'TTS', 'Voice Cloning', 'VAD', 'Other'].map((group) => <option key={group} value={group}>{group === 'auto' ? 'Détection automatique' : group}</option>)}</select></label>
      <label>Moteur / architecture<select value={adapterChoice} onChange={(event) => setAdapterChoice(event.currentTarget.value)}>{adapterOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
      <label>Mode d’importation<select value={importMode} onChange={(event) => setImportMode(event.currentTarget.value as 'reference' | 'copy')}><option value="reference">Référencer le dossier existant</option><option value="copy">Copier dans VOXORA-MODELS</option></select></label>
      <small>Le choix d’un moteur impose ses règles; un dossier non reconnu reste incompatible. {memory ? `RAM disponible ${formatBytes(memory.availableBytes)} / ${formatBytes(memory.totalBytes)}.` : ''}</small>
    </div>

    <div className="model-journal-tools">
      <button className="button button-outline button-small" onClick={() => void toggleJournal()} disabled={!desktop || journalBusy}><FileText size={14} />{journalVisible ? 'Masquer le journal temporaire' : 'Afficher le journal temporaire'}</button>
      {journalVisible ? <>
        <button className="button button-outline button-small" onClick={() => void refreshJournal()} disabled={journalBusy}><RefreshCw className={journalBusy ? 'spin' : ''} size={14} />Actualiser</button>
        <button className="button button-outline button-small" onClick={() => void copyJournal()} disabled={!journal?.entries}><ClipboardCopy size={14} />Copier</button>
        <button className="button button-danger button-small" onClick={() => void clearJournal()} disabled={journalBusy}><Trash2 size={14} />Effacer</button>
      </> : null}
    </div>
    {journalVisible ? <section className="model-diagnostic-journal" aria-label="Journal temporaire de diagnostic">
      <div><strong>Journal temporaire de diagnostic</strong><small>{journal?.lineCount || 0} événements · rotation à 2 Mio · aucun texte traduit/synthétisé ni audio n’est journalisé</small></div>
      {journal?.path ? <code>{journal.path}</code> : null}
      <pre>{journal?.entries || 'Aucun événement journalisé pour le moment.'}</pre>
    </section> : null}

    <SectionCard title="Essai de la chaîne complète" subtitle="Traitement local séquentiel sur un court fichier audio">
      <div className="pipeline-test-stages">
        <span className={loadedAsr ? 'stage-ready' : ''}>1 · ASR {loadedAsr ? 'prêt' : 'à charger'}</span>
        <span className={loadedTranslation ? 'stage-ready' : ''}>2 · Traduction {loadedTranslation ? 'prête' : 'à charger'}</span>
        <span className={loadedTts ? 'stage-ready' : ''}>3 · Piper {loadedTts ? 'prêt' : 'à charger'}</span>
      </div>
      <p className="pipeline-test-description">Charge un modèle par rôle dans la bibliothèque, puis sélectionne un extrait. VOXORA exécutera Whisper → MarianMT → Piper dans cet ordre, en gardant les modèles résidents et en transmettant les segments l’un après l’autre. Cet essai traite le fichier complet; il ne constitue pas encore le doublage YouTube en direct.</p>
      {memory && memory.availableBytes < 1200 * 1024 * 1024 ? <div className="model-runtime-alert"><AlertTriangle size={16} /><span>Il reste seulement {formatBytes(memory.availableBytes)} de RAM disponible. Le test peut être lent ou manquer de mémoire; ferme les applications non essentielles avant de continuer.</span></div> : null}
      <button className="button button-primary" onClick={() => void choosePipelineAudio()} disabled={!desktop || busy !== null || pipelineSelecting} title={!pipelineReady ? 'Au clic, VOXORA indiquera les rôles qu’il reste à charger.' : undefined}>
        {pipelineSelecting || busy === 'pipeline-test' ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}{pipelineSelecting ? 'Sélection du fichier audio…' : busy === 'pipeline-test' ? 'Traitement séquentiel…' : 'Tester ASR → traduction → Piper'}
      </button>
      {pipelineTimings ? <div className="pipeline-test-timings"><strong>Durée totale : {(pipelineTimings.total / 1000).toFixed(2).replace('.', ',')} s</strong><span>{pipelineTimings.chunkCount} segments · ASR {(pipelineTimings.asr / 1000).toFixed(2).replace('.', ',')} s · Traduction {(pipelineTimings.translation / 1000).toFixed(2).replace('.', ',')} s · Piper {(pipelineTimings.tts / 1000).toFixed(2).replace('.', ',')} s</span></div> : null}
    </SectionCard>

    {transcription ? <SectionCard title="Transcription du test audio" subtitle={`${transcription.language} · ${transcription.duration.toFixed(1).replace('.', ',')} s audio · confiance langue ${(transcription.languageProbability * 100).toFixed(0)} %`}>
      <div className="transcription-result"><strong>{transcription.text || 'Aucun texte détecté dans cet audio.'}</strong>{transcription.segments.map((segment, index) => <p key={`${segment.start}-${index}`}><time>{segment.start.toFixed(2)}–{segment.end.toFixed(2)} s</time>{segment.text}</p>)}</div>
    </SectionCard> : null}

    {translationResult ? <SectionCard title="Résultat de traduction" subtitle={`${models.find((model) => model.id === translationResult.modelId)?.name || 'Modèle local'} · Transformers / MarianMT`}>
      <div className="translation-test-result"><div><small>Texte source</small><p>{translationResult.result.sourceText}</p></div><div><small>Traduction générée localement</small><p>{translationResult.result.translatedText}</p></div></div>
    </SectionCard> : null}

    {speechAudio && audioResult ? <SectionCard title="Écouter la synthèse française" subtitle={`${audioResult.name} · ${speechAudio.result.sampleRate.toLocaleString('fr-FR')} Hz · ${speechAudio.result.duration.toFixed(1).replace('.', ',')} s`}>
      <div className="speech-test-result"><p>{speechAudio.result.text}</p><audio controls preload="metadata" src={speechAudio.url}>Lecture audio non prise en charge par ce navigateur.</audio><small>WAV généré localement. Ce retour vocal reste séparé de l’audio source et n’est pas envoyé au récepteur.</small></div>
    </SectionCard> : null}

    <SectionCard title="VOXORA AI Model Manager" subtitle={`${visibleModels.length} modèle${visibleModels.length === 1 ? '' : 's'} affiché${visibleModels.length === 1 ? '' : 's'} sur ${models.length} référencé${models.length === 1 ? '' : 's'}`}>
      {visibleModels.length === 0 ? <EmptyState title={models.length ? 'Aucun modèle dans ce groupe' : 'Aucun modèle local ajouté'} description="Choisis un groupe et sélectionne un dossier local. Les originaux restent référencés en place; le manifeste est enregistré dans la bibliothèque." /> : (
        <div className="managed-model-list">
          {visibleModels.map((model) => {
            const active = model.loaded;
            const tts = model.category === 'TTS' || model.engine === 'piper-onnxruntime' || model.engine === 'piper';
            const translation = model.category === 'Translation' || model.engine === 'transformers';
            const canLoad = model.status === 'ready_to_load' || model.status === 'error_loading';
            const roleOccupied = model.engine !== 'unknown' && models.some((entry) => entry.loaded && entry.engine === model.engine);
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
                <span><Cpu size={14} />CPU · {model.category === 'ASR' ? 'CTranslate2 int8' : model.category === 'Translation' ? 'Transformers / PyTorch' : model.category === 'TTS' ? 'ONNX Runtime' : 'moteur non identifié'}</span>
                <span>Architecture : {model.architecture || 'inconnue'} · Version : {model.modelVersion || 'inconnue'} · Licence : {model.license || 'inconnue'}</span>
              </div>

              {model.errors.length > 0 ? <ul className="model-findings errors">{model.errors.map((error) => <li key={error}><AlertTriangle size={13} />{error}</li>)}</ul> : null}
              {model.missingFiles.length > 0 ? <ul className="model-findings errors">{model.missingFiles.map((file) => <li key={file}><Unplug size={13} />Fichier requis absent : <code>{file}</code></li>)}</ul> : null}
              {model.warnings.map((warning) => <div className="model-finding-warning" key={warning}><AlertTriangle size={13} />{warning}</div>)}

              <details className="detected-files-details">
                <summary><FileCheck2 size={14} />{model.files.length} fichier{model.files.length === 1 ? '' : 's'} détecté{model.files.length === 1 ? '' : 's'} <ChevronDown size={14} /></summary>
                <div className="detected-file-list">{model.files.map((file) => <div className="detected-file" key={file.path}><span className={file.readable ? 'file-ok' : 'file-error'}>{file.readable ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}</span><code>{file.path}</code><small>{formatBytes(file.size)}{file.sha256 ? ` · SHA-256 ${file.sha256.slice(0, 12)}…` : ''}</small></div>)}</div>
              </details>

              {active && translation ? <div className="translation-test-form"><label htmlFor={`translation-text-${model.id}`}>Texte anglais à traduire vers le français</label><textarea id={`translation-text-${model.id}`} rows={3} maxLength={1000} value={translationText} onChange={(event) => setTranslationText(event.currentTarget.value)} /><div><small>{translationText.length}/1000 caractères · modèle et tokenizer chargés localement</small><button className="button button-primary button-small" onClick={() => void translate(model.id)} disabled={!desktop || busy !== null || !translationText.trim()}>{busy === `translate:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <Languages size={14} />}Traduire</button></div></div> : null}
              {active && tts ? <div className="piper-test-form"><label htmlFor={`piper-text-${model.id}`}>Texte de test en français</label><textarea id={`piper-text-${model.id}`} rows={3} maxLength={1000} value={speechText} onChange={(event) => setSpeechText(event.currentTarget.value)} placeholder="Écris une phrase courte à faire prononcer…"/><div><small>{speechText.length}/1000 caractères · sortie locale séparée</small><button className="button button-primary button-small" onClick={() => void synthesize(model.id)} disabled={!desktop || busy !== null || !speechText.trim()}>{busy === `synthesize:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <Volume2 size={14} />}Générer et écouter</button></div></div> : null}

              <div className="managed-model-actions">
                <button className="button button-outline button-small" onClick={() => void run(`verify:${model.id}`, () => onVerify(model, adapterHintForVerification(model, adapterChoice)))} disabled={!desktop || busy !== null}>
                  {busy === `verify:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}Vérifier
                </button>
                {active ? <>
                  {model.category === 'ASR' ? <button className="button button-outline button-small" onClick={() => void chooseAudio()} disabled={!desktop || busy !== null}><Play size={14} />Tester une transcription</button> : null}
                  <button className="button button-danger button-small" onClick={() => void run(`unload:${model.id}`, () => onUnload(model))} disabled={busy !== null}><Power size={14} />Décharger</button>
                </> : <button className="button button-primary button-small" onClick={() => void run(`load:${model.id}`, () => onLoad(model))} disabled={!desktop || !canLoad || busy !== null || roleOccupied} title={!canLoad ? 'Le dossier ou ses dépendances ne sont pas prêts.' : roleOccupied ? 'Un modèle de ce même moteur est déjà chargé; décharge-le avant de le remplacer.' : undefined}>
                  {busy === `load:${model.id}` ? <LoaderCircle className="spin" size={14} /> : <Play size={14} />}Charger le modèle
                </button>}
                <button className="icon-button danger-hover" onClick={() => { if (window.confirm(`Retirer « ${model.name} » de la bibliothèque ? Les fichiers du dossier ne seront pas supprimés.`)) onRemove(model); }} disabled={active || busy !== null} aria-label={`Retirer ${model.name} de la bibliothèque`} title="Retirer la référence, sans supprimer les fichiers"><Trash2 size={15} /></button>
              </div>
            </article>;
          })}
        </div>
      )}
    </SectionCard>

    <div className="manifest-help"><AlertTriangle size={16} /><div><strong>Adaptateurs intégrés : Faster-Whisper, Transformers/MarianMT et Piper/ONNX</strong><span>Un modèle par moteur (ASR, traduction, TTS) peut rester chargé indépendamment. Le worker traite les tâches l’une après l’autre sur CPU; les poids restent locaux et ne sont jamais téléchargés automatiquement.</span></div></div>
  </>;
}
