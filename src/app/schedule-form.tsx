import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Check, Clock3, MapPin, Plus } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InputField } from '@/components/ui/InputField';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import { ConflictError } from '@/domain/errors';
import { scheduleWeekdays } from '@/domain/schedule';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type PickerMode = 'start' | 'end';

export default function ScheduleFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const sessionId = typeof routeId === 'string' ? routeId : undefined;
  const scheduleRepository = useMemo(() => new ClassScheduleRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [weekday, setWeekday] = useState<number | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickerDraft, setPickerDraft] = useState<Date | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(Boolean(sessionId));
  const [isSaving, setIsSaving] = useState(false);
  const [courseLoadError, setCourseLoadError] = useState<string | null>(null);
  const [sessionLoadError, setSessionLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setCoursesLoading(true);
    try {
      setCourses(await courseRepository.getAllActive());
      setCourseLoadError(null);
    } catch (caught) {
      setCourseLoadError(
        caught instanceof Error ? caught.message : 'Active courses could not be loaded.'
      );
    } finally {
      setCoursesLoading(false);
    }
  }, [courseRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadCourses();
    }, [loadCourses])
  );

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    scheduleRepository
      .getById(sessionId)
      .then((session) => {
        if (!active) return;
        if (!session) {
          setSessionLoadError('This class session could not be found.');
          return;
        }
        setSelectedCourseId(session.courseId);
        setTitle(session.title);
        setLocation(session.location ?? '');
        setWeekday(session.dayOfWeek);
        setStartsAt(session.startsAt);
        setEndsAt(session.endsAt);
      })
      .catch((caught: unknown) => {
        if (active) {
          setSessionLoadError(
            caught instanceof Error ? caught.message : 'Class session could not be loaded.'
          );
        }
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });

    return () => {
      active = false;
    };
  }, [scheduleRepository, sessionId]);

  const openTimePicker = (mode: PickerMode) => {
    const selected = mode === 'start' ? startsAt : endsAt;
    const value = selected ? dateAtTime(selected) : new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: 'time',
        is24Hour: false,
        onValueChange: (_event, selectedTime) => {
          if (!selectedTime) return;
          if (mode === 'start') setStartsAt(formatTimeValue(selectedTime));
          else setEndsAt(formatTimeValue(selectedTime));
          setFormError(null);
        },
      });
      return;
    }

    setPickerDraft(value);
    setPickerMode(mode);
  };

  const closePicker = () => {
    setPickerMode(null);
    setPickerDraft(null);
  };

  const applyPickerValue = () => {
    if (pickerDraft && pickerMode === 'start') setStartsAt(formatTimeValue(pickerDraft));
    if (pickerDraft && pickerMode === 'end') setEndsAt(formatTimeValue(pickerDraft));
    setFormError(null);
    closePicker();
  };

  const saveSession = async () => {
    const trimmedTitle = title.trim();
    if (!selectedCourseId) return setFormError('Choose an active course.');
    if (!trimmedTitle) return setFormError('Enter a class title.');
    if (weekday === null) return setFormError('Choose a weekday.');
    if (!startsAt || !endsAt) return setFormError('Choose both a start and end time.');
    if (startsAt >= endsAt) return setFormError('End time must be after start time.');

    const values = {
      courseId: selectedCourseId,
      title: trimmedTitle,
      dayOfWeek: weekday,
      startsAt,
      endsAt,
      location,
    };
    setIsSaving(true);
    setFormError(null);
    try {
      if (sessionId) {
        const updated = await scheduleRepository.update(sessionId, values);
        if (!updated) throw new Error('This class session no longer exists.');
      } else {
        await scheduleRepository.create(values);
      }

      const reminderError = await synchronizeRemindersAfterChange(database);
      Alert.alert(
        sessionId ? 'Class updated' : 'Class added',
        reminderError
          ? `${trimmedTitle} was saved, but reminders could not be updated: ${reminderError}`
          : `${trimmedTitle} has been saved to your weekly schedule.`,
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      if (caught instanceof ConflictError) {
        setFormError('This class overlaps another class on the selected day. Choose a different time.');
      } else {
        setFormError(caught instanceof Error ? caught.message : 'The class could not be saved.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const isLoading = coursesLoading || sessionLoading;
  const loadError = courseLoadError ?? sessionLoadError;

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}
    >
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <ArrowLeft color={colors.primary} size={19} />
            <Text style={[styles.backLabel, { color: colors.primary }]}>Schedule</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={sessionId ? 'UPDATE YOUR WEEK' : 'PLAN YOUR WEEK'}
            title={sessionId ? 'Edit class' : 'Add class'}
            subtitle="Set a recurring weekly class for one of your active courses."
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                {sessionId ? 'Loading class…' : 'Loading courses…'}
              </Text>
            </View>
          ) : loadError ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorText, { color: colors.text }]}>{loadError}</Text>
              <Button
                label={courseLoadError ? 'Try again' : 'Go back'}
                onPress={() => (courseLoadError ? void loadCourses() : router.back())}
              />
            </Card>
          ) : courses.length === 0 ? (
            <Card>
              <EmptyState
                icon={MapPin}
                title="Add a course first"
                description="Weekly classes need to belong to one of your active courses."
              />
              <View style={styles.emptyAction}>
                <Button label="Go to Courses" icon={Plus} onPress={() => router.push('/courses')} />
              </View>
            </Card>
          ) : (
            <>
              <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>Course</Text>
                <ScrollView
                  horizontal
                  contentContainerStyle={styles.courseOptions}
                  showsHorizontalScrollIndicator={false}
                >
                  {courses.map((course) => {
                    const selected = selectedCourseId === course.id;
                    return (
                      <Pressable
                        key={course.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setSelectedCourseId(course.id);
                          setFormError(null);
                        }}
                        style={[
                          styles.courseOption,
                          {
                            backgroundColor: selected ? colors.primarySoft : colors.surfaceSubtle,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[styles.courseOptionText, { color: selected ? colors.primary : colors.text }]}
                        >
                          {course.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Class title</Text>
                <InputField
                  accessibilityLabel="Class title"
                  placeholder="e.g. Lecture"
                  value={title}
                  onChangeText={(value) => {
                    setTitle(value);
                    setFormError(null);
                  }}
                  autoCapitalize="sentences"
                  returnKeyType="next"
                  maxLength={120}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Weekday</Text>
                <View style={styles.weekdayOptions}>
                  {scheduleWeekdays.map((day) => {
                    const selected = weekday === day.value;
                    return (
                      <Pressable
                        key={day.value}
                        accessibilityRole="button"
                        accessibilityLabel={day.name}
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setWeekday(day.value);
                          setFormError(null);
                        }}
                        style={[
                          styles.weekdayOption,
                          {
                            backgroundColor: selected ? colors.primarySoft : colors.surfaceSubtle,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.weekdayLabel, { color: selected ? colors.primary : colors.textMuted }]}>
                          {day.short}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Class time</Text>
                <View style={styles.timeRow}>
                  <View style={styles.timeButton}>
                    <Button
                      label={startsAt ? formatTimeLabel(startsAt) : 'Start time'}
                      icon={Clock3}
                      variant="secondary"
                      onPress={() => openTimePicker('start')}
                      accessibilityHint="Choose the class start time"
                    />
                  </View>
                  <View style={styles.timeButton}>
                    <Button
                      label={endsAt ? formatTimeLabel(endsAt) : 'End time'}
                      icon={Clock3}
                      variant="secondary"
                      onPress={() => openTimePicker('end')}
                      accessibilityHint="Choose the class end time"
                    />
                  </View>
                </View>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Location (optional)</Text>
                <InputField
                  accessibilityLabel="Class location"
                  placeholder="e.g. Science Hall 204"
                  value={location}
                  onChangeText={setLocation}
                  autoCapitalize="words"
                  maxLength={120}
                />

                {formError ? (
                  <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                    {formError}
                  </Text>
                ) : null}
              </View>
              <Button
                label={isSaving ? 'Saving…' : sessionId ? 'Save changes' : 'Add class'}
                icon={sessionId ? Check : Plus}
                loading={isSaving}
                onPress={() => void saveSession()}
                accessibilityHint="Saves this recurring class to your device"
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {Platform.OS === 'ios' ? (
        <Modal visible={pickerMode !== null} transparent animationType="slide" onRequestClose={closePicker}>
          <View style={styles.modalBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close time picker"
              onPress={closePicker}
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.pickerSheet, { backgroundColor: colors.surface }]}>
              <View style={styles.pickerHeader}>
                <Text style={[styles.pickerTitle, { color: colors.text }]}>
                  {pickerMode === 'start' ? 'Choose start time' : 'Choose end time'}
                </Text>
                <Pressable accessibilityRole="button" onPress={closePicker}>
                  <Text style={[styles.pickerCancel, { color: colors.textMuted }]}>Cancel</Text>
                </Pressable>
              </View>
              {pickerMode && pickerDraft ? (
                <DateTimePicker
                  value={pickerDraft}
                  mode="time"
                  display="spinner"
                  onChange={(_event, value) => {
                    if (value) setPickerDraft(value);
                  }}
                />
              ) : null}
              <Button label="Set time" onPress={applyPickerValue} />
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

function dateAtTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return date;
}

function formatTimeValue(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatTimeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    dateAtTime(value)
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { marginLeft: spacing.sm, fontSize: 14, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorText: { marginBottom: spacing.md, fontSize: 14, lineHeight: 20 },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  form: { padding: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, marginBottom: spacing.lg },
  fieldLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, fontSize: 14, fontWeight: '700' },
  courseOptions: { gap: spacing.sm, paddingRight: spacing.xs },
  courseOption: { maxWidth: 230, minHeight: 42, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: radii.pill },
  courseOptionText: { fontSize: 13, fontWeight: '700' },
  weekdayOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  weekdayOption: { minWidth: 41, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radii.sm },
  weekdayLabel: { fontSize: 12, fontWeight: '700' },
  timeRow: { flexDirection: 'row', gap: spacing.sm },
  timeButton: { flex: 1 },
  formError: { marginTop: spacing.md, fontSize: 13, fontWeight: '600', lineHeight: 19 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  pickerSheet: { padding: spacing.xl, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  pickerTitle: { fontSize: 16, fontWeight: '800' },
  pickerCancel: { fontSize: 14, fontWeight: '600' },
});

