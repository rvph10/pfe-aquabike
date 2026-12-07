-- Schéma PFE : réservations aquatiques (PostgreSQL 13+)
-- Référence lisible. Les tables réelles sont créées par les migrations EF Core (backend/src/Kineline.Api/Data/Migrations).

CREATE TYPE role_employe AS ENUM ('admin', 'secretaire', 'accueil');
CREATE TYPE statut_seance AS ENUM ('planifiee', 'annulee');
CREATE TYPE statut_abonnement AS ENUM ('en_attente_paiement', 'en_file', 'actif', 'suspendu', 'epuise', 'expire', 'rembourse');
CREATE TYPE moyen_paiement AS ENUM ('en_ligne', 'virement', 'qr_code', 'especes');
CREATE TYPE statut_paiement AS ENUM ('en_attente', 'valide', 'annule');
CREATE TYPE statut_reservation AS ENUM ('confirmee', 'annulee');
CREATE TYPE presence AS ENUM ('non_pointe', 'present', 'absent');
CREATE TYPE statut_attente AS ENUM ('en_attente', 'notifiee', 'confirmee', 'expiree', 'retiree');
CREATE TYPE statut_suspension AS ENUM ('demandee', 'acceptee', 'refusee');
CREATE TYPE canal_notification AS ENUM ('email', 'sms', 'in_app');
CREATE TYPE type_notification AS ENUM ('seance_annulee', 'place_libre', 'rappel_seance', 'relance_inactif', 'fin_abonnement', 'paiement_attendu', 'paiement_valide', 'suspension_decidee');
CREATE TYPE statut_notification AS ENUM ('en_attente', 'envoyee', 'echec');

-- Compte ASP.NET Core Identity. Connexion par code email : password_hash reste vide.
-- nom et prenom sont vides entre la première connexion et la saisie du profil.
CREATE TABLE utilisateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom varchar(80),
  prenom varchar(80),
  email varchar(256),
  telephone varchar(20),
  cree_le timestamptz NOT NULL DEFAULT now(),
  user_name varchar(256),
  normalized_user_name varchar(256) UNIQUE,
  normalized_email varchar(256) UNIQUE,
  email_confirmed boolean NOT NULL DEFAULT false,
  password_hash text,
  security_stamp text,
  concurrency_stamp text,
  phone_number_confirmed boolean NOT NULL DEFAULT false,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  lockout_end timestamptz,
  lockout_enabled boolean NOT NULL DEFAULT false,
  access_failed_count integer NOT NULL DEFAULT 0
);
-- Identity crée aussi utilisateur_claim, utilisateur_login et utilisateur_jeton (inutilisées pour l'instant).

CREATE TABLE client (
  utilisateur_id uuid PRIMARY KEY REFERENCES utilisateur(id) ON DELETE CASCADE,
  date_naissance date NOT NULL,
  adresse varchar(200) NOT NULL,
  date_inscription date NOT NULL DEFAULT current_date,
  notification_email boolean NOT NULL DEFAULT true,
  notification_push boolean NOT NULL DEFAULT false,
  CHECK (notification_email OR notification_push)
);

CREATE TABLE employe (
  utilisateur_id uuid PRIMARY KEY REFERENCES utilisateur(id) ON DELETE CASCADE,
  role role_employe NOT NULL,
  actif boolean NOT NULL DEFAULT true
);

-- Codes de connexion : haché (HMAC), valable 10 minutes, 5 essais, usage unique.
CREATE TABLE code_connexion (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email varchar(256) NOT NULL,
  code_hash bytea NOT NULL,
  cree_le timestamptz NOT NULL,
  expire_le timestamptz NOT NULL,
  essais integer NOT NULL DEFAULT 0,
  utilise_le timestamptz
);
CREATE INDEX ON code_connexion (email, cree_le);

CREATE TABLE notification (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  utilisateur_id uuid NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  type type_notification NOT NULL,
  canal canal_notification NOT NULL,
  contenu text NOT NULL,
  statut statut_notification NOT NULL DEFAULT 'en_attente',
  envoyee_le timestamptz
);

CREATE TABLE appareil_push (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  utilisateur_id uuid NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  jeton varchar(200) NOT NULL UNIQUE,
  enregistre_le timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE activite (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nom varchar(60) NOT NULL UNIQUE,
  description text,
  capacite smallint NOT NULL CHECK (capacite > 0),
  duree_minutes smallint NOT NULL DEFAULT 45,
  actif boolean NOT NULL DEFAULT true
);

CREATE TABLE creneau (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activite_id bigint NOT NULL REFERENCES activite(id),
  jour_semaine smallint NOT NULL CHECK (jour_semaine BETWEEN 1 AND 7),
  heure_debut time NOT NULL,
  jours_avant_limite smallint NOT NULL DEFAULT 0,
  heure_limite time NOT NULL,
  actif boolean NOT NULL DEFAULT true
);

CREATE TABLE seance (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activite_id bigint NOT NULL REFERENCES activite(id),
  creneau_id bigint REFERENCES creneau(id),
  debut timestamptz NOT NULL,
  fin timestamptz NOT NULL,
  capacite smallint NOT NULL CHECK (capacite > 0),
  limite_annulation timestamptz NOT NULL,
  statut statut_seance NOT NULL DEFAULT 'planifiee',
  motif_annulation text,
  UNIQUE (activite_id, debut),
  CHECK (fin > debut)
);

CREATE TABLE fermeture (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  date_debut date NOT NULL,
  date_fin date NOT NULL,
  motif varchar(120),
  CHECK (date_fin >= date_debut)
);

CREATE TABLE formule (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activite_id bigint NOT NULL REFERENCES activite(id),
  nom varchar(80) NOT NULL,
  nb_seances smallint CHECK (nb_seances > 0),
  validite_semaines smallint NOT NULL CHECK (validite_semaines > 0),
  prix numeric(7,2) NOT NULL CHECK (prix >= 0),
  est_essai boolean NOT NULL DEFAULT false,
  valable_des date NOT NULL DEFAULT current_date,
  actif boolean NOT NULL DEFAULT true
);

CREATE TABLE abonnement (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES client(utilisateur_id),
  formule_id bigint NOT NULL REFERENCES formule(id),
  achete_le timestamptz NOT NULL DEFAULT now(),
  date_debut date,
  date_fin date,
  nb_seances smallint,
  prix_paye numeric(7,2) NOT NULL CHECK (prix_paye >= 0),
  statut statut_abonnement NOT NULL DEFAULT 'en_attente_paiement',
  CHECK (date_fin >= date_debut)
);
CREATE INDEX ON abonnement (client_id, statut);

CREATE TABLE paiement (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  abonnement_id bigint NOT NULL REFERENCES abonnement(id),
  montant numeric(7,2) NOT NULL CHECK (montant <> 0),
  moyen moyen_paiement NOT NULL,
  statut statut_paiement NOT NULL DEFAULT 'en_attente',
  reference varchar(100),
  encaisse_par uuid REFERENCES employe(utilisateur_id),
  paye_le timestamptz
);

CREATE TABLE reservation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES client(utilisateur_id),
  seance_id bigint NOT NULL REFERENCES seance(id),
  abonnement_id bigint NOT NULL REFERENCES abonnement(id),
  statut statut_reservation NOT NULL DEFAULT 'confirmee',
  reservee_le timestamptz NOT NULL DEFAULT now(),
  annulee_le timestamptz,
  annulee_par_client boolean NOT NULL DEFAULT false,
  signalee boolean NOT NULL DEFAULT false,
  presence presence NOT NULL DEFAULT 'non_pointe',
  pointee_le timestamptz,
  pointee_par uuid REFERENCES employe(utilisateur_id),
  CHECK ((statut = 'annulee') = (annulee_le IS NOT NULL)),
  CHECK (statut = 'confirmee' OR presence = 'non_pointe')
);
CREATE UNIQUE INDEX ON reservation (client_id, seance_id) WHERE statut = 'confirmee';
CREATE INDEX ON reservation (seance_id, statut);

CREATE TABLE inscription_attente (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES client(utilisateur_id),
  seance_id bigint NOT NULL REFERENCES seance(id) ON DELETE CASCADE,
  inscrit_le timestamptz NOT NULL DEFAULT now(),
  statut statut_attente NOT NULL DEFAULT 'en_attente',
  notifiee_le timestamptz,
  expire_le timestamptz,
  jeton_hash varchar(64) UNIQUE
);
CREATE UNIQUE INDEX ON inscription_attente (client_id, seance_id) WHERE statut IN ('en_attente', 'notifiee');
CREATE INDEX ON inscription_attente (seance_id, inscrit_le);

CREATE TABLE suspension (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  abonnement_id bigint NOT NULL REFERENCES abonnement(id) ON DELETE CASCADE,
  date_debut date NOT NULL,
  date_fin date NOT NULL,
  motif text,
  statut statut_suspension NOT NULL DEFAULT 'demandee',
  decidee_par uuid REFERENCES employe(utilisateur_id),
  decidee_le timestamptz,
  CHECK (date_fin >= date_debut)
);

CREATE TABLE justificatif_medical (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  suspension_id bigint NOT NULL UNIQUE REFERENCES suspension(id) ON DELETE CASCADE,
  chemin_fichier text NOT NULL,
  type_mime varchar(100) NOT NULL,
  depose_le timestamptz NOT NULL DEFAULT now(),
  consentement_rgpd_le timestamptz NOT NULL,
  supprimer_apres date NOT NULL
);

CREATE TABLE prolongation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  abonnement_id bigint NOT NULL REFERENCES abonnement(id) ON DELETE CASCADE,
  semaines integer NOT NULL CHECK (semaines BETWEEN 1 AND 52),
  motif varchar(200) NOT NULL,
  accordee_par uuid NOT NULL REFERENCES employe(utilisateur_id),
  accordee_le timestamptz NOT NULL DEFAULT now()
);
