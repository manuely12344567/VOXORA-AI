# 05 — Besoins matériels & profils automatiques — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

## 1. Détection au premier lancement (Windows)

Au démarrage, `hw_probe` (Rust, via `sysinfo` + `wmi`/`windows` crate) lit :
- Nombre de cœurs logiques et physiques, archi (x86_64), fréquence base.
- RAM totale + RAM libre.
- Disque libre sur `%LOCALAPPDATA%`.
- Présence d'accélération : AVX2 (quasi universel), AVX-512, instructions F16, **GPU détecté** (pour DirectML *optionnel* uniquement — jamais requis).
- Permissions : peut-on installer un *audio device* (Virtual Cable) ? Admin dispo ?
- Version et build Windows (pour savoir si `AUDIOCLIENT_PROCESS_LOOPBACK`, Win 10 2004+, est dispo).

Résultat → un **score** qui sélectionne ECO / BALANCED / QUALITY ; l'utilisateur peut forcer un profil dans Settings.

## 2. Profils

| Profil | RAM libre | Cœurs | Disque | Modèles chargés | Attente latence E2E* |
|---|---|---|---|---|---|
| **ECO** | ≥ 4 Go | 4 | ≥ 10 Go | Moonshine Tiny/Small + opus-mt INT8 + Piper low | 3–5 s |
| **BALANCED** | ≥ 8 Go | 6–10 | ≥ 20 Go | Moonshine Small + Parakeet INT8 (à la demande) + opus-mt + Piper medium | 1,5–2,8 s |
| **QUALITY** | ≥ 16 Go | ≥ 12 | ≥ 40 Go | Moonshine Medium + Parakeet + opus-mt + Piper medium **ou** Kokoro | < 1,5 s (Kokoro sinon) |
| **AUTO** | — | — | — | = meilleur profil viable selon détection | variable |

*Latences « à mesurer », jamais garanties (cf. 03_Benchmark, 04_Pipeline §5).

### Maximisation RAM : jamais de surcharge

- **Un seul ASR + un seul MT + une seule voix TTS** chargés simultanément. Moonshine (actif) **ou** Parakeet (confirmation) — Parakeet n'est chargé que si le segment le justifie et que RAM > 10 Go.
- Kokoro (QUALITY) n'est proposé que si ≥ 8 cœurs ET RAM > 16 Go (sinon il sature et dégrade tout le système).
- Si RAM libre < 1 Go pendant le run → supervisor bascule silencieusement ECO et libère les modèles lourds (sauvegarde de la session en cours).
- Budget RAM typique (BALANCED) : Moonshine ~350 Mo + opus-mt ~300 Mo + Piper ~200 Mo + runtimes ~400 Mo + OS ≈ **1,8–2,4 Go** → confortable sur 8 Go libres.

## 3. Prérequis minimaux (planche de bord de l'installateur)

| Élément | Minimum | Recommandé |
|---|---|---|
| OS | Windows 10 64 bits (1903+) | Windows 11 23H2 |
| CPU | 4 cœurs x86_64, AVX2 | 8+ cœurs, AVX2 |
| RAM | 8 Go (4 libres) | 16 Go |
| Disque | 5 Go libres (modèles de base) | 30 Go (tous modèles + QUALITY) |
| Réseau | Pour le 1ᵉʳ téléchargement des modèles | — (hors-ligne ensuite) |
| GPU | Aucun requis | Optionnel (DirectML, accélération non bloquante) |
| Droits | Utilisateur standard suffit | Admin recommandé pour Virtual Cable |

## 4. Coût disque par modèle (pour le Model Manager)

| Modèle | Taille disque | RAM chargé |
|---|---|---|
| Moonshine Small INT8 | ~250 Mo | ~350 Mo |
| Parakeet 0.6B INT8 | ~640 Mo | ~750 Mo |
| opus-mt-en-fr INT8 | ~85 Mo | ~300 Mo |
| Piper siwis-medium | ~64 Mo | ~200 Mo |
| Kokoro-82M | ~326 Mo | ~1 200 Mo |
| **Total base (BALANCED)** | **~1,0 Go** | **~1,6 Go** |
| **Total QUALITY (avec Kokoro)** | **~2,0 Go** | **~3,3 Go** |

## 5. Mode secours (capture indisponible)

Si WASAPI Loopback échoue (périphérique non compatible, session non interactive, RDP) :
1. Tentative capture ciblée par processus (si Win 10 2004+).
2. Sinon **capture micro** avec AEC3 (WebRTC) + avertissement « doublage micro : parlez près du micro ».
3. Sinon mode **Sous-titres par import fichier** (glisser-déposer un audio) — l'app reste utile sans capture live.
L'utilisateur choisit toujours ; aucune capture ne démarre sans consentement explicite.

## 6. Recommandation de build cible (matrice de test)

Pour valider la viabilité « CPU only », nos builds de test couvrent :
- **Pire cas** : i3-6100 (2c/4t), 4 Go RAM → doit au moins tourner en ECO (objectif : sous-titres fluides, TTS acceptable).
- **Cible marché** : i5/Ryzen 5, 8–16 Go → BALANCED, expérience doublage complète.
- **Haut de gamme** : i7/Ryzen 7, 32 Go → QUALITY + Kokoro optionnel.
