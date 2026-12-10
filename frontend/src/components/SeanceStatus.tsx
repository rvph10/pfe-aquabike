import { Tag } from './Tag';

type Props = {
  seance: { debut: string; placesLibres: number; annulee: boolean; reservee: boolean };
};

const FEW_PLACES = 3;

export function SeanceStatus({ seance }: Props) {
  if (seance.annulee) return <Tag label="Annulée" tone="neutral" />;
  if (new Date(seance.debut) <= new Date()) return <Tag label="Terminée" tone="neutral" />;
  if (seance.reservee) return <Tag label="Réservée" tone="success" />;
  if (seance.placesLibres <= 0) return <Tag label="Complet" tone="neutral" />;
  if (seance.placesLibres <= FEW_PLACES) return <Tag label="Dernières places" tone="soft" />;
  return null;
}

// A small class still needs clients to take place: they are asked by email the day before it would be cancelled.
export function missingLabel(manquants: number): string {
  return `Encore ${manquants} ${manquants === 1 ? 'inscrit' : 'inscrits'} pour que la séance ait lieu`;
}

// The free places and, for a small class, the clients it still needs, in one sentence.
export function availabilityLabel(seance: { placesLibres: number; capacite: number; manquants?: number | null }): string {
  const places = placesLabel(seance.placesLibres, seance.capacite);
  return seance.manquants == null ? places : `${places}. ${missingLabel(seance.manquants)}.`;
}

export function placesLabel(placesLibres: number, capacite: number): string {
  if (placesLibres <= 0) return `Complet · ${capacite} ${capacite === 1 ? 'place' : 'places'}`;
  return `${placesLibres} ${placesLibres === 1 ? 'place libre' : 'places libres'} sur ${capacite}`;
}
