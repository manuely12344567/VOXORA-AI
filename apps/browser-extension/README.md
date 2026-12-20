# VOXORA AI pour Microsoft Edge

L’extension du prototype est une extension **Manifest V3 Chromium**. Le même code fonctionne dans Microsoft Edge (Chromium) et dans Chrome; aucune API spécifique à Chrome n’est utilisée au runtime. L’installation Edge et la création de l’archive de test sont documentées ici.

## Installation de test dans Edge (Windows 10/11)

1. Téléchargez l’artefact `voxora-edge-extension` depuis le workflow GitHub Actions et extrayez `voxora-edge-extension.zip` dans un dossier accessible.
2. Dans Microsoft Edge, ouvrez `edge://extensions`.
3. Activez **Mode développeur**, choisissez **Charger l’extension décompressée** et sélectionnez le dossier extrait (celui qui contient directement `manifest.json`).
4. Démarrez le récepteur VOXORA local suivant [`apps/audio-receiver-prototype`](../audio-receiver-prototype/README.md), puis copiez son secret temporaire.
5. Ouvrez la vidéo dans Edge, gardez son onglet actif, ouvrez le popup VOXORA, collez le secret et cliquez **Capturer l’onglet actif**.
6. Vérifiez que l’audio continue. Le volume de retour de cet onglet peut être réglé dans VOXORA; cela ne change ni les autres applications Windows ni les échantillons envoyés au futur moteur de transcription.

Cette archive est destinée au chargement développeur/décompressé. Elle n’est pas signée et n’est pas publiée sur Microsoft Edge Add-ons. La capture et la préservation audio doivent encore être testées sur une machine Windows réelle; les sites protégés par DRM ne sont pas garantis.
