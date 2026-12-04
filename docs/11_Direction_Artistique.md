# 11 — Direction artistique — VOXORA AI

Version 1.0 · 4 décembre 2026 · Phase 3 (fondations UI)

> **Demande utilisateur** : « consacrer une phase particulière au front-end, faire
> un front-end vraiment magnifique ». Ce document est la **loi visuelle** de
> l'application : toute UI se conforme ici avant d'être considérée livrée.
>
> **Références** (captures fournies par l'utilisateur, versionnées) :
> - `docs/assets/reference-ui-1.png` — structure : sidebar sombre, panneaux à
>   cartouche, badges d'état, bouton d'action dégradé cyan, visualiseur
>   d'ondes, sélecteurs compacts, grille 2 colonnes.
> - `docs/assets/reference-ui-2.png` — ambiance : grands chiffres-clés sur
>   cartes, graphiques néon cyan/violet, halo/glow sur les jauges, chrome
>   minimal, profondeur par couches.

---

## 1. Principes

1. **Profondeur par couches** : fond très sombre → panneaux légèrement plus
   clairs → cartes internes ; séparation par bordures fines (1 px), jamais par
   ombres dures.
2. **Néon avec parcimonie** : le cyan/violet illumine l'essentiel (chiffres,
   états actifs, tracés) ; 90 % de la surface reste neutre.
3. **Le chiffre est le héros** : KPI en très grand, libellé discret au-dessus.
4. **Zéro décoration fantôme** : chaque élément est fonctionnel (règle
   « 0 bouton fictif » : indisponible = désactivé + raison affichée).
5. **Temps réel visible** : animations limitées aux données vivantes (onde,
   jauges, badges) ; le reste est stable (pas de micro-mouvements).

## 2. Tokens de design

### Palette
| Token | Hex | Usage |
|---|---|---|
| `--bg-0` | `#0A0E17` | fond application |
| `--bg-1` | `#111627` | panneaux |
| `--bg-2` | `#171D33` | cartes internes, inputs |
| `--line` | `rgba(255,255,255,0.07)` | bordures panneaux |
| `--text-1` | `#EAF0FF` | texte principal |
| `--text-2` | `#8B93AD` | libellés secondaires |
| `--accent` | `#22D3EE` | cyan — actions primaires, tracés |
| `--accent-2` | `#A78BFA` | violet — séries secondaires, jauges |
| `--danger` | `#F43F5E` | erreurs, arrêt |
| `--ok` | `#34D399` | états OK, badges verts |
| `--warn` | `#FBBF24` | avertissements licences |

Dégradé primaire : `linear-gradient(135deg, #22D3EE, #3B82F6)` (boutons clés).
Glow : `box-shadow: 0 0 24px rgba(34,211,238,.25)` sur l'élément actif seulement.

### Typographie
- UI : **Inter** (fallback `Segoe UI`, system-ui) — 13/14 px corps, 11 px
  labels capitales espacées (`letter-spacing .06em`).
- Données/journal/latences : **mono** (`JetBrains Mono`, Consolas) — chiffres
  tabulaires alignés.
- Chiffres KPI : 34–44 px, `font-weight 700`, `font-variant-numeric: tabular-nums`.

### Géométrie & espacement
- Rayon : panneaux `14 px`, cartes `10 px`, boutons `8 px`, badges `999 px`.
- Grille : base 8 px ; padding panneaux 20 px ; gaps grille 16 px.
- Shell : sidebar `232 px` fixe + zone principale fluide (min 960 px).

## 3. Composants (bibliothèque Phase 3)

| Composant | Spécification courte |
|---|---|
| **Sidebar** | logo + nav (icône + label + point d'état vert/orange/rouge), item actif = liseré cyan + fond légèrement plus clair |
| **Panneau** | en-tête : titre 13 px gras + pastille icône + actions à droite ; corps padding 16 px |
| **Carte KPI** | label 11 px majuscules grisé → chiffre géant → delta/tendance en mono |
| **Bouton primaire** | dégradé cyan→bleu, texte blanc, glow au survol, focus visible |
| **Bouton secondaire** | fond `--bg-2`, bordure `--line` |
| **Bouton danger** | outline rouge, fill au survol |
| **Toggle** | piste 36×20, thumb blanc, ON = cyan (état parlé = violet) |
| **Badge statut** | pastille + texte : `● Live` (cyan pulse), `● OK` (vert), `● Idle` (gris), `● Err` (rouge) |
| **Sélecteur** | compact, chevron, menu `--bg-2` + bordure line |
| **Visualiseur** | canvas : grille fine `rgba(255,255,255,.05)`, 2–3 tracés smooth (cyan, violet, ambre) — alimenté par le RMS/VAD réel (Phase 3 : données capture ; placeholder animé interdit, utiliser l'état « idle » explicite) |
| **Journal** | mono 12 px sur `--bg-0`, lignes horodatées, erreurs en rouge |
| **Bannière erreur** | bandeau `#3A1218` / bordure `--danger`, message + action corrective |
| **Squelette moteur** | panneau Live/Studio non branché : contrôles désactivés `opacity .5` + note « Disponible en Phase N » |

## 4. Cartes d'écran (rappel des6 écrans docs/09)

1. **Dashboard** — grille : capture (status + RMS + visualiseur), KPI session
   (durée, segments VAD, drops), raccourci import, journal réduit.
2. **Model Manager** — 3 emplacements (ASR/MT/TTS) : badge `Importé` /
   `Manquant`, bouton « Importer… » (dialogue), détail SHA/licence/localisation,
   erreurs en bannière. **Écran prioritaire Phase 3.**
3. **Live Translation Studio** — 2 colonnes (source EN / traduction FR),
   squelette fonctionnel en Phase 3, rempli Phases 4-7.
4. **Voice Studio** — liste voix + écoute d'essai (Phase 6).
5. **Performance Center** — latence E2E (live dès Phase 7), RAM/CPU, budget
   par étage ; données indisponibles grisées avec raison.
6. **Settings** — périphériques, profils ECO/BALANCED/QUALITY, langues, dossier modèles.

## 5. Critères d'acceptation (checklist à chaque jalon)

- [ ] Conforme tokens §2 (aucune couleur hors palette sans mise à jour du doc).
- [ ] 0 bouton fictif : tout contrôle indisponible est désactivé + raison visible.
- [ ] Erreurs visibles en bannière (jamais seulement dans le journal).
- [ ] Contraste texte AA (≥ 4,5:1) sur fonds `--bg-*`.
- [ ] Navigation clavier : tab visible, Entrée/Espace activent, Échap ferme.
- [ ] Animations ≤ 240 ms, `prefers-reduced-motion` respecté.
- [ ] Captures des6 écrans archivées dans `docs/assets/` au jalon.
- [ ] Rendu stable à 960 px de large (minimum supporté).

## 6. Hors périmètre visuel (volontairement)

- Mode clair (v1 = dark only, comme les deux références).
- Icônes illustratives animées, thèmes personnalisables.
- Refonte du contenu des écrans moteurs avant l'arrivée des moteurs
  ( Phase 3 affiche l'état réel, pas de simulation).
