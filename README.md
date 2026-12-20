# VOXORA AI

VOXORA AI vise le doublage vocal local et en direct de contenus web. Le dépôt démarre volontairement par la validation du trajet audio plutôt que par une interface factice.

## État actuel

- Architecture initiale et risques : [`docs/TECHNICAL_DESIGN.md`](docs/TECHNICAL_DESIGN.md).
- Application React/TypeScript et shell Tauri 2 : [`apps/desktop`](apps/desktop).
- Extension MV3 ciblant explicitement Microsoft Edge, avec archive de test créée par GitHub Actions : [`apps/browser-extension`](apps/browser-extension). La compilation Windows MSI/NSIS et les artefacts sont configurés dans [`.github/workflows/build-and-test.yml`](.github/workflows/build-and-test.yml).
- Prototype Chrome/Edge MV3 de capture explicite avec AudioWorklet : [`apps/browser-extension/prototype`](apps/browser-extension/prototype).
- Récepteur WebSocket de diagnostic, strictement local, avec validation du protocole, resampling PCM vers 16 kHz et commande live du volume source d’onglet : [`apps/audio-receiver-prototype`](apps/audio-receiver-prototype) et [`audio/processing/pcm-resampler.js`](audio/processing/pcm-resampler.js).

Le prototype vérifie le protocole et la logique de réception; l'essai réel de capture et de préservation du son doit se faire dans Chrome/Edge sous Windows avec une source vidéo non DRM. Il ne s'agit pas encore d'une application Tauri ni d'un moteur de doublage.

Voir le guide de test pour Windows dans [`apps/browser-extension/prototype/README.md`](apps/browser-extension/prototype/README.md).
