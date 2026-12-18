import { router, useFocusEffect } from 'expo-router';
import {
  CalendarDays,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Plus,
  SquarePen,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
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
import {
  getLocalDateString,
  getScheduleDateForWeekday,
  getScheduleWeekStart,
  getSessionsForWeekday,
  scheduleWeekdays,
} from '@/domain/schedule';
import type { ClassSession } from '@/repositories/class-schedule-repository';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type ScheduleSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; sessions: ClassSession[]; courses: Course[] };

export default function ScheduleScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const scheduleRepository = useMemo(() => new ClassScheduleRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [weekStart, setWeekStart] = useState(() => getScheduleWeekStart(new Date()));
  const [selectedWeekday, setSelectedWeekday] = useState(() => new Date().getDay());
  const [snapshot, setSnapshot] = useState<ScheduleSnapshot>({ status: 'loading' });
  const loadRequestId = useRef(0);
  const now = new Date();
  const today = getLocalDateString(now);
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const currentWeekStart = getScheduleWeekStart(new Date());

  const loadSchedule = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    setSnapshot({ status: 'loading' });
    try {
      const [sessions, courses] = await Promise.all([
        scheduleRepository.getWeeklySchedule(weekStart),
        courseRepository.getAllActive(),
      ]);
      if (loadRequestId.current === requestId) {
        setSnapshot({ status: 'ready', sessions, courses });
      }
    } catch (caught) {
      console.error('Failed to load the weekly class schedule.', caught);
      if (loadRequestId.current === requestId) {
        setSnapshot({
          status: 'error',
          message:
            caught instanceof Error ? caught.message : 'The weekly schedule could not be loaded.',
        });
      }
    }
  }, [courseRepository, scheduleRepository, weekStart]);

  useFocusEffect(
    useCallback(() => {
      void loadSchedule();
      return () => {
        loadRequestId.current += 1;
      };
    }, [loadSchedule])
  );

  const coursesById = useMemo(
    () => new Map(snapshot.status === 'ready' ? snapshot.courses.map((course) => [course.id, course]) : []),
    [snapshot]
  );
  const selectedDate = getScheduleDateForWeekday(weekStart, selectedWeekday);
  const selectedSessions =
    snapshot.status === 'ready'
      ? getSessionsForWeekday(snapshot.sessions, selectedWeekday)
      : [];
  const isCurrentWeek = weekStart === currentWeekStart;
  const isTodaySelected = isCurrentWeek && selectedDate === today;

  const changeWeek = (direction: -1 | 1) => {
    const date = new Date(`${weekStart}T12:00:00`);
    date.setDate(date.getDate() + direction * 7);
    setWeekStart(getScheduleWeekStart(date));
  };

  const openSessionForm = (session?: ClassSession) => {
    router.push({
      pathname: '/schedule-form',
      params: session ? { id: session.id } : {},
    });
  };

  const confirmDelete = (session: ClassSession) => {
    Alert.alert('Delete class?', `${session.title} will be removed from your weekly schedule.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteSession(session),
      },
    ]);
  };

  const deleteSession = async (session: ClassSession) => {
    try {
      const deleted = await scheduleRepository.delete(session.id);
      if (!deleted) throw new Error('This class session no longer exists.');
      const reminderError = await synchronizeRemindersAfterChange(database);
      await loadSchedule();
      Alert.alert(
        reminderError ? 'Class deleted; reminders need attention' : 'Class deleted',
        reminderError
          ? `${session.title} was removed, but reminders could not be updated: ${reminderError}`
          : `${session.title} was removed from your schedule.`
      );
    } catch (caught) {
      Alert.alert(
        'Could not delete class',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <ScreenHeader
            eyebrow="MAKE TIME FOR WHAT MATTERS"
            title="Schedule"
            subtitle="Your classes, organized one day at a time."
          />

          <View style={styles.weekHeading}>
            <Text style={[styles.weekTitle, { color: colors.text }]}>Weekly timetable</Text>
            <View style={styles.weekActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous week"
                onPress={() => changeWeek(-1)}
                style={[styles.weekArrow, { backgroundColor: colors.surface }]}
              >
                <ChevronLeft color={colors.textMuted} size={19} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next week"
                onPress={() => changeWeek(1)}
                style={[styles.weekArrow, { backgroundColor: colors.surface }]}
              >
                <ChevronRight color={colors.textMuted} size={19} />
              </Pressable>
            </View>
          </View>

          <View style={styles.weekStrip}>
            {scheduleWeekdays.map((day) => {
              const date = getScheduleDateForWeekday(weekStart, day.value);
              const selected = day.value === selectedWeekday;
              const isToday = isCurrentWeek && date === today;
              return (
                <Pressable
                  key={day.value}
                  accessibilityRole="button"
                  accessibilityLabel={day.name}
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedWeekday(day.value)}
                  style={[
                    styles.dayButton,
                    {
                      backgroundColor: selected ? colors.primary : colors.surface,
                      borderColor: isToday && !selected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayName,
                      { color: selected ? '#FFFFFF' : isToday ? colors.primary : colors.textMuted },
                    ]}
                  >
                    {day.short}
                  </Text>
                  <Text style={[styles.dayNumber, { color: selected ? '#FFFFFF' : colors.text }]}>
                    {new Date(`${date}T12:00:00`).getDate()}
                  </Text>
                  {isToday ? (
                    <View
                      accessibilityLabel="Today"
                      style={[styles.todayDot, { backgroundColor: selected ? '#FFFFFF' : colors.primary }]}
                    />
                  ) : (
                    <View style={styles.todayDot} />
                  )}
                </Pressable>
              );
            })}
          </View>

          <Button
            label="Add class"
            icon={Plus}
            onPress={() => openSessionForm()}
            accessibilityHint="Opens the form to add a recurring weekly class"
          />

          <View style={styles.selectedDayHeading}>
            <View>
              <Text style={[styles.selectedDayTitle, { color: colors.text }]}>
                {scheduleWeekdays.find((day) => day.value === selectedWeekday)?.name}
                {isTodaySelected ? ' · Today' : ''}
              </Text>
              <Text style={[styles.selectedDate, { color: colors.textMuted }]}>
                {formatSelectedDate(selectedDate)}
              </Text>
            </View>
            <CalendarDays color={colors.primary} size={20} />
          </View>

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading your schedule…
              </Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Schedule unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadSchedule()} />
            </Card>
          ) : selectedSessions.length === 0 ? (
            <Card>
              <EmptyState
                icon={CalendarDays}
                title="No classes scheduled"
                description={`Add a class for ${scheduleWeekdays.find((day) => day.value === selectedWeekday)?.name} to see it here each week.`}
              />
            </Card>
          ) : (
            <View style={styles.sessionList}>
              {selectedSessions.map((session) => {
                const course = coursesById.get(session.courseId);
                return (
                  <Card key={session.id} style={styles.sessionCard}>
                    <View style={styles.sessionTop}>
                      <View style={styles.sessionTitleWrap}>
                        <Text style={[styles.courseName, { color: colors.text }]}>
                          {course?.name ?? 'Course unavailable'}
                        </Text>
                        <Text style={[styles.sessionTitle, { color: colors.textMuted }]}>
                          {session.title}
                        </Text>
                      </View>
                      <View style={[styles.timeBadge, { backgroundColor: colors.primarySoft }]}>
                        <Clock3 color={colors.primary} size={15} />
                      </View>
                    </View>
                    <Text style={[styles.sessionTime, { color: colors.text }]}>
                      {formatTime(session.startsAt)} – {formatTime(session.endsAt)}
                    </Text>
                    {session.location ? (
                      <View style={styles.locationRow}>
                        <MapPin color={colors.textMuted} size={14} />
                        <Text style={[styles.locationText, { color: colors.textMuted }]}>
                          {session.location}
                        </Text>
                      </View>
                    ) : null}
                    {selectedDate < today ||
                    (selectedDate === today && session.startsAt <= currentTime) ? (
                      <View style={styles.attendanceAction}>
                        <Button
                          label="Record attendance"
                          icon={ClipboardCheck}
                          variant="secondary"
                          onPress={() =>
                            router.push({
                              pathname: '/attendance-form',
                              params: {
                                courseId: session.courseId,
                                date: selectedDate,
                                startTime: session.startsAt,
                                endTime: session.endsAt,
                              },
                            })
                          }
                        />
                      </View>
                    ) : null}
                    <View style={styles.sessionActions}>
                      <View style={styles.actionButton}>
                        <Button
                          label="Edit"
                          icon={SquarePen}
                          variant="secondary"
                          onPress={() => openSessionForm(session)}
                        />
                      </View>
                      <View style={styles.actionButton}>
                        <Button
                          label="Delete"
                          icon={Trash2}
                          variant="danger"
                          onPress={() => confirmDelete(session)}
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

function formatSelectedDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
}

function formatTime(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hour ?? 0, minute ?? 0, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xxxl, paddingBottom: spacing.xxxl },
  weekHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  weekTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  weekActions: { flexDirection: 'row', gap: spacing.sm },
  weekArrow: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  weekStrip: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.xl },
  dayButton: {
    flex: 1,
    minHeight: 76,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.sm,
  },
  dayName: { fontSize: 10, fontWeight: '700' },
  dayNumber: { marginTop: 4, fontSize: 16, fontWeight: '800' },
  todayDot: { width: 4, height: 4, marginTop: 4, borderRadius: radii.pill },
  selectedDayHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xxl,
    marginBottom: spacing.md,
  },
  selectedDayTitle: { fontSize: 18, fontWeight: '800' },
  selectedDate: { marginTop: spacing.xs, fontSize: 12 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  sessionList: { gap: spacing.md },
  sessionCard: { padding: spacing.lg },
  sessionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sessionTitleWrap: { flex: 1, marginRight: spacing.md },
  courseName: { fontSize: 16, fontWeight: '800' },
  sessionTitle: { marginTop: spacing.xs, fontSize: 12, fontWeight: '600' },
  timeBadge: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  sessionTime: { marginTop: spacing.lg, fontSize: 15, fontWeight: '700' },
  locationRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  locationText: { marginLeft: spacing.xs, fontSize: 12 },
  attendanceAction: { marginTop: spacing.md },
  sessionActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  actionButton: { flex: 1 },
});
