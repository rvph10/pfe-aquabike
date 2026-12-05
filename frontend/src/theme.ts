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
  // Attendance marked present. 5.4:1 with white text.
  success: '#1E7A3C',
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

export const sizes = {
  control: 54,
  touch: 44,
  border: 1.5,
} as const;
