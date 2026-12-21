# VOXORA AI Desktop — VOXORA AI Model Manager

Le gestionnaire sépare un inventaire générique des dossiers (parcours récursif, tailles, extensions, lisibilité, SHA-256 et doublons) des adaptateurs qui reconnaissent et valident une architecture. Le registre Python est extensible via `ModelRegistry.register(ModelFamilyAdapter)`; les adaptateurs d’inférence sont enregistrés séparément via `register_engine_adapter(EngineAdapter)`. Un dossier non reconnu reste « inconnu » et ne peut pas être chargé sans moteur validé.

## Groupes et moteurs initiaux

- **ASR — Faster-Whisper/CTranslate2** : configuration, `model.bin`, tokenizer et `vocabulary.*`; exécution CPU int8, un worker.
- **Translation — Transformers/MarianMT** : détecte `model.safetensors`, `pytorch_model.bin` ou les index/shards, SentencePiece, vocabulaire et configuration. La traduction de test s’exécute localement, en CPU.
- **TTS — Piper/ONNX Runtime** : détecte la paire de fichiers ONNX et sidecar JSON associée, quel que soit le nom de la voix.
- Voice Cloning, VAD et Other sont proposés comme groupes réservés aux prochains adaptateurs.

Les règles et composants obligatoires/facultatifs sont déclarés par les adaptateurs de famille dans `model_engine/model_registry.py`. Les runtimes d’inférence sont isolés par moteur dans `model_engine/voxora_engine.py`. Une seule instance de modèle est chargée à la fois pour contenir l’usage RAM; une estimation de mémoire est vérifiée avant chargement, les erreurs d’allocation sont explicites et la bibliothèque affiche la RAM disponible périodiquement.

## Importation

Dans **Bibliothèque IA**, sélectionnez le groupe, éventuellement l’adaptateur, puis un dossier local. Le gestionnaire propose deux modes : référencer le chemin original sans le modifier, ou copier vers le répertoire applicatif `VOXORA-MODELS/<GROUPE>/<NOM>`; la copie refuse les liens symboliques et ne remplace pas un dossier existant. Les métadonnées calculées sont stockées dans le registre local de l’application; aucun manifeste n’est écrit dans le dossier modèle source.

L’import et la validation ne signifient pas que le moteur est chargé. « Chargé » n’apparaît qu’après l’initialisation native effective. Faster-Whisper expose le texte et les segments transcrits; MarianMT expose le texte traduit; Piper génère un WAV local distinct de l’audio de capture.

## Dépendances et modèle de données

Le bundle Windows inclut les runtimes CPU Faster-Whisper, Piper/ONNX Runtime et Transformers/PyTorch. Il n’inclut aucun poids. Aucun modèle n’est téléchargé automatiquement. Pour le développement : `python -m pip install -r model_engine/requirements.txt`.

Le manifeste comprend identifiant stable du dossier, nom, catégorie, architecture, moteur, version et licence si présents, chemin, liste des fichiers, rôles/extensions, taille, empreinte SHA-256, fichiers requis/facultatifs, doublons et états de validation/chargement. Les répertoires externes restent gérés comme des références, sauf si l’utilisateur choisit explicitement la copie.

## Vérification

- `cd apps/desktop && npm test && npm run build` — tests front-end et compilation Vite/TypeScript.
- `python -m unittest discover -s model_engine -p 'test_*.py' -v` — dossiers synthétiques incomplets/invalides, hash, détection Marian des deux formats de poids, règles Piper/Faster-Whisper et erreurs.
- Tests opt-in avec poids/audio réels : ASR (`VOXORA_TEST_MODEL_DIR`, `VOXORA_TEST_AUDIO`), MarianMT (`VOXORA_TEST_TRANSLATION_MODEL_DIR`, optionnel `VOXORA_TEST_TRANSLATION_TEXT`) et Piper (`VOXORA_TEST_PIPER_MODEL_DIR`, optionnel `VOXORA_TEST_PIPER_TEXT`). Sans ces chemins explicites, ils sont ignorés.

**Limites de la validation actuelle :** le bac à sable ne contient pas les poids Systran, Helsinki-NLP ou Piper et son accès réseau autorisé ne permet pas de récupérer les fichiers Hugging Face. Ainsi, les tests unitaires d’inventaire ne sont pas des tests de chargement réel ou de traduction/synthèse réelle. Il faut fournir les trois dossiers de modèle et les entrées nécessaires sur un poste autorisé pour exécuter les trois essais opt-in.
