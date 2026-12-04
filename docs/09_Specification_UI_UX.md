# 09 — Spécification UI/UX — VOXORA AI

> **Direction artistique (4 déc. 2026)** : le cahier visuel de référence est
> `docs/11_Direction_Artistique.md` (tokens, composants, checklist) — inspiré
> des captures `docs/assets/reference-ui-*.png`. Toute implémentation UI suit
> 11 avant relecture de ce document.

Version 1.0 · 3 décembre 2026 · Phase 1

> Identité visuelle : **dark, technologique, minimaliste, premium** — s'inspire des captures fournies (Transcription Suite / Aetheria Analytics) : fonds quasi-noirs (#0B0E14), accents cyan (#22D3EE) et violet (#8B5CF6), panneaux à coins arrondis 16 px, typographie Inter / Geist, profondeur par ombres douces (pas de bordures dures partout). Indicateurs d'état = pastilles colorées, jamais de texte seul. Mode daltonien intégré.

## Charte
- **Couleurs** : bg `#0B0E14`, panel `#121722`, bordure `#1F2733`, texte `#E5E9F0`, muted `#8A93A6`, accent cyan `#22D3EE`, accent violet `#8B5CF6`, succès `#34D399`, alerte `#F59E0B`, danger `#F87171`.
- **Composants** : Tailwind + shadcn-like (Radix). Pas d'animations lourdes pendant le run (R-16). Framer Motion réservé aux transitions d'écran et micro-interactions (< 200 ms).
- **Layout** : sidebar gauche (6 icônes écrans) + zone principale. Barre supérieure : état global + Démarrer/Arrêter.

## Écran 1 — Dashboard
- Logo VOXORA AI (mark animé discret au démarrage).
- **Bouton principal Démarrer / Arrêter** (gros, central, état visible).
- Cartes compactes : Langue source (EN) · Langue cible (FR) · Moteur ASR actif (Moonshine Small) · Moteur MT (opus-mt-en-fr) · Voix TTS (Léa) · État capture (● connecté) · Indicateur temps réel (pulse cyan quand pipeline actif).
- Profil actif (ECO/BALANCED/QUALITY/AUTO) + bouton « Re-détecter le matériel ».
- Actions rapides : ouvrir YouTube, mode restitution (Doublage / Superposée / Sous-titres).

## Écran 2 — Live Translation Studio
- Deux colonnes : **Original** (grisé pour partiels, vert pour confirmés) | **Traduction française** (même codage couleur).
- Visualisation audio animée (canvas léger) : forme d'onde capture + niveau voix FR.
- **Indicateur de parole** : « EN parle… » / « Traduction… » / « Lecture FR ».
- Historique défilant (auto-scroll, pause au survol). Segment actuel prononcé surligné. Copier / exporter (TXT/SRT/VTT).
- Bandeau orange automatique si un moteur est en dégradé (ex. TTS indispo → mode Sous-titres).

## Écran 3 — Voice Studio
- Liste des voix (F/M) avec mini-waveform et bouton **Écouter un échantillon** (joue via le moteur TTS réel, pas un audio pré-enregistré).
- Réglages : vitesse (0,9–1,1×, bloquée anti-destruction, R-11), volume voix FR, volume original (doublage), choix voix active.
- **Comparer** : A/B de deux voix sur le même texte.
- Sauvegarde préférences (persistées, réutilisées au démarrage).

## Écran 4 — AI Model Manager
- Liste des modèles (ASR / MT / TTS) : nom, taille, langues, statut (installé / à télécharger / **importé** / en cours), progression %, RAM requise.
- **Importer un modèle** : bouton → dialogue natif fichier/dossier → choix du type (ASR/MT/TTS) et du moteur → SHA-256 optionnel → acceptation licence → « Vérifier & ajouter ». Les modèles importés portent un badge « Importé » et ne sont **jamais re-téléchargés**. Voir `docs/10_Model_Import_Spec.md`.
- Sélection du moteur actif par maillon (dropdown). Suppression de modèles (libère disque, y compris les imports).
- **Vérification d'intégrité** : SHA-256 + licence affichée (avertissement bloquant si CC-BY-NC comme NLLB).
- Sources : URLs officielles (HF / sherpa releases), TLS, reprise téléchargement.
- Compatibilité profil : badge « recommandé pour votre matériel ».

## Écran 5 — Performance Center
- Graphiques temps réel (canvas) : CPU %, RAM Mo, latence ASR/MT/TTS, **latence totale E2E**, taille des files, état chaque sidecar (● actif / ▲ relance / ✕ down).
- Historique défilant (fenêtre glissante 60 s). Export rapport.
- Alertes : RAM saturée → suggestion bascule ECO ; latence dégradée → diagnostic.

## Écran 6 — Settings
- Général : langue UI, thème, démarrage auto Windows, lancer au démarrage système.
- Audio : périphérique capture, résolution, seuil VAD, anti-boucle on/off, ducking dB.
- Langues : paires source/cible (extension future).
- Performances : profil forcé, threads max, budget latence.
- Modèles : dossier stockage, auto-update désactivable (offline-first).
- Raccourcis : Démarrer/Arrêter (ex. Ctrl+Alt+V), mode restitution.
- Confidentialité : historique on/off, chiffrement, suppression des données.
- À propos : licences tierces (incluant Piper GPL-3.0 + offre code source, R-04), version.

## Principes d'interaction
- **0 bouton fictif** : tout élément déclenche une action réelle ou est désactivé avec explication.
- Le run audio prime : toute animation s'arrête si CPU pipeline > 70 %.
- Raccourcis clavier documentés ; navigation entièrement au clavier.
- Messages d'erreur orientés action (« Capture indisponible — Mode micro proposé »), jamais un code brut.

## Livrables UI
- Ce spec + maquettes (Phase 7) + design tokens (Tailwind config) + guide composants.
- Le code UI ne commence qu'après validation du pipeline audio/IA (Phase 6) — conformément aux directives fondamentales.
