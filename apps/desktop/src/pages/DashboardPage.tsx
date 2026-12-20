import type { ReactNode } from 'react';
import { ArrowRight, AudioLines, Boxes, Check, CircleAlert, Clock3, Radio, ShieldCheck, Sparkles, Waves, Zap } from 'lucide-react';
import { PageHeading, SectionCard, StatusPill } from '../components/Primitives';
import type { PageId, ReceiverHealth } from '../lib/types';

interface Props {
  health: ReceiverHealth | null;
  error: string | null;
  checking: boolean;
  modelCount: number;
  onNavigate: (page: PageId) => void;
}

const number = (value: number | undefined) => (value ?? 0).toLocaleString('fr-FR');
const duration = (samples: number) => `${(samples / 16000).toFixed(1).replace('.', ',')} s`;

export function DashboardPage({ health, error, checking, modelCount, onNavigate }: Props) {
  const connected = health?.connected ?? false;
  return (
    <>
      <PageHeading
        eyebrow="VOTRE ESPACE AUDIO"
        title="Bonjour, prêt à écouter autrement ?"
        description="Suivez votre pont audio local et préparez votre première session de doublage."
        action={<div className="date-chip"><Clock3 size={15} />{new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</div>}
      />

      <section className={`hero-banner ${connected ? 'hero-connected' : ''}`}>
        <div className="hero-text">
          <span className="hero-kicker"><span className="hero-kicker-dot" /> WORKSPACE LOCAL</span>
          <h2>{connected ? 'Le pont audio est prêt.' : 'Votre studio commence ici.'}</h2>
          <p>{connected
            ? 'Une source navigateur est jumelée. Les blocs audio reçus sont contrôlés et préparés à 16 kHz.'
            : 'Démarrez le récepteur local, puis activez la capture depuis l’extension sur l’onglet vidéo.'}</p>
          <button className="button button-light" onClick={() => onNavigate('studio')}>
            {connected ? 'Voir la session' : 'Configurer une session'} <ArrowRight size={16} />
          </button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
          <div className="hero-disc"><AudioLines size={46} strokeWidth={1.5} /></div>
          <span className="hero-spark spark-a"><Sparkles size={17} /></span><span className="hero-spark spark-b"><Waves size={18} /></span>
        </div>
        <div className="hero-privacy"><ShieldCheck size={14} /> Flux audio traité sur votre appareil</div>
      </section>

      <div className="section-line-heading"><div><span className="eyebrow">SURVEILLANCE EN DIRECT</span><h2>État du système</h2></div><StatusPill connected={connected} label={checking && !health ? 'Vérification…' : undefined} /></div>
      <div className="stats-grid">
        <article className="surface stat-card">
          <div className="stat-top"><span className="stat-icon stat-blue"><Radio size={18} /></span><span className={`stat-tag ${connected ? 'tag-good' : 'tag-muted'}`}>{connected ? 'ACTIF' : 'EN ATTENTE'}</span></div>
          <div className="stat-value stat-text">{connected ? 'Connecté' : 'Déconnecté'}</div>
          <div className="stat-caption">Récepteur WebSocket local</div>
        </article>
        <article className="surface stat-card">
          <div className="stat-top"><span className="stat-icon stat-lilac"><AudioLines size={18} /></span><span className="stat-overline">PAQUETS AUDIO</span></div>
          <div className="stat-value">{number(health?.frames)}</div>
          <div className="stat-caption">Trames valides reçues</div>
        </article>
        <article className="surface stat-card">
          <div className="stat-top"><span className="stat-icon stat-amber"><CircleAlert size={18} /></span><span className="stat-overline">CONTINUITÉ</span></div>
          <div className="stat-value">{number(health?.missing)}</div>
          <div className="stat-caption">Séquences manquantes détectées</div>
        </article>
        <article className="surface stat-card">
          <div className="stat-top"><span className="stat-icon stat-green"><Zap size={18} /></span><span className="stat-overline">PRÉPARATION ASR</span></div>
          <div className="stat-value">{duration(health?.resampledSamples ?? 0)}</div>
          <div className="stat-caption">Audio converti en mono 16 kHz</div>
        </article>
      </div>

      <div className="dashboard-grid">
        <SectionCard title="Chaîne audio" subtitle="État réel des composants du prototype" action={<span className="subtle-tag">LOCAL · V1</span>}>
          <div className="pipeline-list">
            <PipelineRow icon={<Radio size={17} />} title="Extension navigateur" detail={connected ? 'Session jumelée au récepteur' : 'En attente d’une capture explicite'} state={connected ? 'done' : 'pending'} />
            <div className={`pipeline-connector ${connected ? 'connector-on' : ''}`} />
            <PipelineRow icon={<Waves size={17} />} title="Réception & PCM" detail={health?.sampleRate ? `${health.sampleRate.toLocaleString('fr-FR')} Hz → 16 000 Hz` : 'Serveur local sur 127.0.0.1:8765'} state={connected ? 'done' : 'pending'} />
            <div className="pipeline-connector" />
            <PipelineRow icon={<Sparkles size={17} />} title="Moteurs IA locaux" detail="Transcription, traduction et voix à intégrer" state="locked" />
          </div>
          {error ? <div className="inline-alert"><CircleAlert size={15} /><span>{error}</span></div> : null}
        </SectionCard>

        <SectionCard title="Démarrage rapide" subtitle="Trois étapes pour valider le transport">
          <ol className="quick-steps">
            <li><span className="step-number">01</span><div><strong>Lancer le récepteur</strong><small><code>npm start</code> dans audio-receiver-prototype</small></div><Check size={15} className="step-check" /></li>
            <li><span className="step-number">02</span><div><strong>Jumeler l’extension</strong><small>Collez le secret affiché dans son popup</small></div><Check size={15} className={`step-check ${connected ? 'is-visible' : ''}`} /></li>
            <li><span className="step-number">03</span><div><strong>Capturer l’onglet vidéo</strong><small>Le clic utilisateur est obligatoire</small></div><Check size={15} className={`step-check ${connected ? 'is-visible' : ''}`} /></li>
          </ol>
          <button className="text-link" onClick={() => onNavigate('studio')}>Voir les instructions détaillées <ArrowRight size={14} /></button>
        </SectionCard>
      </div>

      <div className="bottom-grid">
        <button className="surface shortcut-card" onClick={() => onNavigate('models')}>
          <span className="shortcut-icon shortcut-purple"><Boxes size={19} /></span>
          <span className="shortcut-copy"><strong>Bibliothèque de modèles</strong><small>{modelCount ? `${modelCount} manifeste${modelCount > 1 ? 's' : ''} importé${modelCount > 1 ? 's' : ''}` : 'Importez un manifeste de modèle local'}</small></span>
          <ArrowRight size={17} className="shortcut-arrow" />
        </button>
        <div className="surface note-card"><span className="note-icon"><ShieldCheck size={17} /></span><div><strong>Confidentialité par conception</strong><p>Le récepteur de test ne stocke ni ne transcrit l’audio. Les moteurs IA ne sont pas encore connectés.</p></div></div>
      </div>
    </>
  );
}

function PipelineRow({ icon, title, detail, state }: { icon: ReactNode; title: string; detail: string; state: 'done' | 'pending' | 'locked' }) {
  return <div className={`pipeline-row pipeline-${state}`}><span className="pipeline-icon">{icon}</span><span className="pipeline-copy"><strong>{title}</strong><small>{detail}</small></span><span className="pipeline-state">{state === 'done' ? <Check size={14} /> : state === 'locked' ? 'À VENIR' : 'EN ATTENTE'}</span></div>;
}
