-- Données de test : PFE réservations aquatiques
-- Horaires : site kineline.be et présentation du client. Tarifs actuels : site kineline.be ;
-- tarifs de la présentation supposés valables dès 2027 (à confirmer).
-- Personnes, emails et adresses : fictifs.
-- Démo centrée sur le lundi 7 décembre 2026 (Aquabike 18h30 complet + liste d'attente).

BEGIN;

-- ---------- Activités ----------
INSERT INTO activite (id, nom, description, capacite, duree_minutes, actif) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Aquabike',         'Vélo dans le bassin, cours collectif de 45 minutes', 16, 45, true),
  (2, 'Aquagym senior',   'Gym aquatique douce pour les 60 ans et plus',        16, 45, true),
  (3, 'Aquapower',        'Cours aquatique intensif',                            16, 45, true),
  (4, 'Pilates reformer', 'Projet futur : séances sur machines Reformer',        10, 45, false);

-- ---------- Employés : 2 admins, 1 étudiant à l'accueil, 6 coachs (fictifs) ----------
-- Connexion par code envoyé par email (ASP.NET Core Identity) : pas de mot de passe en base.
INSERT INTO utilisateur (id, nom, prenom, email, telephone) VALUES
  ('e0000000-0000-0000-0000-000000000001', 'Admin',    'Démo 1',  'admin1@example.com',          NULL),
  ('e0000000-0000-0000-0000-000000000002', 'Admin',    'Démo 2',  'admin2@example.com',          NULL),
  ('e0000000-0000-0000-0000-000000000003', 'Accueil',  'Démo',    'accueil@example.com',         NULL),
  ('e0000000-0000-0000-0000-000000000004', 'Lambert',  'Julie',   'julie.lambert@example.com',   '0470 00 00 01'),
  ('e0000000-0000-0000-0000-000000000005', 'Renard',   'Thomas',  'thomas.renard@example.com',   '0470 00 00 02'),
  ('e0000000-0000-0000-0000-000000000006', 'Michel',   'Sarah',   NULL,                          '0470 00 00 03'),  -- pas de compte en ligne
  ('e0000000-0000-0000-0000-000000000007', 'Dumont',   'Kevin',   'kevin.dumont@example.com',    '0470 00 00 04'),
  ('e0000000-0000-0000-0000-000000000008', 'Lefèvre',  'Laura',   'laura.lefevre@example.com',   '0470 00 00 05'),
  ('e0000000-0000-0000-0000-000000000009', 'Mertens',  'Nicolas', 'nicolas.mertens@example.com', '0470 00 00 06');
INSERT INTO employe (utilisateur_id, role) VALUES
  ('e0000000-0000-0000-0000-000000000001', 'admin'),
  ('e0000000-0000-0000-0000-000000000002', 'admin'),
  ('e0000000-0000-0000-0000-000000000003', 'accueil'),
  ('e0000000-0000-0000-0000-000000000004', 'coach'),
  ('e0000000-0000-0000-0000-000000000005', 'coach'),
  ('e0000000-0000-0000-0000-000000000006', 'coach'),
  ('e0000000-0000-0000-0000-000000000007', 'coach'),
  ('e0000000-0000-0000-0000-000000000008', 'coach'),
  ('e0000000-0000-0000-0000-000000000009', 'coach');

-- ---------- Créneaux hebdomadaires (21 cours) ----------
-- Limite d'annulation : cours du soir -> le jour même à 12:00 ; cours du matin et de midi -> la veille à 20:00.
-- Coach habituel : coachs 1 à 3 en Aquabike, 4 et 5 en Aquagym, 6 en Aquapower.
INSERT INTO creneau (activite_id, coach_id, jour_semaine, heure_debut, jours_avant_limite, heure_limite)
SELECT v.act,
       ('e0000000-0000-0000-0000-' || lpad((3 + CASE v.act WHEN 1 THEN 1 + v.n % 3
                                                         WHEN 2 THEN 4 + v.n % 2 ELSE 6 END)::text, 12, '0'))::uuid,
       v.j, v.h::time, v.ja, v.hl::time
FROM (SELECT t.*, row_number() OVER () AS n FROM (VALUES
  (1, 1, '18:30', 0, '12:00'), (1, 1, '19:30', 0, '12:00'), (1, 1, '20:15', 0, '12:00'),
  (1, 3, '17:45', 0, '12:00'), (1, 3, '18:30', 0, '12:00'), (1, 3, '19:30', 0, '12:00'), (1, 3, '20:15', 0, '12:00'),
  (1, 5, '12:30', 1, '20:00'),
  (1, 6, '09:00', 1, '20:00'), (1, 6, '09:45', 1, '20:00'), (1, 6, '10:30', 1, '20:00'),
  (2, 1, '13:00', 1, '20:00'), (2, 1, '13:45', 1, '20:00'),
  (2, 2, '09:45', 1, '20:00'), (2, 2, '10:30', 1, '20:00'),
  (2, 4, '10:00', 1, '20:00'), (2, 4, '10:45', 1, '20:00'),
  (3, 2, '18:30', 0, '12:00'), (3, 2, '19:15', 0, '12:00'),
  (3, 4, '18:30', 0, '12:00'), (3, 4, '19:15', 0, '12:00')
) AS t(act, j, h, ja, hl)) AS v;

-- ---------- Formules et tarifs ----------
-- 1 à 14 : tarifs actuels publiés sur kineline.be.
-- 15 à 28 : tarifs de la présentation du client, supposés valables dès 2027 (à confirmer).
INSERT INTO formule (id, activite_id, nom, nb_seances, validite_semaines, prix, valable_des) OVERRIDING SYSTEM VALUE VALUES
  ( 1, 1, 'Séance à l''unité',          1,    4,  16.00, '2026-01-01'),
  ( 2, 1, '10 séances – 5 semaines',   10,    5, 105.00, '2026-01-01'),
  ( 3, 1, '10 séances – 12 semaines',  10,   12, 135.00, '2026-01-01'),
  ( 4, 1, '20 séances – 4 mois',       20,   17, 250.00, '2026-01-01'),
  ( 5, 1, '40 séances – 1 an',         40,   52, 400.00, '2026-01-01'),
  ( 6, 2, 'Séance à l''unité',          1,    4,  12.00, '2026-01-01'),
  ( 7, 2, '10 séances – 12 semaines',  10,   12, 100.00, '2026-01-01'),
  ( 8, 2, '20 séances – 4 mois',       20,   17, 190.00, '2026-01-01'),
  ( 9, 2, '40 séances – 12 mois',      40,   52, 350.00, '2026-01-01'),
  (10, 3, 'Séance à l''unité',          1,    4,  14.00, '2026-01-01'),
  (11, 3, '10 séances – 5 semaines',   10,    5, 100.00, '2026-01-01'),
  (12, 3, '10 séances – 12 semaines',  10,   12, 115.00, '2026-01-01'),
  (13, 3, '20 séances – 4 mois',       20,   17, 210.00, '2026-01-01'),
  (14, 3, '40 séances – 1 an',         40,   52, 380.00, '2026-01-01'),
  (15, 1, 'Séance à l''unité',          1,    4,  17.00, '2027-01-01'),
  (16, 1, '10 séances – 5 semaines',   10,    5, 110.00, '2027-01-01'),
  (17, 1, '10 séances – 14 semaines',  10,   14, 140.00, '2027-01-01'),
  (18, 1, '20 séances – 5 mois',       20,   22, 250.00, '2027-01-01'),  -- présentation : « 10 séances » (sans doute 20)
  (19, 1, 'Abonnement annuel',       NULL,   52, 420.00, '2027-01-01'),  -- illimité ? (à confirmer)
  (20, 2, 'Séance à l''unité',          1,    4,  13.00, '2027-01-01'),
  (21, 2, '10 séances – 12 semaines',  10,   12, 105.00, '2027-01-01'),
  (22, 2, '20 séances – 20 semaines',  20,   20, 200.00, '2027-01-01'),
  (23, 2, '40 séances – 12 mois',      40,   52, 380.00, '2027-01-01'),
  (24, 3, 'Séance à l''unité',          1,    4,  14.00, '2027-01-01'),
  (25, 3, '10 séances – 6 semaines',   10,    6, 105.00, '2027-01-01'),
  (26, 3, '10 séances – 15 semaines',  10,   15, 120.00, '2027-01-01'),
  (27, 3, '20 séances – 25 semaines',  20,   25, 230.00, '2027-01-01'),
  (28, 3, '40 séances – 1 an',         40,   52, 430.00, '2027-01-01');

-- ---------- Fermetures ----------
INSERT INTO fermeture (id, date_debut, date_fin, motif) OVERRIDING SYSTEM VALUE VALUES
  (1, '2026-12-24', '2027-01-01', 'Vacances de Noël');

-- ---------- Séances : générées depuis les créneaux, du 16/11/2026 au 10/01/2027, hors fermetures ----------
INSERT INTO seance (activite_id, creneau_id, coach_id, debut, fin, capacite, limite_annulation)
SELECT c.activite_id, c.id, c.coach_id,
       (x.d + c.heure_debut) AT TIME ZONE 'Europe/Brussels',
       (x.d + c.heure_debut + make_interval(mins => a.duree_minutes)) AT TIME ZONE 'Europe/Brussels',
       a.capacite,
       ((x.d - c.jours_avant_limite) + c.heure_limite) AT TIME ZONE 'Europe/Brussels'
FROM creneau c
JOIN activite a ON a.id = c.activite_id
CROSS JOIN generate_series(date '2026-11-16', date '2027-01-10', interval '1 day') AS g(dd)
CROSS JOIN LATERAL (SELECT g.dd::date AS d) AS x
WHERE extract(isodow FROM x.d) = c.jour_semaine
  AND c.actif
  AND NOT EXISTS (SELECT 1 FROM fermeture f WHERE x.d BETWEEN f.date_debut AND f.date_fin);

-- Séance annulée par le centre (coach malade)
UPDATE seance SET statut = 'annulee', motif_annulation = 'Coach malade'
WHERE activite_id = 1 AND debut = timestamptz '2026-12-09 20:15 Europe/Brussels';

-- Clients nommés (1 à 6). Les clients 5 et 6 sont des seniors inscrits à l'accueil : pas d'email, donc pas de compte en ligne.
INSERT INTO utilisateur (id, nom, prenom, email, telephone) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'Peeters',  'Lucas',  'lucas.peeters@example.com',  '0471 11 11 01'),
  ('c0000000-0000-0000-0000-000000000002', 'Janssens', 'Emma',   'emma.janssens@example.com',  '0471 11 11 02'),
  ('c0000000-0000-0000-0000-000000000003', 'Maes',     'Noah',   'noah.maes@example.com',      '0471 11 11 03'),
  ('c0000000-0000-0000-0000-000000000004', 'Jacobs',   'Louise', 'louise.jacobs@example.com',  '0471 11 11 04'),
  ('c0000000-0000-0000-0000-000000000005',                                   'Willems',  'Marc',   NULL,                         '02 555 00 05'),
  ('c0000000-0000-0000-0000-000000000006',                                   'Dubois',   'Anne',   NULL,                         '02 555 00 06');
INSERT INTO client (utilisateur_id, date_naissance, adresse, date_inscription) VALUES
  ('c0000000-0000-0000-0000-000000000001', '1994-03-12', 'Rue de la Station 12, 1480 Tubize',  '2025-09-01'),
  ('c0000000-0000-0000-0000-000000000002', '1988-07-25', 'Avenue des Tilleuls 4, 1480 Tubize', '2024-01-15'),
  ('c0000000-0000-0000-0000-000000000003', '1979-11-02', 'Rue du Moulin 33, 1480 Clabecq',    '2026-11-16'),
  ('c0000000-0000-0000-0000-000000000004', '1991-05-19', 'Chemin des Prés 7, 1460 Ittre',     '2026-10-20'),
  ('c0000000-0000-0000-0000-000000000005', '1952-02-08', 'Rue Haute 51, 1480 Tubize',          '2016-03-01'),
  ('c0000000-0000-0000-0000-000000000006', '1956-09-30', 'Place du Marché 2, 1480 Tubize',     '2026-11-30');

-- Clients générés (7 à 22), tous Aquabike, pour remplir un cours
INSERT INTO utilisateur (id, nom, prenom, email)
SELECT ('c0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'Client', 'Test ' || lpad(n::text, 2, '0'), 'client' || n || '@example.com'
FROM generate_series(7, 22) AS n;
INSERT INTO client (utilisateur_id, date_naissance, adresse, date_inscription)
SELECT ('c0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       date '1975-01-01' + n * 400, 'Rue de l''Exemple ' || n || ', 1480 Tubize', date '2026-01-05' + n * 7
FROM generate_series(7, 22) AS n;

-- ---------- Abonnements (achetés en 2026 : tarifs actuels, prix figé dans prix_paye) ----------
INSERT INTO abonnement (id, client_id, formule_id, achete_le, date_debut, date_fin, nb_seances, prix_paye, statut) OVERRIDING SYSTEM VALUE VALUES
  (1, 'c0000000-0000-0000-0000-000000000001',  2, '2026-11-20 10:00+01', '2026-11-23', '2026-12-27', 10, 105.00, 'actif'),
  (2, 'c0000000-0000-0000-0000-000000000001',  2, '2026-11-28 18:00+01', NULL,         NULL,         10, 105.00, 'en_file'),             -- crédits achetés à l'avance
  (3, 'c0000000-0000-0000-0000-000000000002',  5, '2026-08-28 12:00+02', '2026-09-01', '2027-08-30', 40, 400.00, 'actif'),               -- 40 séances – 1 an
  (4, 'c0000000-0000-0000-0000-000000000003',  3, '2026-11-14 09:00+01', '2026-11-16', '2027-02-28', 10, 135.00, 'actif'),               -- fin repoussée de 3 semaines (suspension)
  (5, 'c0000000-0000-0000-0000-000000000004', 12, '2026-10-30 17:00+01', '2026-11-02', '2027-01-24', 10, 115.00, 'actif'),
  (6, 'c0000000-0000-0000-0000-000000000005',  7, '2026-11-23 13:30+01', '2026-11-23', '2027-02-14', 10, 100.00, 'actif'),
  (7, 'c0000000-0000-0000-0000-000000000006',  7, '2026-11-30 13:40+01', NULL,         NULL,         10, 100.00, 'en_attente_paiement'),  -- paiera en espèces à l'accueil
  (8, 'c0000000-0000-0000-0000-000000000004', 11, '2026-09-01 10:00+02', '2026-09-01', '2026-10-05', 10, 100.00, 'rembourse');           -- force majeure, pénalité 20 %
INSERT INTO abonnement (id, client_id, formule_id, achete_le, date_debut, date_fin, nb_seances, prix_paye, statut) OVERRIDING SYSTEM VALUE
SELECT 100 + n, ('c0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 2,
       timestamptz '2026-11-20 12:00+01', date '2026-11-23', date '2026-12-27', 10, 105.00, 'actif'
FROM generate_series(7, 22) AS n;

-- ---------- Paiements ----------
INSERT INTO paiement (abonnement_id, montant, moyen, statut, reference, encaisse_par, paye_le)
SELECT a.id, a.prix_paye, 'en_ligne', 'valide', 'pi_demo_' || a.id, NULL, a.achete_le
FROM abonnement a
WHERE a.id IN (1, 2, 4, 8) OR a.id >= 100;
INSERT INTO paiement (abonnement_id, montant, moyen, statut, reference, encaisse_par, paye_le) VALUES
  (3,  400.00, 'virement', 'valide',     'VIR-2026-0828',  'e0000000-0000-0000-0000-000000000001', '2026-08-29 09:00+02'),
  (5,  115.00, 'qr_code',  'valide',     NULL,             NULL,                                   '2026-10-30 17:00+01'),
  (6,  100.00, 'especes',  'valide',     NULL,             'e0000000-0000-0000-0000-000000000003', '2026-11-23 13:30+01'),
  (7,  100.00, 'especes',  'en_attente', NULL,             NULL,                                   NULL),
  (8,  -80.00, 'virement', 'valide',     'REMB-2026-0915', 'e0000000-0000-0000-0000-000000000001', '2026-09-15 11:00+02');  -- remboursement : 80 % du prix payé

-- ---------- Réservations ----------
-- Passé : lundi 23/11 18h30, présences notées par l'accueil
INSERT INTO reservation (client_id, seance_id, abonnement_id, statut, reservee_le, presence, pointee_le, pointee_par)
SELECT a.client_id, s.id, a.id, 'confirmee', timestamptz '2026-11-20 20:00+01', v.pr::presence,
       timestamptz '2026-11-23 18:40+01', 'e0000000-0000-0000-0000-000000000003'
FROM (VALUES (1, 'present'), (3, 'present'), (4, 'absent'), (107, 'present'), (108, 'present')) AS v(ab, pr)
JOIN abonnement a ON a.id = v.ab
JOIN seance s ON s.activite_id = 1 AND s.debut = timestamptz '2026-11-23 18:30 Europe/Brussels';

-- Aquagym senior du lundi 23/11 13h : Marc (réservé par l'accueil)
INSERT INTO reservation (client_id, seance_id, abonnement_id, statut, reservee_le, presence, pointee_le, pointee_par)
SELECT 'c0000000-0000-0000-0000-000000000005', s.id, 6, 'confirmee', '2026-11-23 13:30+01', 'present', '2026-11-23 13:05+01', 'e0000000-0000-0000-0000-000000000003'
FROM seance s WHERE s.activite_id = 2 AND s.debut = timestamptz '2026-11-23 13:00 Europe/Brussels';

-- Lundi 07/12 18h30 : cours COMPLET (16/16) -> clients 1, 2 et 7 à 20 (Noah est en suspension)
INSERT INTO reservation (client_id, seance_id, abonnement_id, statut, reservee_le)
SELECT a.client_id, s.id, a.id, 'confirmee', timestamptz '2026-11-30 08:00+01' + (a.id % 50) * interval '7 minutes'
FROM abonnement a
JOIN seance s ON s.activite_id = 1 AND s.debut = timestamptz '2026-12-07 18:30 Europe/Brussels'
WHERE a.id IN (1, 3) OR a.id BETWEEN 107 AND 120;

-- Liste d'attente du même cours : 2 personnes, par ordre d'arrivée
INSERT INTO inscription_attente (client_id, seance_id, inscrit_le, statut)
SELECT v.c::uuid, s.id, v.t::timestamptz, 'en_attente'
FROM (VALUES ('c0000000-0000-0000-0000-000000000021', '2026-12-01 10:00+01'),
             ('c0000000-0000-0000-0000-000000000022', '2026-12-02 09:15+01')) AS v(c, t)
JOIN seance s ON s.activite_id = 1 AND s.debut = timestamptz '2026-12-07 18:30 Europe/Brussels';

-- Mercredi 09/12 20h15 (annulée par le centre) : la réservation de Lucas passe à « annulee »
INSERT INTO reservation (client_id, seance_id, abonnement_id, statut, reservee_le, annulee_le)
SELECT 'c0000000-0000-0000-0000-000000000001', s.id, 1, 'annulee', '2026-12-01 19:00+01', '2026-12-09 08:30+01'
FROM seance s WHERE s.activite_id = 1 AND s.debut = timestamptz '2026-12-09 20:15 Europe/Brussels';

-- Samedi 12/12 9h : Client Test 07 annule après la limite (vendredi 20h) : annulation tardive, séance perdue
INSERT INTO reservation (client_id, seance_id, abonnement_id, statut, reservee_le, annulee_le)
SELECT 'c0000000-0000-0000-0000-000000000007', s.id, 107, 'annulee', '2026-12-05 10:00+01', '2026-12-12 07:45+01'
FROM seance s WHERE s.activite_id = 1 AND s.debut = timestamptz '2026-12-12 09:00 Europe/Brussels';

-- ---------- Suspensions médicales ----------
INSERT INTO suspension (id, abonnement_id, date_debut, date_fin, motif, statut, decidee_par, decidee_le) OVERRIDING SYSTEM VALUE VALUES
  (1, 4, '2026-12-07', '2026-12-27', 'Entorse de la cheville', 'acceptee', 'e0000000-0000-0000-0000-000000000001', '2026-11-30 09:10+01'),
  (2, 5, '2026-12-01', '2026-12-14', 'Grippe',                 'demandee', NULL,                                   NULL);
INSERT INTO justificatif_medical (suspension_id, chemin_fichier, type_mime, depose_le, consentement_rgpd_le, supprimer_apres) VALUES
  (1, 'justificatifs/1/certificat.pdf', 'application/pdf', '2026-11-29 18:20+01', '2026-11-29 18:19+01', '2027-06-30'),
  (2, 'justificatifs/2/photo.jpg',      'image/jpeg',      '2026-11-30 11:05+01', '2026-11-30 11:04+01', '2027-06-30');

-- ---------- Notifications ----------
INSERT INTO notification (utilisateur_id, type, canal, contenu, statut, envoyee_le) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'seance_annulee',     'email',  'Votre cours d''Aquabike du mercredi 9/12 à 20h15 est annulé (coach malade). La séance a été rendue à votre abonnement.', 'envoyee', '2026-12-09 08:30+01'),
  ('c0000000-0000-0000-0000-000000000003', 'suspension_decidee', 'email',  'Votre suspension du 7/12 au 27/12 est acceptée. Votre abonnement est prolongé jusqu''au 28/02/2027.',               'envoyee', '2026-11-30 09:10+01'),
  ('c0000000-0000-0000-0000-000000000006', 'paiement_attendu',   'sms',    'Rappel : votre abonnement Aquagym sera activé après paiement à l''accueil.',                                     'en_attente', NULL),
  ('c0000000-0000-0000-0000-000000000002', 'rappel_seance',      'in_app', 'Rappel : Aquabike lundi 7/12 à 18h30.',                                                                           'en_attente', NULL);

-- ---------- Remettre les compteurs d'identité après les id explicites ----------
SELECT setval(pg_get_serial_sequence('activite', 'id'),   (SELECT max(id) FROM activite));
SELECT setval(pg_get_serial_sequence('formule', 'id'),    (SELECT max(id) FROM formule));
SELECT setval(pg_get_serial_sequence('fermeture', 'id'),  (SELECT max(id) FROM fermeture));
SELECT setval(pg_get_serial_sequence('abonnement', 'id'), (SELECT max(id) FROM abonnement));
SELECT setval(pg_get_serial_sequence('suspension', 'id'), (SELECT max(id) FROM suspension));

COMMIT;
