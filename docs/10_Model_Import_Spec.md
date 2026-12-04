# 10 — Spécification : Import manuel de modèles — VOXORA AI

Version 1.0 · 3 décembre 2026 · Suite Phase 1 (ajout utilisateur)

## 1. Objectif

Permettre à l'utilisateur d'utiliser **ses propres poids de modèles**, téléchargés indépendamment de VOXORA (source fiable de son choix : Hugging Face, GitHub Releases, site officiel du moteur, miroir interne…). VOXORA ne doit **jamais** les re-télécharger et doit les traiter avec la même rigueur (intégrité, licence, profil matériel) que les modèles officiels.

## 2. Parcours utilisateur (Model Manager → « Importer un modèle »)

1. Clic « Importer un modèle » (Écran 4).
2. Dialogue natif (Tauri `dialog`) : sélection **fichier** (`.onnx`, `.bin`, `.gguf`, archive) **ou dossier** (modèle multi-fichiers).
3. L'utilisateur renseigne :
   - **Type** : ASR / MT / TTS (obligatoire).
   - **Moteur** : sherpa-onnx / faster-whisper / ctranslate2 / piper / kokoro (liste filtrée par type).
   - **SHA-256** (optionnel mais recommandé) : collé depuis la source.
   - **Licence** : détectée si possible depuis le nom/metadata, sinon à confirmer par l'utilisateur via une case à cocher explicite.
4. Clic « Vérifier & ajouter » → VOXORA exécute la validation (§3).
5. En succès : le modèle apparaît dans la liste avec un badge **« Importé »**, `imported=true`, `source="local-import"` ; persistance dans `imported_models.toml` (jamais dans le registre de base, pour survivre aux MAJ).
6. En échec : message orienté action (« Format non reconnu pour Piper », « SHA-256 ne correspond pas », « Licence CC-BY-NC non autorisée pour la distribution »). Aucun fichier n'est déplacé/copié sans accord (voir §5).

## 3. Validations (côté Rust, hors chemin temps réel)

| Contrôle | Règle | Échec |
|---|---|---|
| **Existence / lisibilité** | le chemin fourni existe et est lisible | « Chemin inaccessible » |
| **Format moteur** | extension + structure attendus (ex. Piper : `model.onnx` + `config.json` **ou** `<nom>.onnx.json` frère — format livré par rhasspy/piper-voices ; CTranslate2 : `model.bin` + `*.spm`/vocab ; sherpa-onnx : `*.onnx` + `tokens.txt`) | « Format non reconnu pour <moteur> » |
| **Intégrité** | si SHA-256 fourni → calcul SHA-256 du(s) fichier(s) et comparaison | « SHA-256 ne correspond pas » |
| **Licence** | si poids = CC-BY-NC / AGPL et que la distribution le refuse → blocage avec avertissement (comme NLLB) | « Licence incompatible avec l'usage prévu » |
| **RAM profil** | estimation RAM vs profil actif ; si dépassement → avertissement, mais import autorisé (chargement refusé au run si saturé) | avertissement non bloquant |
| **Taille** | déduite du(s) fichier(s), affichée | — |

## 4. Stockage des imports

- Par défaut, VOXORA **référence** le `local_path` tel quel (aucune copie obligatoire). Option « Copier dans le dossier VOXORA » proposée pour portabilité (copie sécurisée, jamais écrasement d'existant).
- `imported_models.toml` (généré, versionné hors git via .gitignore si volumineux) :
  ```toml
  [[imported]]
  id = "whisper-base-imported"
  engine = "faster-whisper"
  type = "asr"
  local_path = "C:/Models/whisper-base"
  sha256 = "abcd…"          # si fourni
  license = "MIT"
  imported = true
  ```
- Au démarrage, le Rust core fusionne `models.toml` + `imported_models.toml` pour peupler le Model Manager.

## 5. Sécurité & confidentialité (renforcées pour les imports)

- **Aucune exécution de code arbitraire** : un modèle importé n'est qu'un tensor/poids ; jamais de script embarqué exécuté. Si un format contient du code (ex. certains checkpoints PyTorch `.py`), il est **refusé** par défaut (Kokoro/Pocket via ONNX uniquement).
- **Scan basique** : refus des fichiers dont le type MIME ne correspond pas (pas d'exécutable `.exe` déguisé).
- **Aucune transmission** : l'import est 100 % local ; aucune métadonnée envoyée.
- **Nettoyage** : suppression d'un import = retrait de la référence + (si copié) suppression du dossier, jamais de suppression du fichier source d'origine sans confirmation.

## 6. Cas d'erreur & messages

| Situation | Message utilisateur |
|---|---|
| Fichier introuvable | « Le fichier sélectionné est introuvable ou illisible. » |
| Mauvais format | « Ce fichier n'est pas un modèle <moteur> valide. » |
| SHA mismatch | « Le SHA-256 ne correspond pas à celui fourni. Fichier potentiellement altéré. » |
| Licence NC | « Ce poids est sous licence non commerciale ; il ne peut pas être utilisé/distribué dans ce contexte. » |
| RAM insuffisante | « Import ajouté, mais ce modèle dépasse votre profil matériel ; il ne se chargera pas automatiquement. » |

## 7. Tests (Phase 7/8)

- TU : validation SHA correct/incorrect, format valide/invalide, licence bloquée.
- IT : import d'un vrai Piper/MarianCT2, chargement effectif par le sidecar, doublage fonctionnel.
- Non-régression : un import ne casse pas le registre officiel après MAJ.
