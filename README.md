# Kineline

Application de réservation pour les cours aquatiques de Kineline (Tubize) : Aquabike, Aquagym senior et Aquapower.

Projet de fin d'études, BIN3190, Haute École Léonard de Vinci.

## Stack

- `frontend/` : React Native + Expo (web et mobile)
- `backend/` : ASP.NET Core (.NET 10), EF Core, ASP.NET Core Identity
- PostgreSQL, Mailpit pour les emails en développement, Stripe en mode test

## Lancer le projet

Prérequis : .NET 10 SDK, Node 22+, Docker.

```bash
npm run dev    # PostgreSQL, Mailpit, API et app web
npm run stop   # arrête PostgreSQL et Mailpit
npm test       # tests backend + typecheck frontend
```

- API : http://localhost:5000
- App : http://localhost:8081
- Emails (Mailpit) : http://localhost:8025

`Ctrl+C` arrête l'API et l'app. Les migrations sont appliquées au démarrage de l'API.

En développement, une base vide reçoit des données de test : activités, créneaux, formules et un client de démo, `client@kineline.test`, avec une carte Aquabike et une carte Aquapower actives. Le code de connexion arrive dans Mailpit.

Nouvelle migration :

```bash
cd backend && dotnet tool restore
dotnet ef migrations add NomDeLaMigration --project src/Kineline.Api --output-dir Data/Migrations
```

Sur un téléphone (Expo Go), copiez `frontend/.env.example` en `frontend/.env` et remplacez `localhost` par l'adresse IP du PC.

Les tests d'intégration lancent leur propre PostgreSQL avec Docker.
