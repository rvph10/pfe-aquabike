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

En développement, une base vide reçoit des données de test : activités, créneaux, formules, un client de démo, `client@kineline.test`, avec une carte Aquabike et une carte Aquapower actives, et un compte d'accueil, `accueil@kineline.test`, qui ouvre les écrans Clients et Vente, et un compte admin, `admin@kineline.test`. Le code de connexion arrive dans Mailpit.

Nouvelle migration :

```bash
cd backend && dotnet tool restore
dotnet ef migrations add NomDeLaMigration --project src/Kineline.Api --output-dir Data/Migrations
```

## Sur un téléphone

Installez Expo Go (App Store ou Play Store), puis, avec le téléphone sur le même Wi-Fi que le PC :

```bash
npm run mobile
```

Scannez le QR code avec l'appareil photo (iPhone) ou avec Expo Go (Android). L'app utilise l'API déployée, https://api.kineline.lab.upintown.dev : le code de connexion arrive dans le Mailpit déployé, https://mail.kineline.lab.upintown.dev. Le paiement en ligne se fait depuis le site web.

Pour utiliser l'API et les données de votre PC à la place :

```bash
npm run dev -- --lan
npm run mobile -- --local
```

`--lan` ouvre l'API au réseau local, `--local` donne à l'app l'adresse du PC sur le Wi-Fi. Le code de connexion arrive alors dans le Mailpit local, http://localhost:8025. Le pare-feu Windows doit laisser entrer le port 5000.

Les tests d'intégration lancent leur propre PostgreSQL avec Docker.

## Paiement en ligne (Stripe, mode test)

Les tests n'ont pas besoin de Stripe. Pour payer dans l'app, avec les clés de test d'un compte Stripe (moyens de paiement choisis dans son tableau de bord) :

```bash
dotnet user-secrets set "Stripe:SecretKey" "sk_test_..." --project backend/src/Kineline.Api
brew install stripe/stripe-cli/stripe && stripe login
dotnet user-secrets set "Stripe:WebhookSecret" "$(stripe listen --print-secret | grep -oE 'whsec_[A-Za-z0-9]+')" --project backend/src/Kineline.Api
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,payment_intent.succeeded,payment_intent.canceled --forward-to localhost:5000/stripe/webhook
```

Dans `frontend/.env` : `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...`. Carte de test : `4242 4242 4242 4242`. Sur téléphone, le paiement s'ouvre dans la fenêtre Stripe de l'app.
