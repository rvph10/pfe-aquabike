// Copied from kineline.be (activity pages and /horaires/). Will come from the API once formulas are in the database.

export type Pass = {
  sessions: number;
  validity: string | null;
  price: number;
};

export type Activity = {
  name: string;
  // Text symbol: the project has no icon library.
  icon: string;
  tagline: string;
  passes: Pass[];
};

export const activities: Activity[] = [
  {
    name: 'Aquabike',
    icon: '↻',
    tagline: "Du vélo dans l'eau, de l'énergie en plus.",
    passes: [
      { sessions: 1, validity: null, price: 16 },
      { sessions: 10, validity: '5 semaines', price: 105 },
      { sessions: 10, validity: '12 semaines', price: 135 },
      { sessions: 20, validity: '4 mois', price: 250 },
      { sessions: 40, validity: '1 an', price: 400 },
    ],
  },
  {
    name: 'Aquagym senior',
    icon: '≈',
    tagline: 'Bouger en douceur, dès 60 ans.',
    passes: [
      { sessions: 1, validity: null, price: 12 },
      { sessions: 10, validity: '12 semaines', price: 100 },
      { sessions: 20, validity: '4 mois', price: 190 },
      { sessions: 40, validity: '1 an', price: 350 },
    ],
  },
  {
    name: 'Aquapower',
    icon: '↯',
    tagline: 'Un cours tonique pour se dépasser.',
    passes: [
      { sessions: 1, validity: null, price: 14 },
      { sessions: 10, validity: '5 semaines', price: 100 },
      { sessions: 10, validity: '12 semaines', price: 115 },
      { sessions: 20, validity: '4 mois', price: 210 },
      { sessions: 40, validity: '1 an', price: 380 },
    ],
  },
];

export function passLabel(pass: Pass): string {
  return pass.sessions === 1 ? "Séance à l'unité" : `${pass.sessions} séances`;
}
