import { Volume1, Volume2, VolumeX } from 'lucide-react';

export function OriginalLevelControl({ volume, muted, connected, onChange }: {
  volume: number;
  muted: boolean;
  connected: boolean;
  onChange: (volume: number, muted: boolean) => void;
}) {
  const percent = Math.round(Math.max(0, Math.min(1, volume)) * 100);
  const VolumeIcon = muted || percent === 0 ? VolumeX : percent < 45 ? Volume1 : Volume2;
  return (
    <div className="original-level-control">
      <div className="original-level-top">
        <span className={`settings-field-icon ${muted ? 'settings-icon-lilac' : 'settings-icon-blue'}`}><VolumeIcon size={18} /></span>
        <div className="settings-field-copy"><strong>Audio original du site</strong><small>{connected ? 'Réglage appliqué au retour audible de l’onglet capturé' : 'Préférence mémorisée; application à la prochaine connexion de l’extension'}</small></div>
        <output className="volume-readout">{muted ? 'Muet' : `${percent} %`}</output>
      </div>
      <div className="original-level-bottom">
        <input
          aria-label="Volume de l’audio original du site"
          type="range"
          min="0"
          max="100"
          step="1"
          value={muted ? 0 : percent}
          onChange={(event) => onChange(Number(event.target.value) / 100, false)}
        />
        <button className={`mute-toggle ${muted ? 'mute-on' : ''}`} onClick={() => onChange(volume, !muted)} aria-pressed={muted}>
          <VolumeX size={14} /> {muted ? 'Réactiver' : 'Couper'}
        </button>
      </div>
      <div className="volume-range-labels"><span>0 %</span><span>100 %</span></div>
    </div>
  );
}
