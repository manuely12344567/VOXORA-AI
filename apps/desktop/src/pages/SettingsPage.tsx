import { Globe2, Headphones, Info, Languages, SlidersHorizontal, Volume2 } from 'lucide-react';
import { PageHeading, SectionCard } from '../components/Primitives';
import { OriginalLevelControl } from '../components/OriginalLevelControl';
import type { UserSettings } from '../lib/types';

const SOURCES = [
  { value: 'auto', label: 'Détection automatique' },
  { value: 'en', label: 'Anglais' },
  { value: 'es', label: 'Espagnol' },
  { value: 'de', label: 'Allemand' },
];
const TARGETS = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'Anglais' },
  { value: 'es', label: 'Espagnol' },
  { value: 'de', label: 'Allemand' },
  { value: 'pt', label: 'Portugais' },
];

export function SettingsPage({ settings, connected, onChange, onMixChange }: { settings: UserSettings; connected: boolean; onChange: (settings: UserSettings) => void; onMixChange: (volume: number, muted: boolean) => void }) {
  return <>
    <PageHeading eyebrow="CONFIGURATION LOCALE" title="Paramètres" description="Le niveau de l’audio de l’onglet est appliqué en direct quand l’extension est connectée. Les préférences de langue et de délai attendent les moteurs IA." />
    <div className="settings-layout">
      <div className="settings-main">
        <SectionCard title="Langues de travail" subtitle="Préférences destinées à la future chaîne ASR → traduction → TTS.">
          <div className="settings-field-row"><span className="settings-field-icon"><Globe2 size={18} /></span><div className="settings-field-copy"><strong>Langue source</strong><small>Langue parlée dans la vidéo</small></div><select value={settings.sourceLanguage} onChange={(event) => onChange({ ...settings, sourceLanguage: event.target.value })}>{SOURCES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
          <div className="settings-field-row"><span className="settings-field-icon settings-icon-blue"><Languages size={18} /></span><div className="settings-field-copy"><strong>Langue du doublage</strong><small>Langue souhaitée pour la voix générée</small></div><select value={settings.targetLanguage} onChange={(event) => onChange({ ...settings, targetLanguage: event.target.value })}>{TARGETS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
        </SectionCard>

        <SectionCard title="Niveaux audio" subtitle="Le niveau de la source agit réellement sur le retour audible de l’onglet capturé.">
          <OriginalLevelControl volume={settings.originalVolume} muted={settings.originalMuted} connected={connected} onChange={onMixChange} />
          <div className="dub-level-coming"><span className="planned-icon planned-lilac"><Volume2 size={17} /></span><div><strong>Voix du doublage</strong><small>Le réglage indépendant sera activé après l’intégration TTS et de la file de lecture.</small></div><span className="planned-state">TTS À INTÉGRER</span></div>
        </SectionCard>

        <SectionCard title="Synchronisation audio" subtitle="La valeur sera utilisée lorsque la piste TTS horodatée sera disponible.">
          <div className="settings-field-row delay-row"><span className="settings-field-icon settings-icon-lilac"><SlidersHorizontal size={18} /></span><div className="settings-field-copy"><strong>Décalage du doublage</strong><small>Référence de synchronisation préférée, de −500 à +2 000 ms</small></div><div className="delay-control"><input aria-label="Décalage audio en millisecondes" type="range" min="-500" max="2000" step="10" value={settings.audioDelayMs} onChange={(event) => onChange({ ...settings, audioDelayMs: Number(event.target.value) })} /><output>{settings.audioDelayMs > 0 ? '+' : ''}{settings.audioDelayMs} ms</output></div></div>
        </SectionCard>
      </div>
      <aside className="settings-aside">
        <div className="surface settings-save-card"><span className="settings-save-icon"><Headphones size={19} /></span><span className="eyebrow">STOCKAGE LOCAL</span><h3>Préférences sur cet appareil</h3><p>Les changements sont enregistrés dans le stockage local de l’application. Aucun compte ni service cloud n’est requis.</p><div className="settings-divider" /><div className="settings-summary"><span>Source</span><strong>{SOURCES.find((item) => item.value === settings.sourceLanguage)?.label}</strong></div><div className="settings-summary"><span>Doublage</span><strong>{TARGETS.find((item) => item.value === settings.targetLanguage)?.label}</strong></div><div className="settings-summary"><span>Audio original</span><strong>{settings.originalMuted ? 'Muet' : `${Math.round(settings.originalVolume * 100)} %`}</strong></div><div className="settings-summary"><span>Décalage futur</span><strong>{settings.audioDelayMs > 0 ? '+' : ''}{settings.audioDelayMs} ms</strong></div></div>
        <div className="settings-disclaimer"><Info size={16} /><p>Le volume règle le retour de l’onglet capturé, pas tout le volume système Windows. La voix traduite et son volume indépendant ne sont pas encore générés.</p></div>
      </aside>
    </div>
  </>;
}
