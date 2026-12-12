# Antomani Weight

Application web (PWA) de suivi de points : alimentation, sport, historique. Fonctionne hors-ligne, données stockées sur l'appareil.

**Règle unique : 1 point ≈ 80 kcal** (base d'aliments, scan IA, sport).

## Structure

```
index.html            page
css/style.css         styles
js/foods.js           base d'aliments (à enrichir ici)
js/app.js             logique : profil, suivi, sport, historique, sauvegarde
js/scan.js            scan photo avec Claude
js/sync.js            import des pas / calories (Raccourcis iOS, Tasker…)
sw.js                 service worker (hors-ligne)
manifest.webmanifest  installation sur l'écran d'accueil
icon-*.png            icônes
```

## Publier sur GitHub Pages

1. Crée un dépôt et envoie tout le contenu de ce dossier à la racine.
2. *Settings → Pages* → Source : branche `main`, dossier `/ (root)`.
3. L'app est disponible sur `https://<ton-user>.github.io/<depot>/`.
4. Sur iPhone : Safari → Partager → *Sur l'écran d'accueil*.

À chaque mise à jour, change `CACHE_VERSION` dans `sw.js` pour que les appareils récupèrent la nouvelle version.

## Scan photo (Claude)

- Menu **⚙️ Outils → Clé API Anthropic** : colle ta clé (`sk-ant-…`), choisis le modèle.
- La clé reste dans le `localStorage` de ton appareil. **Ne la mets jamais dans le code ni dans le dépôt.**
- Dans la console Anthropic, fixe une limite de dépense mensuelle.
- Chaque personne qui utilise ton app publique doit utiliser sa propre clé. Pour un usage ouvert à d'autres, passe plutôt par un petit proxy (Cloudflare Worker, etc.) qui garde la clé côté serveur.

## Import des pas

Une page web ne peut pas lire Apple Santé ni Google Fit. Solution : un Raccourci iOS (ou Tasker) envoie les pas à l'app.

- **Presse-papiers** (recommandé pour l'app installée sur iPhone) : le raccourci copie `steps=8000`, puis bouton *Importer depuis le presse-papiers*.
- **Lien** (Safari / Android) : ouvrir `https://…/index.html?steps=8000` (ou `&kcal=300`).

La valeur est le total du jour : une nouvelle synchro remplace la précédente. N'envoie pas pas **et** calories actives (double compte).

## Protéines

- Chaque aliment de la base a une estimation de protéines en grammes (champ `p` dans `js/foods.js`, valeurs approximatives à ajuster si besoin).
- Le suivi affiche le total du jour et l'objectif. Objectif automatique : 1,6 g par kg de poids ; tu peux le fixer toi-même dans *Profil → Objectif protéines*.
- Le scan IA estime aussi les protéines, et l'aliment personnalisé a un champ optionnel.
- Filtre « 💪 Riches en prot. » : aliments à 15 g ou plus, du plus riche au moins riche.

## Montre Garmin

Garmin a suspendu l'accès à son API développeur (Garmin Connect Developer Program) : une application personnelle ne peut pas s'y connecter directement. Le chemin qui fonctionne : Garmin Connect → Apple Santé (iPhone) ou Health Connect (Android) → Raccourci / Tasker → Antomani Weight (voir « Import des pas »). Active le partage dans l'app Garmin Connect.

## Sauvegarde

*Profil → Exporter* génère un fichier `.json` ; *Importer* le restaure. Pense à exporter de temps en temps : les données ne vivent que dans le navigateur.

## Avertissement

Outil indicatif, ne remplace pas l'avis d'un médecin ou d'un diététicien.
