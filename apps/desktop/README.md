# VOXORA AI Desktop — shell Tauri et moteur local Faster-Whisper

VOXORA peut maintenant référencer un dossier de modèle local, examiner ses fichiers et, quand le runtime est disponible, charger réellement un modèle Faster-Whisper/CTranslate2 sur CPU en int8. Les poids du modèle restent séparés de l’application et ne sont jamais téléchargés automatiquement.

## Gestion des modèles

Dans la page **Bibliothèque IA** du shell Tauri :

1. Sélectionnez le dossier complet Faster-Whisper/CTranslate2 (aucune copie des poids n’est faite).
2. L’inspection vérifie les fichiers requis pour ce premier moteur (`model.bin`, `config.json`, `tokenizer.json`, `vocabulary.*`), leur lisibilité/taille, les JSON et la disponibilité des dépendances.
3. **Charger le modèle** initialise `WhisperModel` sur CPU (`int8`, un worker). L’état « Chargé » n’est attribué qu’après le retour réussi de l’initialisation native.
4. **Tester une transcription** demande un fichier audio local et itère les segments d’inférence avant d’afficher le texte. L’audio n’est ni téléversé ni copié.
5. **Décharger** libère la référence du moteur; quitter VOXORA termine également le processus isolé. Retirer un dossier de la bibliothèque ne supprime jamais les fichiers source.

Une validation de fichiers ne prouve pas qu’un modèle fonctionne : seul le chargement moteur, puis une transcription de test, vérifient ces étapes. Les anciens manifestes JSON importés restent dans l’ancien stockage local et ne sont pas traités comme des modèles exécutables.

## Installation et développement

Le bundle Windows produit par GitHub Actions embarque un exécutable moteur autonome construit avec PyInstaller et Faster-Whisper/CTranslate2. Aucun poids de modèle n’est inclus dans l’installateur. La compilation CI installe `model_engine/requirements.txt`, construit l’exécutable avec PyInstaller et exécute son autodiagnostic avant le bundle Tauri.

Pour le développement local, démarrer le récepteur audio et Vite comme indiqué plus bas. Les commandes du moteur dans `tauri dev` lancent le worker Python depuis `model_engine/voxora_engine.py`. Pour autoriser le chargement réel local, installez les dépendances avec `python -m pip install -r model_engine/requirements.txt`; les poids et l’audio de test doivent être fournis séparément.

L’environnement courant ne fournit pas Rust/Cargo ni les dépendances Faster-Whisper, alors la compilation Tauri et l’inférence réelle doivent être vérifiées par la CI Windows et sur un PC ayant le runtime/modèle. Aucun modèle volumineux n’est téléchargé par les tests du dépôt.

## Tests

- `cd apps/desktop && npm test && npm run build` — tests de domaine et compilation TypeScript/React.
- `python -m unittest discover -s model_engine -p 'test_*.py' -v` — fixtures de dossiers, fichiers absents/illisibles, JSON incompatibles; le test réel est ignoré tant que des chemins explicites ne sont pas fournis.
- Pour le test réel opt-in, installer les dépendances, puis définir `VOXORA_TEST_MODEL_DIR` vers un modèle complet et `VOXORA_TEST_AUDIO` vers un fichier audio avant de lancer la même commande Python. Ce test charge le modèle, exécute l’inférence et vérifie le déchargement.

## Limites de cette étape

- Seul Faster-Whisper / CTranslate2 est intégré. OPUS-MT/Transformers, Piper/ONNX Runtime et Silero VAD ne sont pas encore implémentés.
- Les téléchargements, reprises, empreintes officielles et installation vers un répertoire central `VOXORA-MODELS` restent à faire. Le gestionnaire conserve uniquement le chemin du dossier externe choisi.
- La liste structurelle de fichiers est un précontrôle; la compatibilité binaire complète est finalement validée par la tentative de chargement CTranslate2. Les modèles cryptés, incomplets, en format différent ou dépendant d’un tokenizer absent échoueront explicitement au chargement.
- Le contrôle de volume audio existant reste limité à l’onglet capturé; le moteur ASR n’est pas encore relié au flux audio live du Studio.
