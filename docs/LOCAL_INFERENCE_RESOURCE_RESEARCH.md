# Analyse des pistes de gestion mémoire pour VOXORA AI

État : revue des sources GitHub fournies par l’utilisateur et définition d’une adaptation ciblée. Cette note ne prétend pas reproduire les résultats de performance publiés par ces projets.

## Soup

Source : [MakazhanAlpamys/Soup](https://github.com/MakazhanAlpamys/Soup), licence déclarée Apache-2.0.

Soup est avant tout un outil de fine-tuning/post-training. Son mode `stream_layers` décrit le transfert d’une couche de base figée à la fois depuis la RAM vers de petits buffers GPU; deux buffers permettent de chevaucher copie et calcul. Il garde les petits états d’adaptation sur le GPU. Cette stratégie économise de la VRAM pendant l’entraînement, au prix de transferts et parfois de relectures de poids.

**Ce n’est pas un moteur d’inférence temps réel général.** Le mécanisme vise des couches de décodeurs Transformer entraînées avec PyTorch/CUDA. Il ne sait pas directement répartir les poids des formats Faster-Whisper/CTranslate2, MarianMT/PyTorch et Piper/ONNX de VOXORA. Le copier en bloc ajouterait une couche importante et ne réglerait ni le découpage audio ni le retour TTS.

## Magnitude

Source : [magnitudedev/magnitude](https://github.com/magnitudedev/magnitude), licence déclarée Apache-2.0.

Magnitude est bien un moteur d’inférence, mais son approche de stockage à plusieurs niveaux vise principalement des grands modèles de langage clairsemés de type MoE en GGUF. Le moteur place les experts et les états selon les capacités mesurées, prévoit les experts qui seront utilisés, puis tente de les précharger depuis SSD → RAM → accélérateur. Son architecture sépare le moteur numérique, le service/résidence des modèles et l’évaluation/coût matériel.

**Cette mécanique n’est pas directement applicable à nos trois moteurs actuels.** Nos modèles ne sont pas des experts GGUF; ils s’exécutent via trois bibliothèques natives différentes. L’accès au SSD sur le chemin de chaque phrase risquerait d’ajouter de la latence, et les noyaux spécifiques de Magnitude ne remplacent pas les backends CTranslate2, Transformers ou ONNX.

## Adaptation retenue pour le premier jalon

- Un modèle resident par rôle (ASR, traduction, TTS), chacun chargeable/déchargeable séparément : les modèles déjà chargés restent prêts pendant le chargement d’un autre.
- Admission mémoire vérifiée avant chaque chargement, avec échec explicite sans décharger les rôles déjà résidents.
- Un seul worker CPU séquentiel : ASR → traduction → TTS; les poids peuvent rester en mémoire, mais trois inférences ne sont pas lancées simultanément. Cela reprend l’idée de résidence et d’ordonnancement, sans prétendre implémenter le cache SSD prédictif de Magnitude.
- Le premier essai complet est un fichier audio court et réel. Il mesure les durées de chaque étape sur la machine de l’utilisateur avant de fixer une cadence ou un parallélisme pour l’audio live.

## Mesures nécessaires avant la promesse « i3/i5, 8 Go »

Sur le PC cible, mesurer le pic RAM pendant le chargement séquentiel des trois modèles, la RAM résidente après chargement, et les latences ASR/Marian/Piper sur plusieurs extraits représentatifs. Pour du live, il faudra ensuite vérifier que le temps de traitement soutenu ne dépasse pas la durée audio entrante et que la file de segments ne croît pas. Aucun de ces résultats matériels réels n’est encore connu; la compilation et les tests synthétiques ne les remplacent pas.

La prochaine étape distincte est la session guidée et la liaison du flux PCM numéroté de l’extension au worker de pipeline. La capture actuelle et le test fichier ne suffisent pas à confirmer un doublage YouTube en direct.
