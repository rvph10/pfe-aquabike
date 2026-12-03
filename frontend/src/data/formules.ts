// Shape of GET /formules. `nbSeances` is null for unlimited passes.
export type Formule = {
  id: number;
  nom: string;
  nbSeances: number | null;
  validiteSemaines: number;
  prix: number;
  estEssai: boolean;
};

export type ActiviteFormules = {
  id: number;
  nom: string;
  description: string | null;
  formules: Formule[];
};
