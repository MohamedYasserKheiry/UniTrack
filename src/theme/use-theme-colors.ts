import { useColorScheme } from 'react-native';

import { useAppearance } from '@/theme/AppearanceProvider';
import { palettes } from '@/theme/colors';

export function useThemeColors() {
  const systemScheme = useColorScheme();
  const appearance = useAppearance();
  const scheme =
    appearance?.mode === 'light' || appearance?.mode === 'dark'
      ? appearance.mode
      : systemScheme === 'dark'
        ? 'dark'
        : 'light';
  return palettes[scheme];
}
