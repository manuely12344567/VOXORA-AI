import type { ReactNode } from 'react';
import { AudioLines, CircleAlert, Headphones, LockKeyhole, SlidersHorizontal, Volume2, Waves } from 'lucide-react';
import { PageHeading, SectionCard } from '../components/Primitives';
import type { ReceiverHealth } from '../lib/types';

export function MixerPage({ health }: { health: ReceiverHealth | null; error: string | null; checking: boolean }) {
  return <>
    <PageHeading eyebrow="ROUTAGE AUDIO" title="Mixage audio" description="La séparation entre l’audio source et la piste doublée est une exigence du moteur, pas un simple réglage d’interface." />
    <div className="page-alert alert-amber"><CircleAlert size={18} /><div><strong>Le mixeur n’est pas encore actif</strong><span>Le prototype reçoit une seule source navigateur. Aucun flux vocal traduit n’est généré ou lu; les niveaux et le ducking ne peuvent donc pas encore agir sur un signal réel.</span></div></div>

    <SectionCard title="Chemin audio actuellement implémenté" subtitle="Le son d’origine est routé vers la sortie du navigateur; une copie séparée part au récepteur local.">
      <div className="mixer-flow">
        <FlowBlock icon={<Headphones size={20} />} title="Onglet navigateur" detail="Source originale" state="available" />
        <span className="flow-arrow">→</span>
        <FlowBlock icon={<AudioLines size={20} />} title="Capture MV3" detail="AudioWorklet · copie PCM" state={health?.connected ? 'active' : 'available'} />
        <span className="flow-arrow">→</span>
        <FlowBlock icon={<Waves size={20} />} title="Récepteur local" detail={`${health?.frames ?? 0} paquets reçus`} state={health?.connected ? 'active' : 'available'} />
        <span className="flow-arrow flow-muted">→</span>
        <FlowBlock icon={<Volume2 size={20} />} title="Piste doublée" detail="Pas encore générée" state="pending" />
      </div>
      <div className="original-audio-note"><LockKeyhole size={16} /><span>L’audio du doublage n’est pas renvoyé vers l’entrée de transcription. Cela évite la boucle de capture prévue dans l’architecture.</span></div>
    </SectionCard>

    <div className="mixer-roadmap-grid">
      <SectionCard title="Contrôles prévus" subtitle="Seront activés quand la sortie TTS sera intégrée.">
        <div className="planned-control"><span className="planned-icon"><Volume2 size={17} /></span><div><strong>Volume original</strong><small>Réglage indépendant de la piste doublée</small></div><span className="planned-state">EN ATTENTE</span></div>
        <div className="planned-control"><span className="planned-icon planned-blue"><SlidersHorizontal size={17} /></span><div><strong>Volume du doublage</strong><small>Niveau de sortie TTS</small></div><span className="planned-state">EN ATTENTE</span></div>
        <div className="planned-control"><span className="planned-icon planned-lilac"><Waves size={17} /></span><div><strong>Ducking & délai</strong><small>Atténuation source et synchronisation</small></div><span className="planned-state">EN ATTENTE</span></div>
      </SectionCard>
      <section className="surface mixer-info-card"><div className="mixer-info-icon"><SlidersHorizontal size={19} /></div><span className="eyebrow">POURQUOI PAS DE CURSEURS ?</span><h3>Pas de réglage fictif</h3><p>Afficher des curseurs avant d’avoir une piste doublée donnerait l’illusion que le mixage fonctionne. Cette page documente le routage réel actuel et rend explicite ce qui reste à développer.</p><span className="mixer-info-footer">Prochaine étape audio · lecture TTS horodatée</span></section>
    </div>
  </>;
}

function FlowBlock({ icon, title, detail, state }: { icon: ReactNode; title: string; detail: string; state: 'available' | 'active' | 'pending' }) {
  return <div className={`flow-block flow-${state}`}><span className="flow-icon">{icon}</span><strong>{title}</strong><small>{detail}</small></div>;
}
