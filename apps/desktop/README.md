# VOXORA AI Desktop — prototype d’interface et shell Tauri

Cette étape ajoute un frontend React/TypeScript et un shell Windows Tauri 2. Le tableau de bord surveille le vrai endpoint `/api/health` du récepteur de transport. Les préférences de langue/décalage et les manifestes importés sont stockés localement. L’import d’un manifeste ne télécharge ni ne charge les poids du modèle.

## Lancer le frontend de développement

Dans un terminal, démarrer d’abord le récepteur :

```sh
cd apps/audio-receiver-prototype
npm ci
npm start
```

Dans un second terminal :

```sh
cd apps/desktop
npm ci
npm run dev
```

Vite relaie `/api/health` vers le récepteur local. Pour le shell Windows, exécuter `npm run tauri:dev` après avoir installé Rust et les prérequis Tauri Windows.

## Compilation automatisée

`.github/workflows/build-and-test.yml` lance les tests, compile le frontend sur Ubuntu, puis compile le shell et produit les bundles MSI/NSIS sur `windows-latest`. Les installateurs sont publiés comme artefact de workflow, pas automatiquement comme release publique.

## Limites explicites de cette phase

- L’application Tauri interroge l’état du récepteur prototype séparé; le serveur audio Node n’est pas encore intégré ni empaqueté dans l’installateur.
- Le shell ne contrôle pas encore la capture de l’extension; celle-ci reste déclenchée depuis son popup.
- Les moteurs ASR, traduction, TTS, mixage et overlay ne sont pas encore connectés.
- Les contrôles de langue et de décalage sont des préférences locales pour la suite, pas des commandes actives d’un moteur.
