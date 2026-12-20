# VOXORA AI — architecture technique initiale

**État :** phase 0 (architecture) et squelette de prototype phase 1. Ce document distingue les capacités établies des hypothèses à vérifier sur Windows.

## Faisabilité et risques

Le scénario est réalisable sur Windows 10/11 avec Tauri 2, une extension Chromium MV3 et un service natif local. `chrome.tabCapture` requiert un geste explicite de l'utilisateur et capture l'onglet courant. Après capture, Chromium ne renvoie plus automatiquement son audio aux haut-parleurs : l'extension doit relier le flux capturé à `AudioContext.destination` pour préserver la lecture originale. L'extension fournie fait ce routage dans un document offscreen persistant et insère un AudioWorklet d'observation dans ce chemin.

Le prototype transporte du PCM mono signé 16 bits à la fréquence native de l'AudioContext (généralement 48 kHz). C'est simple à valider et sans codec, mais consomme environ 96 ko/s par onglet à 48 kHz, hors WebSocket. Le récepteur du prototype applique maintenant un resampler streaming à interpolation linéaire vers 16 kHz, avec continuité de phase entre paquets et remise à zéro après une perte détectée. C'est une étape de préparation ASR testée, pas encore un filtre anti-repliement de qualité production; cette qualité et son coût CPU devront être benchmarkés. La reconnaissance n'est pas exécutée dans l'extension. La latence totale de traduction/doublage dépendra surtout du VAD, des fenêtres ASR, du moteur local et du dispositif de sortie.

Risques et limites à tester sur matériel Windows réel :

- l'autorisation tabCapture, la reprise après veille, les changements d'onglet et la fermeture de Chrome;
- la compatibilité réelle de capture avec les sites et les protections DRM (aucune compatibilité universelle n'est promise);
- le routage vers `AudioContext.destination` sur différentes sorties et le comportement du volume/mute;
- la charge CPU, les buffers perdus et la latence sous charge;
- la sécurité du service local, le cycle de vie Tauri et l'installateur/signature;
- faster-whisper, Argos/OPUS-MT, Kokoro/Piper et leurs vitesses/répartition mémoire sur i5/8 Go. Aucun benchmark ni choix de moteur par défaut n'est déclaré à ce stade.

## Contrats de modules

Les frontières sont versionnées et indépendantes des implémentations. Les appels longs passent par tâches asynchrones et propagent annulation, timestamps et métriques.

```text
AudioSource -> AudioFrame -> AudioBuffer/VAD -> TranscriptionProvider
  -> TranscriptSegment -> TranslationProvider -> TranslationSegment
  -> SpeechSynthesisProvider -> TimedPcmSegment -> PlaybackQueue -> AudioMixer
```

- **AudioFrame** : `session_id`, `sequence`, `capture_time`, `sample_rate`, `channels`, `format`, `samples`. Les trous de séquence sont comptés; les files ont une limite et une politique explicite de rejet des plus anciens segments.
- **TranscriptionProvider** : `load(model_ref)`, `transcribe(audio, language_hint, context, cancellation) -> segments`. Les segments incluent début/fin, langue, stabilité/confiance et identifiant de révision.
- **TranslationProvider** : `translate(text, source, target, context, cancellation) -> text`. La mémoire de contexte est bornée par session; le provider n'impose pas un moteur.
- **SpeechSynthesisProvider** : `synthesize(text, language, voice, rate, cancellation) -> PCM + format + durée`.
- **PlaybackQueue / AudioMixer** : cible finale = lecture horodatée avec `original_volume`, `dub_volume`, mute, ducking, périphérique, délai et état. Dans le prototype, seul `original_volume`/mute est réellement appliqué par un GainNode au retour audible de l’onglet; le PCM envoyé à l’ASR est pris avant ce gain. La piste `dub_volume`, le ducking et le choix de périphérique attendent la sortie TTS. L'audio traduit ne rejoint jamais la source d'entrée ASR.
- **ModelManager** : manifeste local validé (`id`, tâche, format, version, licence, fichiers, empreintes, exigences), import explicite, validation isolée et chargement/déchargement. Aucun téléchargement implicite.
- **Transport** : WebSocket sur loopback uniquement, messages de contrôle JSON et audio binaire versionné. Le prototype utilise un secret temporaire de jumelage saisi explicitement. En production, Tauri devra créer/renouveler le secret et n'écouter que sur `127.0.0.1`/`::1`, contrôler l'origine et limiter taille/débit.

## Organisation proposée

```text
apps/
  desktop/                 Tauri 2 + React/TypeScript (plus tard)
  browser-extension/       MV3; capture hors écran; aucun moteur IA
  audio-receiver-prototype/ serveur WebSocket de validation du transport
engines/
  contracts/               contrats providers et événements
  transcription/           adaptateurs faster-whisper, VAD
  translation/             adaptateurs Argos, OPUS-MT
  speech/                  adaptateurs Kokoro ONNX, Piper
 audio/
  capture/ processing/ mixer/ synchronization/
model-manager/
shared/                     schémas versionnés, erreurs, télémétrie
 tests/                     tests de contrat, audio et scénarios de longue durée
docs/
```

Le serveur Node présent est uniquement un banc de validation du transport; il ne remplace pas l'application Tauri. La séparation est intentionnelle afin de valider la capture/transport avant d'ajouter une UI décorative ou les modèles lourds.

## Dépendances et décisions provisoires

- Extension : Chrome/Edge MV3, `tabCapture`, `offscreen`, `AudioWorklet`, WebSocket natif. Pas de bibliothèque tierce.
- Prototype récepteur : Node.js 20+ et `ws`; strictement loopback et limité en taille.
- Application : Tauri 2 (Rust) + React/TypeScript; serveur WebSocket Rust intégré au cycle de vie Tauri, préféré au processus Python séparé pour le produit Windows.
- IA (à benchmarker avant décision) : faster-whisper + VAD; Argos Translate et OPUS-MT interchangeables; Kokoro ONNX et Piper comparés. Les paquets, modèles et licences seront épinglés dans leur phase d'intégration.
- Capture système WASAPI : phase ultérieure, distincte de la capture d'onglet et désactivée tant qu'elle n'est pas testée.

## Vérification phase 1

Le dépôt contient l'extension minimale et un récepteur de diagnostic. Sur Windows, charger `apps/browser-extension/prototype` comme extension décompressée, démarrer le récepteur, saisir le secret d'affichage, puis cliquer « Capturer l'onglet actif » pendant une vidéo. Vérifier l'audio original au casque/haut-parleurs et les compteurs/paquets dans le terminal. Cette vérification manuelle Windows n'a pas été exécutée dans cet environnement Linux; les tests automatisés ne simulent pas Chrome, le son ni le comportement DRM.
