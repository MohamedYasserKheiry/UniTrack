import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { SafeAreaView } from 'react-native-safe-area-context';

import { initializeDatabase } from '@/database/database';
import { palettes, radii, spacing } from '@/theme/colors';

type DatabaseState =
  | { status: 'loading' }
  | { status: 'ready'; database: SQLiteDatabase }
  | { status: 'error' };

const DatabaseContext = createContext<SQLiteDatabase | null>(null);

type DatabaseProviderProps = {
  children: ReactNode;
};

export function DatabaseProvider({ children }: DatabaseProviderProps) {
  const [state, setState] = useState<DatabaseState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const isDark = useColorScheme() === 'dark';
  const colors = palettes[isDark ? 'dark' : 'light'];

  useEffect(() => {
    let active = true;

    initializeDatabase()
      .then((database) => {
        if (active) setState({ status: 'ready', database });
      })
      .catch((error: unknown) => {
        console.error('Failed to initialize the UniTrack local database.', error);
        if (active) setState({ status: 'error' });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  if (state.status === 'loading') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[styles.message, { color: colors.textMuted }]}>
          Opening your local database...
        </Text>
      </SafeAreaView>
    );
  }

  if (state.status === 'error') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <View style={styles.errorContent}>
          <Text style={[styles.title, { color: colors.text }]}>Local storage is unavailable</Text>
          <Text style={[styles.message, { color: colors.textMuted }]}>
            UniTrack could not open your on-device database. Your data has not been changed.
            Please try again.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setState({ status: 'loading' });
              setAttempt((current) => current + 1);
            }}
            style={({ pressed }) => [
              styles.retryButton,
              { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={styles.retryLabel}>Try again</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <DatabaseContext.Provider value={state.database}>{children}</DatabaseContext.Provider>
  );
}

export function useDatabase(): SQLiteDatabase {
  const database = useContext(DatabaseContext);
  if (!database) {
    throw new Error('useDatabase must be used within a DatabaseProvider.');
  }
  return database;
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  errorContent: { width: '100%', maxWidth: 420, alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  message: { marginTop: spacing.md, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  retryButton: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    marginTop: spacing.xl,
    borderRadius: radii.sm,
  },
  retryLabel: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
