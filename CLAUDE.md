# Kineline : réservations aquatiques

Consignes communes de l'équipe pour Claude Code. Préférences perso : `CLAUDE.local.md` (ignoré par git).

App de réservation pour un centre de kiné (Tubize) : Aquabike, Aquagym senior, Aquapower.
Clients (dont des seniors), accueil (étudiant), admins.

## Stack et commandes

- `backend/` : ASP.NET Core .NET 10, EF Core + Npgsql, ASP.NET Core Identity (connexion par code email, pas de mot de passe)
- `frontend/` : React Native + Expo SDK 58, TypeScript, cible web + mobile
- PostgreSQL 16 et Mailpit via `docker compose up -d`

```bash
npm run dev    # tout lancer (scripts/dev.mjs) ; npm run stop pour les conteneurs
npm test       # dotnet test + typecheck
```

Avant de dire qu'un changement est fini : build + tests + typecheck passent.

## Pièges connus

- Paquets NuGet : rester en 10.x. Les versions 11 ne compilent pas avec net10.0.
- Expo change à chaque SDK : vérifier sur https://docs.expo.dev/versions/v58.0.0/ plutôt que de mémoire.
- `npx expo install` échoue (npm refuse `--allow-scripts`). Prendre la version dans `node_modules/expo/bundledNativeModules.json` et faire `npm install paquet@version`.
- Schéma de référence : `docs/sql/schema.sql`. Les vraies tables viennent des migrations EF Core.

## Git

- Jamais de commit, push ou PR sans qu'on le demande. Jamais de push sur `main` ni de force-push sur une branche partagée.
- Branches : `feat/reservation`, `fix/liste-attente`, `chore/ci`.
- Commits en anglais, Conventional Commits, sujet de 50 caractères max, impératif : `feat: add waiting list endpoint`.
- Pas de corps de commit, sauf si le pourquoi n'est pas évident (3 lignes max).
- Un commit = un changement logique. Pas de commit fourre-tout.
- Jamais de `Co-Authored-By`, de `Claude-Session`, de « Generated with », d'emoji ou de mention d'IA dans les commits, les PR, le code ou la doc.
- Description de PR : 2 à 4 lignes (quoi, pourquoi, comment tester). Pas de titres, pas de listes à cocher, pas de résumé fichier par fichier.

## Code

- Suivre le style et les patterns déjà présents. Lire le code voisin avant d'écrire.
- Code et noms en anglais, textes de l'interface en français.
- Pas de commentaire qui répète le code. Un commentaire seulement pour un pourquoi non évident.
- Pas de bannières de section, de logs de debug oubliés, de code mort, de fichiers inutilisés.
- Pas d'abstraction « pour plus tard » : pas d'interface à une seule implémentation, pas de helpers génériques non demandés.
- Pas de try/catch qui avale les erreurs, pas de vérifications défensives inutiles.
- Ne pas ajouter de dépendance sans demander.
- Faire le changement demandé, rien de plus. Proposer le reste au lieu de le faire.

## Design (repris de kineline.be)

Référence : la maquette de connexion (lien sur le Discord du groupe).
Les valeurs vivent dans un seul fichier, `frontend/src/theme.ts`. Jamais de couleur ou de taille en dur dans un écran.

- Couleurs :
  - `primary` #005057 (bleu canard), `primaryDark` #043A3F, `primarySoft` #7EBEC5
  - `accent` #E0FE08 (jaune citron) : boutons principaux et étiquettes uniquement, jamais pour du texte sur fond blanc
  - `text` #1F3437, `muted` #5C6A6C, `border` #C5D3D4, `surface` #FFFFFF, `surfaceAlt` #F0F0F0, `error` #B42318
- Police : Poppins 400 (texte), 600 (labels, liens), 800 (titres, boutons).
- Titres : 800, MAJUSCULES, couleur `primary`, interligne 1.0 (38 px sur téléphone, 54 px sur ordinateur).
- Texte : 16–17 px, interligne 1.55, couleur `muted`. Petits textes : 13–14 px.
- Bouton principal : fond `accent`, texte `primary` 800 en majuscules, hauteur 54–56 px, angles droits. Au survol ou à l'appui, les couleurs s'inversent (fond `primary`, texte `accent`).
- Champ : bordure 1.5 px `border`, angles droits, hauteur 54–56 px, label au-dessus (14 px, 600, `primary`). Focus : contour 2 px `primary`. Erreur : bordure et message `error` sous le champ.
- Lien secondaire : 14 px, 600, `primary`, souligné.
- Étiquette : fond `accent`, texte `primary` 11–12 px, 700, majuscules, espacement 0.08em.
- Espacements : 4, 8, 14, 16, 22, 28, 44, 56. Zones tactiles d'au moins 44 px. Contraste d'au moins 4.5:1.
- Images : vraies photos du centre (bassin, cours). Logo et badge « Unique dans votre région » repris du site.
- Textes de l'interface : vouvoiement, concrets et courts (« Recevoir mon code », pas « Continuer »).
- Interdits : dégradés, ombres portées, coins arrondis, glassmorphism, emoji, icônes décoratives partout, illustrations génériques, violet ou indigo, cartes avec bordure colorée à gauche, chiffres ou textes de remplissage.

Exception pour l'app téléphone (iOS et Android) : elle suit les codes d'iOS plutôt que ceux du site.
- Mêmes couleurs et même police. Coins arrondis (`radius` de `theme.ts`), titres et boutons sans majuscules forcées, listes groupées comme les Réglages d'iOS.
- Composants de base en version téléphone dans des fichiers `.native.tsx` (`Button`, `TextField`, `Title`…) ; un écran propre à l'app aussi (`index.native.tsx`).
- Contrôles natifs quand ils existent : barre d'onglets, en-têtes, feuilles, boîtes de confirmation (`Alert`), clavier adapté au champ.

## Conventions du code

Backend (`backend/src/Kineline.Api`) :
- Une fonctionnalité = un dossier `Features/<Nom>/` avec ses endpoints Minimal API (`Map<Nom>Endpoints`). Pas de controllers.
- Erreurs : `ApiProblem.Create(status, ErrorCodes.X, "Message en français")`. Codes en snake_case simple (`code_expired`), ajoutés dans `Common/ErrorCodes.cs` ET dans `ErrorCode` de `frontend/src/api/client.ts`. Les erreurs du framework (404, 400, 500) reçoivent un code automatiquement.
- Limitation des requêtes : choisir une politique de `RateLimitPolicies` (`.RequireRateLimiting(...)`). Il y a déjà une limite globale.
- Heure : injecter `TimeProvider`, jamais `DateTime.Now` ni `DateTime.UtcNow`. Stocker en UTC, convertir en Europe/Brussels pour l'affichage et les limites.
- Emails : `EmailQueue.Enqueue(...)`, jamais d'envoi direct dans une requête.
- Base : modifier les entités, puis créer une migration (`dotnet ef migrations add`). Noms en snake_case automatiques.
- Tests d'intégration : `[Collection(nameof(ApiCollection))]` + `ApiFactory`. `factory.Emails.NextAsync()` récupère le dernier email envoyé.
- Ne jamais logger d'email complet, de code ou de jeton.

Frontend (`frontend/src`) :
- Écrans dans `src/app` (Expo Router), composants dans `src/components`, appels API via `api()` de `src/api/client.ts`.
- Réutiliser `Button`, `LinkButton`, `TextField`, `Tag`, `Title` avant de créer un composant.
- Erreurs API : `ApiError` (`status`, `code`, `message`) ; afficher `message`, décider sur `code`.
- Session : `useAuth()` (`status`, `roles`, `signOut`…). `api()` ajoute le jeton et rafraîchit la session sur une 401 : ne jamais gérer les jetons dans un écran.
- Écrans protégés : `Stack.Protected` dans `src/app/_layout.tsx`.

Auth (backend) :
- Connexion par code email (`Features/Auth`). Jeton d'accès 15 min, session 30 jours : cookie HttpOnly sur le web (`X-Client: web`), corps de réponse sur mobile.
- Rôles lus dans `client` / `employe` à chaque connexion et refresh. Protéger une route : `.RequireAuthorization()` ou `.RequireAuthorization(Policies.Staff)`.
- Utilisateur connecté : `users.GetUserId(principal)`.

## Docs et textes

- Ne pas créer de fichier Markdown (résumé, plan, NOTES, CHANGES) sans demande.
- README court : quoi, comment lancer, comment tester. Pas de badges.
- Phrases simples et factuelles. Pas de tirets cadratins, pas de « robuste », « fluide », « complet », « tirer parti ».
