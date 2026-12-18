import { router, useFocusEffect } from 'expo-router';
import { CalendarClock, Check, ClipboardCheck, Clock3, Flag, Pencil, Plus, Trash2 } from 'lucide-react-native';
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
import { filterAssignments, isAssignmentOverdue, type AssignmentListFilter } from '@/domain/assignments';
import { CourseRepository } from '@/repositories/course-repository';
import type { Assignment } from '@/repositories/assignment-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

const filters: { id: AssignmentListFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'completed', label: 'Completed' },
  { id: 'overdue', label: 'Overdue' },
];

export default function AssignmentsScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const repository = useMemo(() => new AssignmentRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [courseNames, setCourseNames] = useState<Record<string, { name: string; archived: boolean }>>({});
  const [selectedFilter, setSelectedFilter] = useState<AssignmentListFilter>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [mutatingAction, setMutatingAction] = useState<'status' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAssignments = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [records, activeCourses, archivedCourses] = await Promise.all([
        repository.getAll(),
        courseRepository.getAllActive(),
        courseRepository.getAllArchived(),
      ]);
      const courseMap: Record<string, { name: string; archived: boolean }> = {};
      for (const course of activeCourses) {
        courseMap[course.id] = { name: course.name, archived: false };
      }
      for (const course of archivedCourses) {
        courseMap[course.id] = { name: course.name, archived: true };
      }
      setAssignments(records);
      setCourseNames(courseMap);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Assignments could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [courseRepository, repository]);

  useFocusEffect(
    useCallback(() => {
      void loadAssignments();
    }, [loadAssignments])
  );

  const updateStatus = async (assignment: Assignment) => {
    const status = assignment.status === 'completed' ? 'todo' : 'completed';
    setMutatingId(assignment.id);
    setMutatingAction('status');
    try {
      const updated = await repository.update(assignment.id, { status });
      if (!updated) throw new Error('This assignment no longer exists.');
      const reminderError = await synchronizeRemindersAfterChange(database);
      await loadAssignments();
      Alert.alert(
        reminderError
          ? 'Assignment saved; reminders need attention'
          : status === 'completed'
            ? 'Assignment completed'
            : 'Assignment marked pending',
        reminderError
          ? `${assignment.title} was updated, but reminders could not be updated: ${reminderError}`
          : `${assignment.title} has been updated.`
      );
    } catch (caught) {
      Alert.alert(
        'Could not update assignment',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setMutatingId(null);
      setMutatingAction(null);
    }
  };

  const deleteAssignment = async (assignment: Assignment) => {
    setMutatingId(assignment.id);
    setMutatingAction('delete');
    try {
      const deleted = await repository.delete(assignment.id);
      if (!deleted) throw new Error('This assignment no longer exists.');
      const reminderError = await synchronizeRemindersAfterChange(database);
      await loadAssignments();
      Alert.alert(
        reminderError ? 'Assignment deleted; reminders need attention' : 'Assignment deleted',
        reminderError
          ? `${assignment.title} was removed, but reminders could not be updated: ${reminderError}`
          : `${assignment.title} has been removed.`
      );
    } catch (caught) {
      Alert.alert(
        'Could not delete assignment',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setMutatingId(null);
      setMutatingAction(null);
    }
  };

  const confirmDelete = (assignment: Assignment) => {
    Alert.alert(
      'Delete assignment?',
      `${assignment.title} will be permanently removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void deleteAssignment(assignment),
        },
      ]
    );
  };

  const visibleAssignments = filterAssignments(assignments, selectedFilter);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <ScreenHeader
            eyebrow="STAY ON TRACK"
            title="Assignments"
            subtitle="Keep an eye on what’s due and what’s next."
          />

          <Button
            label="Add assignment"
            icon={Plus}
            onPress={() => router.push('/assignment-form')}
            accessibilityHint="Opens the form to add an assignment"
          />

          <View
            accessibilityRole="tablist"
            style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}
          >
            {filters.map(({ id, label }) => {
              const selected = selectedFilter === id;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedFilter(id)}
                  style={[
                    styles.filterTab,
                    selected && { backgroundColor: colors.surface },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.filterLabel, { color: selected ? colors.primary : colors.textMuted }]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading assignments…
              </Text>
            </View>
          ) : error ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Assignments unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>{error}</Text>
              <Button label="Try again" onPress={() => void loadAssignments()} />
            </Card>
          ) : visibleAssignments.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={ClipboardCheck}
                title={emptyTitle(selectedFilter)}
                description={emptyDescription(selectedFilter)}
              />
              {selectedFilter === 'all' || selectedFilter === 'pending' ? (
                <View style={styles.emptyAction}>
                  <Button
                    label="Add an assignment"
                    icon={Plus}
                    onPress={() => router.push('/assignment-form')}
                  />
                </View>
              ) : null}
            </Card>
          ) : (
            <View style={styles.assignmentList}>
              <Text style={[styles.count, { color: colors.textMuted }]}>
                {visibleAssignments.length}{' '}
                {visibleAssignments.length === 1 ? 'assignment' : 'assignments'}
              </Text>
              {visibleAssignments.map((assignment) => {
                const overdue = isAssignmentOverdue(assignment);
                const course = courseNames[assignment.courseId];
                const isMutating = mutatingId === assignment.id;
                return (
                  <Card key={assignment.id} style={styles.assignmentCard}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.assignmentTitle, { color: colors.text }]}>
                        {assignment.title}
                      </Text>
                      <PriorityBadge priority={assignment.priority} />
                    </View>
                    <Text style={[styles.courseName, { color: colors.textMuted }]}>
                      {course?.name ?? 'Course unavailable'}
                      {course?.archived ? ' · Archived' : ''}
                    </Text>
                    {assignment.description ? (
                      <Text style={[styles.description, { color: colors.textMuted }]}>
                        {assignment.description}
                      </Text>
                    ) : null}
                    <View style={styles.deadlineRow}>
                      {overdue ? (
                        <Flag color={colors.danger} size={16} />
                      ) : (
                        <CalendarClock color={colors.primary} size={16} />
                      )}
                      <Text
                        style={[
                          styles.deadline,
                          { color: overdue ? colors.danger : colors.text },
                        ]}
                      >
                        {overdue ? 'Overdue · ' : 'Due '}
                        {formatDeadline(assignment.dueAt)}
                      </Text>
                    </View>
                    <View style={styles.statusRow}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor:
                              assignment.status === 'completed' ? colors.success : colors.warning,
                          },
                        ]}
                      />
                      <Text style={[styles.statusText, { color: colors.textMuted }]}>
                        {formatStatus(assignment.status)}
                      </Text>
                    </View>
                    <View style={styles.actionRows}>
                      <View style={styles.actionButton}>
                        <Button
                          label={assignment.status === 'completed' ? 'Mark pending' : 'Complete'}
                          icon={assignment.status === 'completed' ? Clock3 : Check}
                          variant="secondary"
                          disabled={isMutating}
                          loading={isMutating && mutatingAction === 'status'}
                          onPress={() => void updateStatus(assignment)}
                        />
                      </View>
                      <View style={styles.actionButton}>
                        <Button
                          label="Edit"
                          icon={Pencil}
                          variant="secondary"
                          disabled={isMutating}
                          onPress={() =>
                            router.push({
                              pathname: '/assignment-form',
                              params: { id: assignment.id },
                            })
                          }
                        />
                      </View>
                      <View style={styles.deleteButton}>
                        <Button
                          label="Delete"
                          icon={Trash2}
                          variant="danger"
                          disabled={isMutating}
                          loading={isMutating && mutatingAction === 'delete'}
                          onPress={() => confirmDelete(assignment)}
                        />
                      </View>
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PriorityBadge({ priority }: { priority: Assignment['priority'] }) {
  const colors = useThemeColors();
  const color =
    priority === 'high' ? colors.danger : priority === 'medium' ? colors.warning : colors.success;

  return (
    <View style={[styles.priorityBadge, { backgroundColor: `${color}1A` }]}>
      <Text style={[styles.priorityText, { color }]}>{priority}</Text>
    </View>
  );
}

function emptyTitle(filter: AssignmentListFilter) {
  if (filter === 'completed') return 'No completed assignments';
  if (filter === 'overdue') return 'Nothing overdue';
  if (filter === 'pending') return 'All caught up';
  return 'No assignments yet';
}

function emptyDescription(filter: AssignmentListFilter) {
  if (filter === 'completed') return 'Completed assignments will be kept here.';
  if (filter === 'overdue') return 'Assignments past their deadline will show up here.';
  if (filter === 'pending') return 'You have no assignments waiting to be completed.';
  return 'Add an assignment to keep track of your course deadlines.';
}

function formatDeadline(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatStatus(status: Assignment['status']) {
  if (status === 'completed') return 'Completed';
  if (status === 'in_progress') return 'In progress';
  return 'Pending';
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xxxl },
  filterBar: {
    flexDirection: 'row',
    gap: 3,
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
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm - 3,
  },
  filterLabel: { fontSize: 12, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  emptyCard: { marginTop: spacing.xs },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  assignmentList: { gap: spacing.md },
  count: { marginBottom: spacing.xs, fontSize: 12, fontWeight: '700' },
  assignmentCard: { padding: spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  assignmentTitle: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800' },
  priorityBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
  },
  priorityText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  courseName: { marginTop: spacing.xs, fontSize: 12 },
  description: { marginTop: spacing.md, fontSize: 13, lineHeight: 19 },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
  deadline: { flex: 1, fontSize: 13, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: '600' },
  actionRows: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  actionButton: { flex: 1 },
  deleteButton: { flex: 1 },
});
