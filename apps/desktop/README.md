# VOXORA AI Desktop — gestion des modèles locaux

VOXORA référence des dossiers de modèles externes sans copier leurs poids. Le runtime local autonome embarque deux adaptateurs CPU : Faster-Whisper/CTranslate2 pour l’ASR et Piper/ONNX Runtime pour la synthèse vocale. Aucun poids n’est inclus dans l’installateur ni téléchargé par l’application.

## Import et exécution

Dans **Bibliothèque IA** du shell Tauri, sélectionnez le dossier qui contient le modèle lui-même.

### Faster-Whisper / CTranslate2

Le précontrôle attend `model.bin`, `config.json`, `tokenizer.json` et `vocabulary.*`; `preprocessor_config.json` est facultatif. Le chargement réel se fait en CPU int8, avec un worker et un nombre de threads plafonné. Pour tester, choisissez un fichier audio local et VOXORA affiche la transcription et ses segments au-dessus de la bibliothèque.

### Piper / ONNX Runtime

Le modèle ONNX doit être accompagné de son sidecar Piper JSON : par exemple `model.onnx` et `model.onnx.json`. Un éventuel `config.json` supplémentaire est détecté, mais n’est pas utilisé comme substitut au sidecar Piper. Celui-ci doit contenir la configuration vocale attendue par Piper (audio, phonèmes, correspondance des IDs, etc.).

Après chargement, saisissez une phrase de test et choisissez **Générer et écouter**. Le runtime synthétise un WAV local, renvoyé au frontend pour lecture. Ce WAV n’est pas envoyé dans le canal de capture ou de transcription, afin d’éviter les boucles audio. La synthèse limite le texte de test à 1000 caractères et le runtime ONNX utilise CPU avec un pool de threads borné.

Dans les deux cas, la validation de structure ne prouve pas que le modèle fonctionne : l’état « Chargé » ne suit qu’une initialisation réussie du runtime. Une erreur de chargement ou de génération reste visible dans la bibliothèque. Décharger ou quitter l’application termine le processus isolé et libère les ressources natives. Retirer un dossier de la bibliothèque ne supprime pas ses fichiers.

Les anciens manifestes JSON importés restent dans l’ancien stockage local et ne sont pas traités comme des modèles exécutables.

## Installation et développement

Le bundle Windows GitHub Actions contient un exécutable Python autonome construit avec PyInstaller, Faster-Whisper/CTranslate2, Piper et ONNX Runtime. Les modèles eux-mêmes restent séparés de l’application. La CI importe les runtimes et passe l’autodiagnostic du binaire; cela ne constitue pas un test de chargement d’un vrai modèle.

Pour `tauri dev`, installer les dépendances avec `python -m pip install -r model_engine/requirements.txt`. Les poids et un audio de test doivent être fournis séparément. Aucun poids de modèle volumineux n’est téléchargé par les tests du dépôt.

## Tests

- `cd apps/desktop && npm test && npm run build` — tests du frontend et compilation TypeScript/React.
- `python -m unittest discover -s model_engine -p 'test_*.py' -v` — fixtures de détection Faster-Whisper et Piper, composants manquants/illisibles et configurations invalides. Les tests avec vrais modèles sont ignorés sans chemins explicites.
- Test réel ASR opt-in : fournir `VOXORA_TEST_MODEL_DIR` et `VOXORA_TEST_AUDIO`.
- Test réel Piper opt-in : fournir `VOXORA_TEST_PIPER_MODEL_DIR` vers le dossier contenant le `.onnx` et son `.onnx.json`; optionnellement `VOXORA_TEST_PIPER_TEXT`.

## Limites actuelles

- OPUS-MT/Transformers et Silero VAD ne sont pas encore implémentés.
- Téléchargements et reprises, vérification d’empreintes officielles et copie dans un répertoire central `VOXORA-MODELS` restent à faire.
- L’ASR n’est pas encore relié au flux audio live du Studio; la transcription testée depuis la bibliothèque vient d’un fichier choisi par l’utilisateur.
- La lecture WAV de Piper est disponible dans la bibliothèque, mais elle n’est pas encore intégrée au mixage ou au doublage live.
- Le précontrôle Piper vérifie le sidecar et ses champs de base; la compatibilité ONNX complète est déterminée par ONNX Runtime lors de son chargement réel.
