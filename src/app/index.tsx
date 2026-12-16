import { StyleSheet, Text, View, useColorScheme } from 'react-native';

import { palettes } from '@/theme/colors';

export default function HomeScreen() {
  const colors = palettes[useColorScheme() === 'dark' ? 'dark' : 'light'];

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        UniTrack
      </Text>
      <Text style={{ color: colors.textMuted }}>Your academic life, organized.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  title: { fontSize: 34, fontWeight: '700' },
});
