import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DatabaseProvider } from '@/database/DatabaseProvider';
import { NotificationRuntime } from '@/components/NotificationRuntime';
import { palettes } from '@/theme/colors';
import { AppearanceProvider } from '@/theme/AppearanceProvider';
import { useThemeColors } from '@/theme/use-theme-colors';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <DatabaseProvider>
        <AppearanceProvider>
          <ThemedApplication />
        </AppearanceProvider>
      </DatabaseProvider>
    </SafeAreaProvider>
  );
}

function ThemedApplication() {
  const colors = useThemeColors();
  const isDark = colors === palettes.dark;

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <NotificationRuntime />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
    </>
  );
}
