import { useState } from 'react';
import type { ReactNode } from 'react';
import { AudioLines, Check, Clipboard, Info, LockKeyhole, Radio, ShieldCheck, TimerReset, Waves } from 'lucide-react';
import { PageHeading, SectionCard, StatusPill } from '../components/Primitives';
import type { ReceiverHealth } from '../lib/types';

export function StudioPage({ health, error, checking }: { health: ReceiverHealth | null; error: string | null; checking: boolean }) {
  const [copied, setCopied] = useState(false);
  const connected = health?.connected ?? false;
  const hasFrames = (health?.frames ?? 0) > 0;
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText('ws://127.0.0.1:8765/audio');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  const lastPacket = health?.lastPacketAt ? new Date(health.lastPacketAt).toLocaleTimeString('fr-FR') : '—';

  return <>
    <PageHeading eyebrow="SESSION AUDIO" title="Studio en direct" description="Surveillez la capture navigateur et le transport local. La capture est déclenchée depuis l’extension, jamais à l’insu de l’utilisateur." action={<StatusPill connected={connected} label={checking && !health ? 'Vérification…' : undefined} />} />

    <section className={`studio-session-banner ${connected ? 'session-active' : ''}`}>
      <div className="studio-session-symbol"><AudioLines size={28} /></div>
      <div className="studio-session-main"><span className="eyebrow">ÉTAT DE CAPTURE</span><h2>{connected ? (hasFrames ? 'Flux audio reçu' : 'Extension jumelée') : 'Aucune session en cours'}</h2><p>{connected ? (hasFrames ? 'Le récepteur a reçu des trames de l’extension. Le son original est routé par le document offscreen.' : 'Le jumelage est établi; le récepteur attend la première trame audio.') : 'Ouvrez une vidéo, puis utilisez le popup VOXORA AI pour autoriser explicitement la capture de l’onglet actif.'}</p></div>
      <div className="session-live-indicator"><span className={hasFrames ? 'pulse-dot' : 'idle-dot'} />{connected ? (hasFrames ? 'TRAMES REÇUES' : 'JUMELÉ') : 'À L’ARRÊT'}</div>
    </section>

    {error ? <div className="page-alert"><Info size={17} /><div><strong>Récepteur local indisponible</strong><span>{error} Démarrez le prototype audio pour afficher l’état de session.</span></div></div> : null}

    <div className="studio-layout">
      <div className="studio-main-column">
        <SectionCard title="Transport d’entrée" subtitle="Connexion locale sécurisée par secret de jumelage" action={<span className={`live-tag ${connected ? 'live-tag-on' : ''}`}><span />{connected ? 'CONNECTÉ' : 'HORS LIGNE'}</span>}>
          <div className="connection-detail-grid">
            <div className="connection-detail"><span>RÉCEPTEUR</span><strong>VOXORA local bridge</strong><small>127.0.0.1 · port 8765</small></div>
            <div className="connection-detail"><span>CANAL AUDIO</span><strong>WebSocket · VXAU/1</strong><small>PCM signé 16 bits · mono</small></div>
            <div className="connection-detail"><span>FRÉQUENCE SOURCE</span><strong>{health?.sampleRate ? `${health.sampleRate.toLocaleString('fr-FR')} Hz` : 'En attente'}</strong><small>Sortie de l’AudioContext navigateur</small></div>
            <div className="connection-detail"><span>DERNIÈRE TRAME</span><strong>{lastPacket}</strong><small>{health?.lastPacketAt ? 'Heure locale de réception' : 'Aucune trame reçue'}</small></div>
          </div>
          <div className="endpoint-row"><div><LockKeyhole size={15} /><code>ws://127.0.0.1:8765/audio</code></div><button className="button button-outline button-small" onClick={copyAddress}>{copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? 'Copié' : 'Copier l’adresse'}</button></div>
        </SectionCard>

        <SectionCard title="Préparation du signal" subtitle="Mesures calculées à partir des paquets reçus">
          <div className="signal-stage-row">
            <div className="signal-stage"><span className="signal-stage-icon"><Waves size={18} /></span><div><strong>Source navigateur</strong><small>{health?.frames ?? 0} paquets VXAU reçus</small></div><span className="stage-check">{connected ? <Check size={15} /> : '—'}</span></div>
            <span className="stage-arrow">→</span>
            <div className="signal-stage"><span className="signal-stage-icon stage-icon-blue"><AudioLines size={18} /></span><div><strong>Resampling streaming</strong><small>{(health?.resampledSamples ?? 0).toLocaleString('fr-FR')} échantillons mono</small></div><span className="stage-check">{health?.resampledSamples ? <Check size={15} /> : '—'}</span></div>
            <span className="stage-arrow">→</span>
            <div className="signal-stage signal-stage-pending"><span className="signal-stage-icon stage-icon-muted"><Radio size={18} /></span><div><strong>Transcription locale</strong><small>Provider non intégré</small></div><span className="stage-wait">À VENIR</span></div>
          </div>
        </SectionCard>
      </div>

      <aside className="studio-side-column">
        <SectionCard title="Connecter une source" subtitle="Capture Chrome / Edge">
          <ol className="studio-instructions">
            <li><span>1</span><p><strong>Démarrez le pont de test</strong><small>Dans le dossier audio-receiver-prototype, lancez npm start.</small></p></li>
            <li><span>2</span><p><strong>Ouvrez une vidéo</strong><small>Gardez l’onglet à capturer au premier plan.</small></p></li>
            <li><span>3</span><p><strong>Autorisez la capture</strong><small>Dans le popup de l’extension, collez le secret du terminal et cliquez sur Capturer.</small></p></li>
          </ol>
          <div className="permission-note"><ShieldCheck size={16} /><span>Un clic explicite est requis. L’extension ne lit pas le contenu de la page.</span></div>
        </SectionCard>
        <SectionCard title="Mesures de session" subtitle="Valeurs du récepteur, sans estimation simulée">
          <div className="session-measures">
            <Measure label="Trames reçues" value={(health?.frames ?? 0).toLocaleString('fr-FR')} icon={<AudioLines size={15} />} />
            <Measure label="Trames manquantes" value={(health?.missing ?? 0).toLocaleString('fr-FR')} icon={<TimerReset size={15} />} warning={(health?.missing ?? 0) > 0} />
            <Measure label="Audio préparé · 16 kHz" value={`${((health?.resampledSamples ?? 0) / 16000).toFixed(1).replace('.', ',')} s`} icon={<Waves size={15} />} />
          </div>
          <div className="measurement-footnote"><Info size={13} /> La latence de bout en bout n’est pas encore mesurée.</div>
        </SectionCard>
      </aside>
    </div>
  </>;
}

function Measure({ label, value, icon, warning = false }: { label: string; value: string; icon: ReactNode; warning?: boolean }) {
  return <div className="measure-row"><span className={`measure-icon ${warning ? 'measure-warning' : ''}`}>{icon}</span><span className="measure-label">{label}</span><strong className={warning ? 'text-warning' : ''}>{value}</strong></div>;
}
