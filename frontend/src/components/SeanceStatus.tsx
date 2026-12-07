import { Tag } from './Tag';

type Props = {
  seance: { debut: string; placesLibres: number; annulee: boolean; reservee: boolean };
};

const FEW_PLACES = 3;

export function SeanceStatus({ seance }: Props) {
  if (seance.annulee) return <Tag label="Annulée" tone="neutral" />;
  if (new Date(seance.debut) <= new Date()) return <Tag label="Terminée" tone="neutral" />;
  if (seance.reservee) return <Tag label="Réservée" />;
  if (seance.placesLibres <= 0) return <Tag label="Complet" tone="neutral" />;
  if (seance.placesLibres <= FEW_PLACES) return <Tag label="Dernières places" tone="soft" />;
  return <Tag label="Places libres" />;
}

// A small class still needs clients to take place: they are asked by email the day before it would be cancelled.
export function missingLabel(manquants: number): string {
  return manquants === 1 ? 'Il manque 1 personne' : `Il manque ${manquants} personnes`;
}

export function placesLabel(placesLibres: number, capacite: number): string {
  if (placesLibres <= 0) return `Complet · ${capacite} ${capacite === 1 ? 'place' : 'places'}`;
  return `${placesLibres} ${placesLibres === 1 ? 'place libre' : 'places libres'} sur ${capacite}`;
}
