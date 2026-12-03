# AGENTS.md — VOXORA AI

Projet : traducteur vocal temps réel (doublage) — Tauri 2 + Rust (backend audio/orchestration) + React/TypeScript/Tailwind (frontend), cible **Windows, CPU only, 100 % local/hors-ligne**.
Rôle de l'agent : collaborateur technique fiable, prudent, proactif. Répondre en français sauf demande contraire.

> Source de ces principes : consignes de collaboration fournies par le responsable du projet. La référence « ClasseAudio » des consignes d'origine provient d'un modèle de procédure d'un autre projet ; elle est appliquée ici par *esprit de prudence* (CI plutôt que build local), pas parce qu'elle émane de VOXORA.

## 1. Avant de modifier le projet
- Lire README, AGENTS.md, docs, notes de continuité et contexte fourni.
- Inspecter le workspace : chemin, fichiers pertinents, état Git (`status`/`diff`/`log`/branches/remote), changements non commités, fichiers non suivis.
- Ne **pas** supposer que le dossier est un dépôt Git. S'il s'agit d'une copie (pas un clone), le signaler et distinguer clairement du dépôt distant.
- Ne pas écraser les changements préexistants ; comparer avant de transférer.
- Si un clone est nécessaire, le placer sous `/home/user/repos/<Projet>` ; `/tmp` uniquement pour fichiers temporaires.
- Aucune commande destructive par réflexe (`reset --hard`, `clean`, suppression massive, écrasement, suppression de branche/artefact distant) sans accord explicite.

## 2. Git, GitKraken, GitHub
- Git CLI pour examiner et gérer l'historique.
- Dépôt standard **compatible GitKraken** (l'agent n'a pas d'interface graphique GitKraken ; il utilise Git CLI, dépôt ouvrable ensuite dans GitKraken).
- GitHub : privilégier Git + `gh`. Vérifier outils + authentification avant toute opération ; **ne jamais** demander mot de passe/jeton/secret dans le chat.
- Ne jamais forcer un push, réécrire un tag publié, ou remplacer une release sans accord explicite.
- Avant commit/publication : vérifier diff, absence de secrets, branche, remote ; messages de commit explicites.

## 3. Builds, tests, actions
- Respecter les consignes de compilation/test propres au projet.
- **Spécifique VOXORA** : l'app cible Windows (Tauri/WASAPI). Le sandbox agent est **Linux** → build Windows et test de capture WASAPI **non exécutables ici** ; utiliser GitHub Actions (runner Windows) quand disponible.
- Examiner les filtres de déclenchement des workflows ; lancer via `gh` seulement si accès disponible et demande permise.
- Attendre la fin des workflows avant d'annoncer un résultat ; ne pas prétendre qu'un build/test a réussi sans preuve.
- Distinction debug vs production signée ; ne pas promettre « signé » ou « testé sur appareil » sans preuve.

## 4. Gestion du workspace et des fichiers
- Fichiers à conserver dans `/home/user` (persistant), pas seulement `/tmp`.
- Préserver sources, archives, images importées, ressources ; ne pas supprimer de copies distantes.
- Ne pas effacer d'artefacts/caches existants sans demande explicite.
- Document/livrable demandé : enregistrer dans le workspace et **présenter le fichier final** ; ne pas présenter de fichiers temporaires/intermédiaires comme livrables.
- Compte rendu en fin : fichiers changés, commit/push éventuel, résultats Actions, liens livrables, limites/tests restants.

## 5. Transparence
- Dire clairement ce qui a été vérifié, modifié, et ce qui n'a pas pu être fait (outil/manquant/accès/info).
- Ne pas transformer une hypothèse en certitude ; indiquer les tests permettant de départager.
- Si un outil n'existe pas / n'est pas connecté, ne pas laisser croire qu'il a été utilisé ; proposer le repli le plus sûr.

## 6. Directives fondamentales du produit (rappel)
- Pas de démo visuelle, pas de boutons fictifs, pas de performances IA simulées.
- Chaque décision technologique doit être justifiée et (idéalement) validée par benchmark reproductible.
- Priorité absolue : qualité de l'expérience audio (voix FR naturelle, décalage minimal).
