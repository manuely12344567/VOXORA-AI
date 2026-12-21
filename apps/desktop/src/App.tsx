import { useEffect, useRef, useState } from 'react';
import {
  Activity, AudioLines, Boxes, Clock3, LayoutDashboard, Radio, Settings2, SlidersHorizontal,
  Sparkles, Waves,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { DashboardPage } from './pages/DashboardPage';
import { StudioPage } from './pages/StudioPage';
import { MixerPage } from './pages/MixerPage';
import { ModelsPage } from './pages/ModelsPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatusPill } from './components/Primitives';
import { readSettings, saveSettings } from './lib/settings';
import { managedModelFromInspection, readManagedModels, saveManagedModels } from './lib/models';
import { copyModelToLibrary, inspectModelDirectory, loadModel, synthesizeModelSpeech, transcribeModelAudio, translateModelText, unloadModel } from './lib/modelRuntime';
import { setOriginalMix } from './lib/receiver';
import { useReceiverHealth } from './lib/useReceiverHealth';
import type { ManagedModel, ModelInspection, ModelSpeechSynthesis, ModelTranscription, ModelTranslation, PageId, UserSettings } from './lib/types';
import './styles.css';

const NAV_ITEMS: { id: PageId; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: LayoutDashboard },
  { id: 'studio', label: 'Studio en direct', icon: Radio },
  { id: 'mixer', label: 'Mixage audio', icon: SlidersHorizontal },
  { id: 'models', label: 'Bibliothèque IA', icon: Boxes },
  { id: 'history', label: 'Historique', icon: Clock3 },
];

const PAGE_META: Record<PageId, { title: string; crumb: string }> = {
  overview: { title: 'Vue d’ensemble', crumb: 'Tableau de bord' },
  studio: { title: 'Studio en direct', crumb: 'Session audio' },
  mixer: { title: 'Mixage audio', crumb: 'Audio' },
  models: { title: 'Bibliothèque IA', crumb: 'Ressources locales' },
  history: { title: 'Historique', crumb: 'Transcriptions' },
  settings: { title: 'Paramètres', crumb: 'Préférences' },
};

export function App() {
  const [page, setPage] = useState<PageId>('overview');
  const [settings, setSettings] = useState<UserSettings>(() => readSettings());
  const [models, setModels] = useState<ManagedModel[]>(() => readManagedModels());
  const [notice, setNotice] = useState<string | null>(null);
  const { health, error, checking } = useReceiverHealth();
  const connected = health?.connected ?? false;
  const mixTimer = useRef<number | undefined>(undefined);
  const wasConnected = useRef(false);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (connected && !wasConnected.current) {
      void setOriginalMix(settings.originalVolume, settings.originalMuted).then((result) => {
        if (!result.applied) setNotice('Niveau source synchronisé; il sera actif dès la prochaine capture.');
      }).catch(() => setNotice('Préférence source conservée localement; le pont audio est indisponible.'));
    }
    wasConnected.current = connected;
  }, [connected]);

  useEffect(() => () => {
    if (mixTimer.current !== undefined) window.clearTimeout(mixTimer.current);
  }, []);

  const updateSettings = (next: UserSettings) => {
    setSettings(next);
    try {
      saveSettings(next);
      setNotice('Préférences enregistrées sur cet appareil.');
    } catch {
      setNotice('Impossible d’enregistrer les préférences dans le stockage local.');
    }
  };

  const updateOriginalMix = (originalVolume: number, originalMuted: boolean) => {
    const next = { ...settings, originalVolume, originalMuted };
    setSettings(next);
    try { saveSettings(next); } catch { setNotice('Le niveau audio ne peut pas être mémorisé localement.'); }
    if (mixTimer.current !== undefined) window.clearTimeout(mixTimer.current);
    mixTimer.current = window.setTimeout(() => {
      void setOriginalMix(originalVolume, originalMuted).then((result) => {
        setNotice(result.applied ? 'Volume de l’audio original appliqué à l’onglet capturé.' : 'Niveau mémorisé; il sera appliqué à la prochaine capture.');
      }).catch(() => setNotice('Niveau mémorisé localement; le récepteur ne répond pas encore.'));
    }, 110);
  };

  const persistManagedModels = (next: ManagedModel[]) => {
    setModels(next);
    try { saveManagedModels(next); }
    catch { setNotice('Impossible d’enregistrer le chemin du modèle dans le stockage local.'); }
  };

  const importModel = async (path: string, adapterHint?: string, mode: 'reference' | 'copy' = 'reference', categoryHint?: string) => {
    const existing = models.find((model) => model.path.toLocaleLowerCase() === path.toLocaleLowerCase());
    if (existing && existing.engine !== 'unknown') throw new Error(`« ${existing.name} » est déjà référencé. Utilisez Vérifier pour actualiser son manifeste.`);
    let managedPath = path;
    let inspection = await inspectModelDirectory(path, adapterHint, categoryHint);
    if (mode === 'copy') {
      managedPath = await copyModelToLibrary(path, inspection.category, inspection.name || 'local-model');
      inspection = await inspectModelDirectory(managedPath, adapterHint, categoryHint);
    }
    const modelId = existing?.id || inspection.id || crypto.randomUUID();
    const model = managedModelFromInspection(modelId, inspection.name || 'Modèle local', inspection);
    const knownHashes = new Map<string, string>();
    for (const entry of models) {
      if (entry.id === existing?.id) continue;
      for (const file of entry.files) if (file.sha256) knownHashes.set(file.sha256, entry.name);
    }
    const crossModelDuplicates = inspection.files.filter((file) => file.sha256 && knownHashes.has(file.sha256));
    if (crossModelDuplicates.length) {
      model.warnings = [...model.warnings, ...crossModelDuplicates.map((file) => `Contenu identique détecté pour ${file.path} dans un autre modèle référencé (${knownHashes.get(file.sha256!)}) .`)];
    }
    persistManagedModels(existing
      ? models.map((entry) => entry.id === existing.id ? model : entry)
      : [...models, model]);
    setNotice(inspection.status === 'ready_to_load'
      ? `« ${model.name} » a été inspecté et référencé. Le chargement reste une étape distincte.`
      : `« ${model.name} » a été référencé, mais la validation indique ${inspection.status}; consulte le rapport avant tout chargement.`);
  };

  const verifyModel = async (model: ManagedModel, adapterHint?: string) => {
    persistManagedModels(models.map((entry) => entry.id === model.id ? { ...entry, status: entry.loaded ? 'loaded' : 'verifying' } : entry));
    try {
      const inspection: ModelInspection = await inspectModelDirectory(model.path, adapterHint);
      const next = models.map((entry) => entry.id === model.id ? {
        ...entry,
        engine: inspection.engine,
        architecture: inspection.architecture,
        category: inspection.category,
        modelVersion: inspection.modelVersion,
        minimumEngineVersion: inspection.minimumEngineVersion,
        maximumEngineVersion: inspection.maximumEngineVersion,
        license: inspection.license,
        manifest: inspection.manifest,
        totalBytes: inspection.totalBytes,
        files: inspection.files,
        missingFiles: inspection.missingFiles,
        status: entry.loaded ? 'loaded' as const : inspection.status,
        errors: inspection.errors,
        warnings: inspection.warnings,
      } : entry);
      persistManagedModels(next);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Échec de la vérification du dossier.';
      persistManagedModels(models.map((entry) => entry.id === model.id ? { ...entry, status: entry.loaded ? 'loaded' : 'incompatible', errors: [detail] } : entry));
      throw error;
    }
  };

  const loadManagedModel = async (model: ManagedModel) => {
    persistManagedModels(models.map((entry) => entry.id === model.id ? { ...entry, status: 'loading' } : entry));
    try {
      await loadModel(model.path, model.engine === 'unknown' ? undefined : model.engine);
      persistManagedModels(models.map((entry) => entry.id === model.id
        ? { ...entry, status: 'loaded', loaded: true, manifest: entry.manifest ? { ...entry.manifest, loadStatus: 'loaded' } : entry.manifest }
        : { ...entry, loaded: false, status: entry.status === 'loaded' ? 'ready_to_load' : entry.status, manifest: entry.manifest ? { ...entry.manifest, loadStatus: 'not_loaded' } : entry.manifest }));
      setNotice(`« ${model.name} » chargé par ${model.engine} sur CPU.`);
    } catch (error) {
      persistManagedModels(models.map((entry) => entry.id === model.id ? { ...entry, status: 'error_loading', loaded: false, manifest: entry.manifest ? { ...entry.manifest, loadStatus: 'error' } : entry.manifest, errors: [error instanceof Error ? error.message : 'Erreur de chargement inconnue.'] } : entry));
      throw error;
    }
  };

  const unloadManagedModel = async () => {
    await unloadModel();
    persistManagedModels(models.map((entry) => entry.loaded ? { ...entry, loaded: false, status: 'ready_to_load', manifest: entry.manifest ? { ...entry.manifest, loadStatus: 'not_loaded' } : entry.manifest } : entry));
    setNotice('Modèle déchargé; le processus d’inférence a libéré sa référence au modèle.');
  };

  const runModelTranscription = async (audioPath: string): Promise<ModelTranscription> => {
    try {
      const result = await transcribeModelAudio(audioPath);
      setNotice('Test réel d’inférence terminé.');
      return result;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erreur pendant la transcription.';
      persistManagedModels(models.map((entry) => entry.loaded ? { ...entry, loaded: false, status: 'error_loading', errors: [detail] } : entry));
      throw error;
    }
  };

  const runModelTranslation = async (text: string): Promise<ModelTranslation> => {
    try {
      const result = await translateModelText(text);
      setNotice('Traduction locale terminée.');
      return result;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erreur pendant la traduction.';
      persistManagedModels(models.map((entry) => entry.loaded ? { ...entry, loaded: false, status: 'error_loading', manifest: entry.manifest ? { ...entry.manifest, loadStatus: 'not_loaded' } : entry.manifest, errors: [detail] } : entry));
      throw error;
    }
  };

  const runModelSynthesis = async (text: string): Promise<ModelSpeechSynthesis> => {
    try {
      const result = await synthesizeModelSpeech(text);
      setNotice('Synthèse Piper terminée; le lecteur audio est prêt ci-dessous.');
      return result;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erreur pendant la synthèse vocale.';
      persistManagedModels(models.map((entry) => entry.loaded ? { ...entry, loaded: false, status: 'error_loading', errors: [detail] } : entry));
      throw error;
    }
  };

  const removeManagedModel = (model: ManagedModel) => {
    if (model.loaded) return;
    persistManagedModels(models.filter((entry) => entry.id !== model.id));
    setNotice('Référence retirée de la bibliothèque; les fichiers source n’ont pas été modifiés.');
  };

  const renderPage = () => {
    const shared = { health, error, checking };
    switch (page) {
      case 'overview': return <DashboardPage {...shared} modelCount={models.length} onNavigate={setPage} />;
      case 'studio': return <StudioPage {...shared} />;
      case 'mixer': return <MixerPage {...shared} volume={settings.originalVolume} muted={settings.originalMuted} onMixChange={updateOriginalMix} />;
      case 'models': return <ModelsPage models={models} onImport={importModel} onVerify={verifyModel} onLoad={loadManagedModel} onUnload={unloadManagedModel} onTranscribe={runModelTranscription} onTranslate={runModelTranslation} onSynthesize={runModelSynthesis} onRemove={removeManagedModel} />;
      case 'history': return <HistoryPage />;
      case 'settings': return <SettingsPage settings={settings} connected={connected} onChange={updateSettings} onMixChange={updateOriginalMix} />;
      default: return null;
    }
  };

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <button className="brand-lockup" onClick={() => setPage('overview')} aria-label="Retour au tableau de bord">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.4} /></span>
          <span className="brand-copy"><strong>VOXORA</strong><small>AI · LOCAL DUBBING</small></span>
        </button>

        <div className="nav-label">ESPACE DE TRAVAIL</div>
        <nav className="main-nav" aria-label="Navigation principale">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}>
              <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
              {id === 'studio' && connected ? <span className="nav-live-dot" aria-label="session active" /> : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-local-card">
          <span className="local-icon"><Waves size={17} /></span>
          <div><strong>Traitement local</strong><small>Vos médias restent sur l’appareil</small></div>
          <span className="local-check"><Sparkles size={13} /></span>
        </div>
        <button className={`nav-item settings-link ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}>
          <Settings2 size={18} strokeWidth={1.9} /><span>Paramètres</span>
        </button>
        <div className="sidebar-footer"><span className="version-dot" />Prototype transport <span>v0.1</span></div>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div className="breadcrumbs"><span>VOXORA AI</span><span className="crumb-separator">/</span><strong>{PAGE_META[page].crumb}</strong></div>
          <div className="topbar-right">
            <span className="build-tag"><Activity size={13} /> PHASE 01 · TRANSPORT</span>
            <StatusPill connected={connected} label={checking && !health ? 'Vérification du pont…' : undefined} />
            <button className="top-icon-button" onClick={() => setPage('settings')} aria-label="Ouvrir les paramètres"><Settings2 size={17} /></button>
            <span className="user-avatar" aria-label="Profil local">V</span>
          </div>
        </header>

        <div className="page-content" key={page}>
          {renderPage()}
        </div>
        <footer className="workspace-footer"><span>VOXORA AI <b>·</b> moteur local prioritaire</span><span><span className="footer-dot" /> Aucune donnée audio enregistrée par le pont de test</span></footer>
      </main>
      {notice ? <div className="toast" role="status"><span className="toast-check">✓</span>{notice}</div> : null}
    </div>
  );
}
