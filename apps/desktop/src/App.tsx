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
import { readStoredModels } from './lib/models';
import { setOriginalMix } from './lib/receiver';
import { useReceiverHealth } from './lib/useReceiverHealth';
import type { ModelManifest, PageId, StoredModel, UserSettings } from './lib/types';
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
  const [models, setModels] = useState<StoredModel[]>(() => readStoredModels());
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

  const addModel = (manifest: ModelManifest, manifestFile: string) => {
    if (models.some((entry) => entry.manifest.id === manifest.id)) throw new Error('Un modèle avec cet identifiant est déjà importé.');
    const next = [...models, { manifest, manifestFile, importedAt: new Date().toISOString() }];
    setModels(next);
    try {
      localStorage.setItem('voxora.models.v1', JSON.stringify(next));
      setNotice(`Manifeste « ${manifest.name} » ajouté à la bibliothèque.`);
    } catch {
      setModels(models);
      throw new Error('Stockage local insuffisant pour conserver ce manifeste.');
    }
  };

  const removeModel = (id: string) => {
    const next = models.filter((model) => model.manifest.id !== id);
    setModels(next);
    try {
      localStorage.setItem('voxora.models.v1', JSON.stringify(next));
      setNotice('Manifeste supprimé de la bibliothèque locale.');
    } catch {
      setModels(models);
      setNotice('Impossible de mettre à jour la bibliothèque locale.');
    }
  };

  const renderPage = () => {
    const shared = { health, error, checking };
    switch (page) {
      case 'overview': return <DashboardPage {...shared} modelCount={models.length} onNavigate={setPage} />;
      case 'studio': return <StudioPage {...shared} />;
      case 'mixer': return <MixerPage {...shared} volume={settings.originalVolume} muted={settings.originalMuted} onMixChange={updateOriginalMix} />;
      case 'models': return <ModelsPage models={models} onImport={addModel} onRemove={removeModel} />;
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
