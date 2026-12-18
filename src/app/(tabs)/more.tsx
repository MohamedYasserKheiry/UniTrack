import { router } from 'expo-router';
import {
  Bell,
  CalendarClock,
  ClipboardCheck,
  GraduationCap,
  MoreHorizontal,
  Settings2,
  TrendingUp,
} from 'lucide-react-native';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

export default function MoreScreen() {
  const colors = useThemeColors();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <ScreenHeader
            eyebrow="YOUR SPACE"
            title="More"
            subtitle="Additional tools and preferences."
          />
          <View style={styles.actions}>
            <Button
              label="Notifications"
              icon={Bell}
              onPress={() => router.push('/notifications')}
              accessibilityHint="Opens academic reminder preferences and history"
            />
            <Button
              label="Settings"
              icon={Settings2}
              variant="secondary"
              onPress={() => router.push('/settings')}
              accessibilityHint="Opens appearance, backup, and app information settings"
            />
            <Button
              label="Attendance"
              icon={ClipboardCheck}
              onPress={() => router.push('/attendance')}
              accessibilityHint="Opens attendance records and summaries"
            />
            <Button
              label="Grades"
              icon={GraduationCap}
              onPress={() => router.push('/grades')}
              accessibilityHint="Opens grades and GPA"
            />
            <Button
              label="Academic Analytics"
              icon={TrendingUp}
              onPress={() => router.push('/analytics')}
              accessibilityHint="Opens academic performance and progress insights"
            />
            <Button
              label="Exams"
              icon={CalendarClock}
              variant="secondary"
              onPress={() => router.push('/exams')}
              accessibilityHint="Opens upcoming and past exams"
            />
          </View>
          <Card>
            <EmptyState
              icon={MoreHorizontal}
              title="Your academic tools"
              description="Manage your preferences and keep a portable copy of your local records in Settings."
            />
          </Card>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xxxl },
  actions: { gap: spacing.sm, marginBottom: spacing.xl },
});
