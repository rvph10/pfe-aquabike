export const colors = {
  primary: '#005057',
  primaryDark: '#043A3F',
  primarySoft: '#7EBEC5',
  accent: '#E0FE08',
  text: '#1F3437',
  muted: '#5C6A6C',
  border: '#C5D3D4',
  surface: '#FFFFFF',
  surfaceAlt: '#F0F0F0',
  error: '#B42318',
  // Less urgent than `error`: the badge of a session the centre cancelled. White text on it stays above 4.5:1.
  warning: '#B54708',
} as const;

export const fonts = {
  regular: 'Poppins_400Regular',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extrabold: 'Poppins_800ExtraBold',
} as const;

export const space = {
  xs: 4,
  s: 8,
  m: 14,
  l: 16,
  xl: 22,
  xxl: 28,
  xxxl: 44,
  huge: 56,
} as const;

// Font sizes of the website, whose clients include seniors: nothing smaller than `small` but the uppercase tags.
export const textSize = {
  tag: 12,
  small: 14,
  body: 16,
} as const;

export const sizes = {
  control: 54,
  touch: 44,
  border: 1.5,
  focus: 2,
} as const;

// The phone app only: the website keeps square corners.
export const radius = {
  s: 8,
  m: 12,
  l: 16,
} as const;
