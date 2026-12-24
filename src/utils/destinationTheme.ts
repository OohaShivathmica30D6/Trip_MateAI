export interface DestinationTheme {
  id: string;
  label: string;
  mood: string;
  accent: string;
  accentHover: string;
  inkAccentLight: string;
  inkAccentDark: string;
  bannerFrom: string;
  bannerTo: string;
  bgLight: string;
  surfaceTint: string;
  swatch: string;
}

export const DESTINATION_THEMES: Record<string, DestinationTheme> = {
  goa: {
    id: 'goa',
    label: 'Coastal Terracotta & Lagoon',
    mood: 'Sun-bleached Portuguese lanes, palm coves, and warm terracotta sunsets',
    accent: '#0E7490',
    accentHover: '#155E75',
    inkAccentLight: '#0E7490',
    inkAccentDark: '#67E8F9',
    bannerFrom: '#0B4F6C',
    bannerTo: '#B45309',
    bgLight: '#FCF8F2',
    surfaceTint: 'rgba(14, 116, 144, 0.05)',
    swatch: '#0E7490',
  },
  japan: {
    id: 'japan',
    label: 'Sakura Vermilion & Indigo',
    mood: 'Quiet cedar temples, lantern alleys, and Kyoto blossom warmth',
    accent: '#9F1239',
    accentHover: '#881337',
    inkAccentLight: '#9F1239',
    inkAccentDark: '#FDA4AF',
    bannerFrom: '#1E293B',
    bannerTo: '#9F1239',
    bgLight: '#FCF7F7',
    surfaceTint: 'rgba(159, 18, 57, 0.045)',
    swatch: '#9F1239',
  },
  europe: {
    id: 'europe',
    label: 'Bordeaux & Antique Gold',
    mood: 'Limestone boulevards, espresso terraces, and museum salons',
    accent: '#6B213A',
    accentHover: '#52182C',
    inkAccentLight: '#6B213A',
    inkAccentDark: '#F0B6C9',
    bannerFrom: '#3B1D2A',
    bannerTo: '#8C6239',
    bgLight: '#FAF6F1',
    surfaceTint: 'rgba(107, 33, 58, 0.045)',
    swatch: '#6B213A',
  },
  heritage_india: {
    id: 'heritage_india',
    label: 'Royal Saffron & Peacock',
    mood: 'Sandstone domes, evening bazaars, and warm brass hospitality',
    accent: '#B45309',
    accentHover: '#92400E',
    inkAccentLight: '#92400E',
    inkAccentDark: '#FCD34D',
    bannerFrom: '#123C4A',
    bannerTo: '#9A3412',
    bgLight: '#FCF7EF',
    surfaceTint: 'rgba(180, 83, 9, 0.05)',
    swatch: '#B45309',
  },
  mountains: {
    id: 'mountains',
    label: 'Alpine Pine & Glacier',
    mood: 'Crisp cedar valleys, turquoise lakes, and sunlit ridges',
    accent: '#1B5E4A',
    accentHover: '#134637',
    inkAccentLight: '#1B5E4A',
    inkAccentDark: '#6EE7B7',
    bannerFrom: '#113028',
    bannerTo: '#245A63',
    bgLight: '#F4F8F6',
    surfaceTint: 'rgba(27, 94, 74, 0.05)',
    swatch: '#1B5E4A',
  },
  desert: {
    id: 'desert',
    label: 'Sandstone Rose & Oasis',
    mood: 'Ochre dunes, carved courtyard arches, and amber twilight',
    accent: '#9A3412',
    accentHover: '#7C2D12',
    inkAccentLight: '#9A3412',
    inkAccentDark: '#FDBA74',
    bannerFrom: '#5C2618',
    bannerTo: '#A16207',
    bgLight: '#FCF6F0',
    surfaceTint: 'rgba(154, 52, 18, 0.05)',
    swatch: '#9A3412',
  },
  tropical: {
    id: 'tropical',
    label: 'Aegean & Coral Reef',
    mood: 'Salt air, turquoise shallows, and sunlit garden villas',
    accent: '#0F766E',
    accentHover: '#115E59',
    inkAccentLight: '#0F766E',
    inkAccentDark: '#5EEAD4',
    bannerFrom: '#0F4C5C',
    bannerTo: '#0D9488',
    bgLight: '#F4FAF9',
    surfaceTint: 'rgba(15, 118, 110, 0.05)',
    swatch: '#0F766E',
  },
  default: {
    id: 'default',
    label: 'Estate Teal & Parchment',
    mood: 'Refined editorial ivory with deep ocean slate accents',
    accent: '#0F4C5C',
    accentHover: '#0B3844',
    inkAccentLight: '#0F4C5C',
    inkAccentDark: '#7DD3D8',
    bannerFrom: '#0E2F3B',
    bannerTo: '#1E4E5F',
    bgLight: '#FAF8F4',
    surfaceTint: 'rgba(15, 76, 92, 0.045)',
    swatch: '#0F4C5C',
  },
};

export function resolveDestinationTheme(destination?: string | null): DestinationTheme {
  const d = (destination || '').toLowerCase();
  if (!d) return DESTINATION_THEMES.default;

  if (/goa|kochi|varkala|pondicherry|gokarna|andaman|lakshadweep|kovalam|alibaug/.test(d)) {
    return DESTINATION_THEMES.goa;
  }
  if (/japan|tokyo|kyoto|osaka|nara|hakone|seoul|korea|taipei/.test(d)) {
    return DESTINATION_THEMES.japan;
  }
  if (/paris|rome|italy|france|florence|venice|vienna|prague|london|barcelona|madrid|europe|lisbon/.test(d)) {
    return DESTINATION_THEMES.europe;
  }
  if (/delhi|mumbai|agra|varanasi|kolkata|hyderabad|mysore|hampi|chennai|pune|ahmedabad/.test(d)) {
    return DESTINATION_THEMES.heritage_india;
  }
  if (/jaipur|udaipur|jaisalmer|jodhpur|rajasthan|dubai|abu dhabi|cappadocia|marrakech|cairo|petra|desert/.test(d)) {
    return DESTINATION_THEMES.desert;
  }
  if (/manali|shimla|ladakh|leh|kashmir|munnar|ooty|coorg|darjeeling|sikkim|rishikesh|swiss|alps|mountain|banff|chamonix/.test(d)) {
    return DESTINATION_THEMES.mountains;
  }
  if (/bali|maldives|phuket|krabi|thailand|singapore|santorini|greece|beach|island|mauritius|sri lanka/.test(d)) {
    return DESTINATION_THEMES.tropical;
  }

  return DESTINATION_THEMES.default;
}

export function applyDestinationThemeVars(theme: DestinationTheme, mode: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--tm-accent', theme.accent);
  root.style.setProperty('--tm-accent-hover', theme.accentHover);
  root.style.setProperty('--tm-ink-accent', mode === 'dark' ? theme.inkAccentDark : theme.inkAccentLight);
  root.style.setProperty('--tm-accent-soft', mode === 'dark' ? `${theme.inkAccentDark}22` : theme.surfaceTint);
  root.style.setProperty('--tm-accent-border', mode === 'dark' ? `${theme.inkAccentDark}4d` : `${theme.accent}44`);
  root.style.setProperty('--tm-banner-from', theme.bannerFrom);
  root.style.setProperty('--tm-banner-to', theme.bannerTo);
  root.style.setProperty('--tm-bg-light', theme.bgLight);
  root.style.setProperty('--tm-surface-tint', theme.surfaceTint);
}
