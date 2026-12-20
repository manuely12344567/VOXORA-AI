import { Clock3, Database, FileAudio2, ShieldCheck } from 'lucide-react';
import { EmptyState, PageHeading, SectionCard } from '../components/Primitives';

export function HistoryPage() {
  return <>
    <PageHeading eyebrow="TRANSCRIPTION LOCALE" title="Historique" description="Les segments reconnus et leurs traductions apparaîtront ici une fois les providers ASR et traduction branchés." />
    <SectionCard title="Sessions récentes" subtitle="Aucun historique audio n’est conservé par le récepteur de transport actuel." action={<span className="subtle-tag">STOCKAGE DÉSACTIVÉ</span>}>
      <EmptyState title="Aucun segment disponible" description="Le pont reçoit et mesure les paquets, mais il ne transcrit pas, ne traduit pas et n’enregistre pas l’audio. Rien n’est masqué ou simulé dans cet historique." />
    </SectionCard>
    <div className="history-policy-grid">
      <div className="surface history-policy"><span><ShieldCheck size={18} /></span><div><strong>Confidentialité</strong><small>Pas de contenu vocal conservé par ce prototype.</small></div></div>
      <div className="surface history-policy"><span><Database size={18} /></span><div><strong>Rétention future explicite</strong><small>La conservation des transcriptions devra être contrôlée par l’utilisateur.</small></div></div>
      <div className="surface history-policy"><span><Clock3 size={18} /></span><div><strong>Segments horodatés</strong><small>Les horodatages seront liés à la source et à la voix produite.</small></div></div>
      <div className="surface history-policy"><span><FileAudio2 size={18} /></span><div><strong>Pas de faux exemples</strong><small>Cette vue reste vide tant qu’aucun vrai moteur ne fournit de texte.</small></div></div>
    </div>
  </>;
}
