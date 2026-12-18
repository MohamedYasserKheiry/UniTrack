export const palettes = {
  light: {
    background: '#F5F6FA',
    surface: '#FFFFFF',
    surfaceSubtle: '#F0F1F7',
    text: '#1C2033',
    textMuted: '#73788F',
    primary: '#5149D8',
    primarySoft: '#EBE9FF',
    border: '#E8E9F0',
    accent: '#F2A65A',
    hero: '#282553',
    heroMuted: '#B9B7D7',
    success: '#35A982',
    warning: '#E8A44C',
    danger: '#C13B4D',
  },
  dark: {
    background: '#11121B',
    surface: '#1A1C28',
    surfaceSubtle: '#242635',
    text: '#F3F3FA',
    textMuted: '#A0A2B6',
    primary: '#A8A2FF',
    primarySoft: '#302D52',
    border: '#2D2F3D',
    accent: '#F5B56E',
    hero: '#29264E',
    heroMuted: '#C6C3E0',
    success: '#59C59F',
    warning: '#F2B761',
    danger: '#FF7A86',
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 12,
  md: 18,
  lg: 24,
  pill: 999,
} as const;
