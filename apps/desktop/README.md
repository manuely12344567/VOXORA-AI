# VOXORA AI Desktop — VOXORA AI Model Manager

Le gestionnaire sépare un inventaire générique des dossiers (parcours récursif, tailles, extensions, lisibilité, SHA-256 et doublons) des adaptateurs qui reconnaissent et valident une architecture. Le registre Python est extensible via `ModelRegistry.register(ModelFamilyAdapter)`; les adaptateurs d’inférence sont enregistrés séparément via `register_engine_adapter(EngineAdapter)`. Un dossier non reconnu reste « inconnu » et ne peut pas être chargé sans moteur validé.

## Groupes et moteurs initiaux

- **ASR — Faster-Whisper/CTranslate2** : configuration, `model.bin`, tokenizer et `vocabulary.*`; exécution CPU int8, un worker.
- **Translation — Transformers/MarianMT** : détecte `model.safetensors`, `pytorch_model.bin` ou les index/shards, SentencePiece, vocabulaire et configuration. La traduction de test s’exécute localement, en CPU.
- **TTS — Piper/ONNX Runtime** : détecte la paire de fichiers ONNX et sidecar JSON associée, quel que soit le nom de la voix.
- Voice Cloning, VAD et Other sont proposés comme groupes réservés aux prochains adaptateurs.

Les règles et composants obligatoires/facultatifs sont déclarés par les adaptateurs de famille dans `model_engine/model_registry.py`. Les runtimes sont isolés par moteur dans `model_engine/voxora_engine.py`; un modèle ASR, un modèle de traduction et un modèle TTS peuvent rester résidents indépendamment. Le worker traite les requêtes une à une sur CPU; charger plusieurs modèles ne lance donc pas leurs inférences en parallèle. Une estimation de mémoire est vérifiée avant chaque chargement et un modèle peut être déchargé sans retirer les autres.

## Importation

Dans **Bibliothèque IA**, sélectionnez le groupe, éventuellement l’adaptateur, puis un dossier local. Le gestionnaire propose deux modes : référencer le chemin original sans le modifier, ou copier vers le répertoire applicatif `VOXORA-MODELS/<GROUPE>/<NOM>`; la copie refuse les liens symboliques et ne remplace pas un dossier existant. Les métadonnées calculées sont stockées dans le registre local de l’application; aucun manifeste n’est écrit dans le dossier modèle source.

L’import et la validation ne signifient pas que le moteur est chargé. « Chargé » n’apparaît qu’après l’initialisation native effective. Faster-Whisper expose le texte et les segments transcrits; MarianMT expose le texte traduit; Piper génère un WAV local distinct de l’audio de capture.

## Dépendances et modèle de données

Le bundle Windows inclut les runtimes CPU Faster-Whisper, Piper/ONNX Runtime et Transformers/PyTorch. Il n’inclut aucun poids. Aucun modèle n’est téléchargé automatiquement. Pour le développement : `python -m pip install -r model_engine/requirements.txt`.

Le manifeste comprend identifiant stable du dossier, nom, catégorie, architecture, moteur, version et licence si présents, chemin, liste des fichiers, rôles/extensions, taille, empreinte SHA-256, fichiers requis/facultatifs, doublons et états de validation/chargement. Les répertoires externes restent gérés comme des références, sauf si l’utilisateur choisit explicitement la copie.

## Journal temporaire de diagnostic

La bibliothèque propose **Afficher le journal temporaire**, **Actualiser**, **Copier** et **Effacer**. Le moteur écrit les requêtes, résultats d’inspection, composants manquants, dépendances, erreurs et traceback Python dans un fichier JSONL sous le dossier temporaire du système (`VOXORA-AI/model-manager.jsonl`). La taille est limitée à environ 2 Mio; les 300 derniers événements sont affichés. Les commandes de traduction/synthèse n’enregistrent pas le texte ni les octets audio; le journal peut contenir les chemins locaux sélectionnés, les noms de fichiers, versions et messages d’erreur. Vérifie le contenu avant de le partager.

Le journal sert à capturer des expériences reproductibles : commencer par effacer les anciens événements, lancer une seule importation ou vérification en échec, actualiser le journal, puis copier les événements `worker_request_started/completed/failed` et `python_stderr`. Les modèles source ne sont ni modifiés ni copiés automatiquement.

## Premier essai de chaîne ASR → traduction → TTS

Charge un modèle Faster-Whisper, un modèle Transformers/MarianMT et une voix Piper (un par rôle), puis utilise **Essai de la chaîne complète** dans Bibliothèque IA sur un court fichier audio. Le worker garde les modèles résidents, mais traite les inférences successivement sur CPU : Whisper transcrit le fichier, puis le texte est découpé en segments bornés transmis un par un à Marian puis à Piper, dans l’ordre. Les WAV Piper sont assemblés en mémoire avec une courte pause entre segments. L’interface affiche les durées ASR, traduction, Piper, nombre de segments et total. Le fichier est limité à 30 Mio pour ce test et l’audio généré est séparé de la source.

Cet essai valide la chaîne réelle sur un fichier local; il ne connecte pas encore la capture de l’extension à l’inférence en continu. La session de capture reste le prototype séparé décrit dans `apps/browser-extension/prototype/README.md`, avec récepteur lancé manuellement et secret de jumelage affiché dans son terminal.

## Vérification

- `cd apps/desktop && npm test && npm run build` — tests front-end et compilation Vite/TypeScript.
- `python -m unittest discover -s model_engine -p 'test_*.py' -v` — dossiers synthétiques incomplets/invalides, hash, détection Marian des deux formats de poids, règles Piper/Faster-Whisper et erreurs.
- Tests opt-in avec poids/audio réels : ASR (`VOXORA_TEST_MODEL_DIR`, `VOXORA_TEST_AUDIO`), MarianMT (`VOXORA_TEST_TRANSLATION_MODEL_DIR`, optionnel `VOXORA_TEST_TRANSLATION_TEXT`) et Piper (`VOXORA_TEST_PIPER_MODEL_DIR`, optionnel `VOXORA_TEST_PIPER_TEXT`). Sans ces chemins explicites, ils sont ignorés.

**Limites de la validation actuelle :** le bac à sable ne contient pas les poids Systran, Helsinki-NLP ou Piper et son accès réseau autorisé ne permet pas de récupérer les fichiers Hugging Face. Ainsi, les tests unitaires d’inventaire ne sont pas des tests de chargement réel ou de traduction/synthèse réelle. Il faut fournir les trois dossiers de modèle et les entrées nécessaires sur un poste autorisé pour exécuter les trois essais opt-in.
