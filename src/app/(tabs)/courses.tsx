import { router, useFocusEffect } from 'expo-router';
import { Archive, BookOpen, Plus, RotateCcw, SquarePen } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import type { Course } from '@/repositories/course-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

export default function CoursesScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const repository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [mutatingCourseId, setMutatingCourseId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const records = showArchived
        ? await repository.getAllArchived()
        : await repository.getAllActive();
      setCourses(records);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Courses could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [repository, showArchived]);

  useFocusEffect(
    useCallback(() => {
      void loadCourses();
    }, [loadCourses])
  );

  const changeArchiveState = async (course: Course) => {
    const action = showArchived ? 'restore' : 'archive';
    setMutatingCourseId(course.id);
    try {
      const updated =
        action === 'archive'
          ? await repository.archive(course.id)
          : await repository.restore(course.id);
      if (!updated) throw new Error('This course no longer exists.');
      await loadCourses();
      Alert.alert(
        action === 'archive' ? 'Course archived' : 'Course restored',
        `${course.name} ${action === 'archive' ? 'is now archived.' : 'is active again.'}`
      );
    } catch (caught) {
      Alert.alert(
        'Could not update course',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setMutatingCourseId(null);
    }
  };

  const confirmArchive = (course: Course) => {
    Alert.alert(
      'Archive course?',
      `${course.name} will be hidden from your active courses. Its academic records will be kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => void changeArchiveState(course),
        },
      ]
    );
  };

  const openCourseForm = (course?: Course) => {
    router.push({
      pathname: '/course-form',
      params: course ? { id: course.id } : {},
    });
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <ScreenHeader
            eyebrow="YOUR LEARNING"
            title="Courses"
            subtitle="All your classes, together in one place."
          />

          <Button
            label="Add course"
            icon={Plus}
            onPress={() => openCourseForm()}
            accessibilityHint="Opens the form to add a course"
          />

          <View
            accessibilityRole="tablist"
            style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}
          >
            {[false, true].map((archived) => {
              const selected = showArchived === archived;
              return (
                <Pressable
                  key={String(archived)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (showArchived !== archived) setShowArchived(archived);
                  }}
                  style={[
                    styles.filterTab,
                    selected && { backgroundColor: colors.surface, shadowColor: colors.text },
                  ]}
                >
                  <Text style={[styles.filterLabel, { color: selected ? colors.primary : colors.textMuted }]}>
                    {archived ? 'Archived' : 'Active'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading courses…
              </Text>
            </View>
          ) : error ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Courses unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>{error}</Text>
              <Button label="Try again" onPress={() => void loadCourses()} />
            </Card>
          ) : courses.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={BookOpen}
                title={showArchived ? 'No archived courses' : 'No courses yet'}
                description={
                  showArchived
                    ? 'Courses you archive will be kept here with their academic records.'
                    : 'Add your first course to start organizing your academic life.'
                }
              />
              {!showArchived ? (
                <View style={styles.emptyAction}>
                  <Button
                    label="Add your first course"
                    icon={Plus}
                    onPress={() => openCourseForm()}
                  />
                </View>
              ) : null}
            </Card>
          ) : (
            <View style={styles.courseList}>
              <Text style={[styles.count, { color: colors.textMuted }]}>
                {courses.length} {courses.length === 1 ? 'course' : 'courses'}
              </Text>
              {courses.map((course) => (
                <Card key={course.id} style={styles.courseCard}>
                  <View style={styles.courseHeader}>
                    <View style={[styles.courseIcon, { backgroundColor: colors.primarySoft }]}>
                      <BookOpen color={colors.primary} size={19} strokeWidth={2} />
                    </View>
                    <View style={styles.courseTitleWrap}>
                      <Text style={[styles.courseName, { color: colors.text }]}>{course.name}</Text>
                      <Text style={[styles.courseMeta, { color: colors.textMuted }]}>
                        {course.code ? `${course.code}  ·  ` : ''}
                        {course.credits} {course.credits === 1 ? 'credit' : 'credits'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.courseActions}>
                    <View style={styles.actionButton}>
                      <Button
                        label="Edit"
                        icon={SquarePen}
                        variant="secondary"
                        onPress={() => openCourseForm(course)}
                      />
                    </View>
                    <View style={styles.actionButton}>
                      <Button
                        label={showArchived ? 'Restore' : 'Archive'}
                        icon={showArchived ? RotateCcw : Archive}
                        variant="ghost"
                        disabled={mutatingCourseId === course.id}
                        onPress={() =>
                          showArchived ? void changeArchiveState(course) : confirmArchive(course)
                        }
                      />
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xxxl },
  filterBar: {
    flexDirection: 'row',
    padding: 4,
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
    borderRadius: radii.sm,
  },
  filterTab: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm - 3,
  },
  filterLabel: { fontSize: 13, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  emptyCard: { marginTop: spacing.xs },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  courseList: { gap: spacing.md },
  count: { marginBottom: spacing.xs, fontSize: 12, fontWeight: '700' },
  courseCard: { padding: spacing.lg },
  courseHeader: { flexDirection: 'row', alignItems: 'center' },
  courseIcon: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    marginRight: spacing.md,
  },
  courseTitleWrap: { flex: 1 },
  courseName: { fontSize: 16, fontWeight: '800' },
  courseMeta: { marginTop: spacing.xs, fontSize: 12 },
  courseActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  actionButton: { flex: 1 },
});
