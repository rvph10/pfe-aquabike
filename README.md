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
docker compose up -d                          # PostgreSQL + Mailpit (http://localhost:8025)
dotnet run --project backend/src/Kineline.Api # API sur http://localhost:5000
cd frontend && npm install && npm run web     # app sur http://localhost:8081
```

## Tests

```bash
dotnet test backend
cd frontend && npm run typecheck
```
