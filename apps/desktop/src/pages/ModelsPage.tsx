import { useRef, useState } from 'react';
import { Boxes, Check, FileJson2, FileUp, Info, Mic2, Languages, Trash2, Volume2 } from 'lucide-react';
import { EmptyState, PageHeading, SectionCard } from '../components/Primitives';
import { parseModelManifest } from '../lib/models';
import type { ModelManifest, ModelTask, StoredModel } from '../lib/types';

const TASK_LABEL: Record<ModelTask, string> = { transcription: 'Transcription', translation: 'Traduction', speech: 'Synthèse vocale' };
const TASK_ICON = { transcription: Mic2, translation: Languages, speech: Volume2 };

export function ModelsPage({ models, onImport, onRemove }: { models: StoredModel[]; onImport: (manifest: ModelManifest, file: string) => void; onRemove: (id: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const handleImport = async (file?: File) => {
    if (!file) return;
    try {
      const manifest = parseModelManifest(JSON.parse(await file.text()));
      onImport(manifest, file.name);
      setMessage({ kind: 'success', text: `Manifeste ${file.name} importé. Les poids du modèle ne sont pas chargés.` });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Import impossible.' });
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  return <>
    <PageHeading eyebrow="RESSOURCES LOCALES" title="Bibliothèque IA" description="Importez et consultez les manifestes de modèles. Aucun poids n’est téléchargé ni chargé automatiquement." action={<button className="button button-primary" onClick={() => inputRef.current?.click()}><FileUp size={16} /> Importer un manifeste</button>} />
    <input ref={inputRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => void handleImport(event.currentTarget.files?.[0])} />

    <section className="model-library-banner"><div className="model-library-symbol"><Boxes size={22} /></div><div><strong>Vos modèles restent sous votre contrôle.</strong><p>L’import enregistre uniquement les métadonnées JSON dans le stockage local de l’application. La vérification des fichiers, les licences et le chargement moteur seront implémentés avec le gestionnaire de modèles.</p></div><span className="metadata-only-badge">MÉTADONNÉES UNIQUEMENT</span></section>
    {message ? <div className={`import-message ${message.kind}`} role="status">{message.kind === 'success' ? <Check size={16} /> : <Info size={16} />}{message.text}<button aria-label="Fermer le message" onClick={() => setMessage(null)}>×</button></div> : null}

    <SectionCard title="Modèles importés" subtitle={`${models.length} manifeste${models.length === 1 ? '' : 's'} dans cette bibliothèque`}>
      {models.length === 0 ? <EmptyState title="Votre bibliothèque est vide" description="Importez un fichier manifeste JSON VOXORA pour enregistrer les informations du modèle et de sa licence." /> : (
        <div className="model-list">
          {models.map(({ manifest, manifestFile, importedAt }) => {
            const Icon = TASK_ICON[manifest.task];
            return <article className="model-row" key={manifest.id}>
              <span className={`model-task-icon task-${manifest.task}`}><Icon size={19} /></span>
              <div className="model-main"><div className="model-title-line"><strong>{manifest.name}</strong><span className="task-pill">{TASK_LABEL[manifest.task]}</span></div><small>{manifest.engine} · v{manifest.version} · Licence {manifest.license}</small><span className="model-fileline"><FileJson2 size={13} /> {manifestFile} <span>·</span> {manifest.files.length} fichier{manifest.files.length > 1 ? 's' : ''} déclaré{manifest.files.length > 1 ? 's' : ''}</span></div>
              <div className="model-import-state"><span className="imported-dot" /> Métadonnées importées<small>{new Date(importedAt).toLocaleDateString('fr-FR')}</small></div>
              <button className="icon-button danger-hover" onClick={() => onRemove(manifest.id)} aria-label={`Supprimer ${manifest.name}`} title="Supprimer le manifeste"><Trash2 size={16} /></button>
            </article>;
          })}
        </div>
      )}
    </SectionCard>

    <div className="manifest-help"><Info size={16} /><div><strong>Format de manifeste minimal attendu</strong><code>{'{ id, name, task, engine, version, license, files[] }'}</code></div><span>task : transcription · translation · speech</span></div>
  </>;
}
