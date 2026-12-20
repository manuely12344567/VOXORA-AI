# Extension Microsoft Edge / Chrome — prototype de capture

Cette extension MV3 (Chrome/Edge 116+) capte **uniquement l'onglet actif après action explicite**. Elle met en place un document offscreen, récupère le flux avec `tabCapture`, recopie le son vers `AudioContext.destination` et transmet une copie PCM mono au récepteur de diagnostic sur `127.0.0.1:8765`.

## Essai sur Windows 10/11

1. Installer Node.js 20 ou plus récent.
2. Dans `apps/audio-receiver-prototype`, lancer `npm ci`, puis `npm start`. Garder le terminal ouvert et copier le secret temporaire imprimé.
3. Ouvrir `chrome://extensions` ou `edge://extensions`, activer le mode développeur puis « Charger l'extension non empaquetée ». Sélectionner le dossier `apps/browser-extension/prototype`.
4. Démarrer une vidéo non protégée, laisser l'onglet vidéo sélectionné, ouvrir l'extension, coller le secret et cliquer **Capturer l'onglet actif**.
5. Confirmer que la vidéo reste audible. Le terminal doit annoncer le jumelage et afficher des paquets reçus toutes les cinq secondes. Cliquer **Arrêter la capture** pour finir.

Aucune trame audio n'est conservée sur disque. Le récepteur n'écoute que sur l'interface loopback IPv4 et n'autorise qu'une session; le secret est généré à chaque lancement et le transport ne quitte pas la machine. Ce prototype n'est pas encore le service Tauri, ne mélange pas la voix doublée et ne contrôle pas les volumes.

Si l'extension est rechargée, relancer la capture depuis son popup. Les sites DRM, les changements d'onglet, les sorties audio particulières et les interruptions doivent faire l'objet de tests matériels; leur prise en charge n'est pas garantie.
