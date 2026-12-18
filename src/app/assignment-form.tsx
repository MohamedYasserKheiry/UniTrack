import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Plus,
} from 'lucide-react-native';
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
import { useThemeColors } from '@/theme/use-theme-colors';
import { spacing } from '@/theme/colors';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import {
  AssignmentRepository,
  type AssignmentPriority,
} from '@/repositories/assignment-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';

type PickerMode = 'date' | 'time';

const priorities: { value: AssignmentPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export default function AssignmentFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const assignmentId = typeof routeId === 'string' ? routeId : undefined;
  const assignmentRepository = useMemo(() => new AssignmentRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [archivedSelectedCourse, setArchivedSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<AssignmentPriority>('medium');
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [dueTime, setDueTime] = useState<Date | null>(null);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickerDraft, setPickerDraft] = useState<Date | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [assignmentLoading, setAssignmentLoading] = useState(Boolean(assignmentId));
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [courseLoadError, setCourseLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setCoursesLoading(true);
    try {
      setCourses(await courseRepository.getAllActive());
      setCourseLoadError(null);
    } catch (caught) {
      setCourseLoadError(caught instanceof Error ? caught.message : 'Courses could not be loaded.');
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
    if (!assignmentId) return;
    let active = true;

    assignmentRepository
      .getById(assignmentId)
      .then(async (assignment) => {
        if (!active) return;
        if (!assignment) {
          setLoadError('This assignment could not be found.');
          return;
        }
        const course = await courseRepository.getById(assignment.courseId);
        if (!active) return;
        setSelectedCourseId(assignment.courseId);
        setTitle(assignment.title);
        setDescription(assignment.description ?? '');
        setPriority(assignment.priority);
        const due = new Date(assignment.dueAt);
        setDueDate(dateOnly(due));
        setDueTime(timeOnly(due));
        if (course?.archivedAt) setArchivedSelectedCourse(course);
      })
      .catch((caught: unknown) => {
        if (active) {
          setLoadError(caught instanceof Error ? caught.message : 'Assignment could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setAssignmentLoading(false);
      });

    return () => {
      active = false;
    };
  }, [assignmentId, assignmentRepository, courseRepository]);

  const availableCourses = useMemo(() => {
    if (!archivedSelectedCourse) return courses;
    return [archivedSelectedCourse, ...courses.filter((course) => course.id !== archivedSelectedCourse.id)];
  }, [archivedSelectedCourse, courses]);

  const openPicker = (mode: PickerMode) => {
    const selected = mode === 'date' ? dueDate : dueTime;
    const value = selected ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode,
        is24Hour: false,
        onValueChange: (_event, selectedDate) => {
          if (!selectedDate) return;
          if (mode === 'date') setDueDate(dateOnly(selectedDate));
          else setDueTime(timeOnly(selectedDate));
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
    if (pickerDraft && pickerMode === 'date') setDueDate(dateOnly(pickerDraft));
    if (pickerDraft && pickerMode === 'time') setDueTime(timeOnly(pickerDraft));
    setFormError(null);
    closePicker();
  };

  const saveAssignment = async () => {
    const trimmedTitle = title.trim();
    if (!selectedCourseId) {
      setFormError('Choose a course for this assignment.');
      return;
    }
    if (!trimmedTitle) {
      setFormError('Enter an assignment title.');
      return;
    }
    if (!dueDate || !dueTime) {
      setFormError('Choose both a due date and a due time.');
      return;
    }

    const dueAt = new Date(
      dueDate.getFullYear(),
      dueDate.getMonth(),
      dueDate.getDate(),
      dueTime.getHours(),
      dueTime.getMinutes()
    ).toISOString();
    setIsSaving(true);
    setFormError(null);
    try {
      if (assignmentId) {
        const updated = await assignmentRepository.update(assignmentId, {
          courseId: selectedCourseId,
          title: trimmedTitle,
          description,
          dueAt,
          priority,
        });
        if (!updated) throw new Error('This assignment no longer exists.');
      } else {
        await assignmentRepository.create({
          courseId: selectedCourseId,
          title: trimmedTitle,
          description,
          dueAt,
          priority,
        });
      }

      const reminderError = await synchronizeRemindersAfterChange(database);
      Alert.alert(
        assignmentId ? 'Assignment updated' : 'Assignment added',
        reminderError
          ? `${trimmedTitle} was saved, but reminders could not be updated: ${reminderError}`
          : `${trimmedTitle} has been saved on this device.`,
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Assignment could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const isLoading = coursesLoading || assignmentLoading;
  const courseError = courseLoadError !== null || loadError !== null;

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
            <Text style={[styles.backLabel, { color: colors.primary }]}>Assignments</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={assignmentId ? 'UPDATE YOUR PLAN' : 'PLAN AHEAD'}
            title={assignmentId ? 'Edit assignment' : 'Add assignment'}
            subtitle={
              assignmentId
                ? 'Keep the course, deadline, and priority current.'
                : 'Add a deadline and keep your next steps clear.'
            }
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                {assignmentId ? 'Loading assignment…' : 'Loading courses…'}
              </Text>
            </View>
          ) : courseError ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorText, { color: colors.text }]}>
                {courseLoadError ?? loadError}
              </Text>
              <Button
                label={courseLoadError ? 'Try again' : 'Go back'}
                onPress={() => (courseLoadError ? void loadCourses() : router.back())}
              />
            </Card>
          ) : (
            <>
              {availableCourses.length === 0 ? (
                <Card style={styles.emptyCard}>
                  <EmptyState
                    icon={CalendarDays}
                    title="Add a course first"
                    description="Assignments need to belong to one of your active courses."
                  />
                  <View style={styles.emptyAction}>
                    <Button
                      label="Go to Courses"
                      icon={Plus}
                      onPress={() => router.push('/courses')}
                    />
                  </View>
                </Card>
              ) : (
                <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>Course</Text>
                  <ScrollView
                    horizontal
                    contentContainerStyle={styles.courseOptions}
                    showsHorizontalScrollIndicator={false}
                  >
                    {availableCourses.map((course) => {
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
                            style={[
                              styles.courseOptionText,
                              { color: selected ? colors.primary : colors.text },
                            ]}
                          >
                            {course.name}
                            {course.archivedAt ? ' · Archived' : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <Text style={[styles.fieldLabel, { color: colors.text }]}>Assignment title</Text>
                  <InputField
                    accessibilityLabel="Assignment title"
                    placeholder="e.g. Research paper"
                    value={title}
                    onChangeText={(value) => {
                      setTitle(value);
                      setFormError(null);
                    }}
                    autoCapitalize="sentences"
                    returnKeyType="next"
                    maxLength={160}
                  />

                  <Text style={[styles.fieldLabel, { color: colors.text }]}>
                    Description (optional)
                  </Text>
                  <InputField
                    accessibilityLabel="Assignment description"
                    placeholder="Add notes or instructions"
                    value={description}
                    onChangeText={setDescription}
                    autoCapitalize="sentences"
                    multiline
                    textAlignVertical="top"
                    style={styles.descriptionInput}
                    maxLength={2000}
                  />

                  <Text style={[styles.fieldLabel, { color: colors.text }]}>Priority</Text>
                  <View style={styles.priorityOptions}>
                    {priorities.map(({ value, label }) => {
                      const selected = priority === value;
                      return (
                        <Pressable
                          key={value}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setPriority(value)}
                          style={[
                            styles.priorityOption,
                            {
                              backgroundColor: selected ? colors.primarySoft : colors.surfaceSubtle,
                              borderColor: selected ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          {selected ? <Check color={colors.primary} size={15} /> : null}
                          <Text
                            style={[
                              styles.priorityLabel,
                              { color: selected ? colors.primary : colors.textMuted },
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.fieldLabel, { color: colors.text }]}>Due date and time</Text>
                  <View style={styles.datetimeRow}>
                    <View style={styles.datetimeButton}>
                      <Button
                        label={dueDate ? formatDate(dueDate) : 'Choose date'}
                        icon={CalendarDays}
                        variant="secondary"
                        onPress={() => openPicker('date')}
                      />
                    </View>
                    <View style={styles.datetimeButton}>
                      <Button
                        label={dueTime ? formatTime(dueTime) : 'Choose time'}
                        icon={Clock3}
                        variant="secondary"
                        onPress={() => openPicker('time')}
                      />
                    </View>
                  </View>

                  {formError ? (
                    <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                      {formError}
                    </Text>
                  ) : null}
                </View>
              )}
              {availableCourses.length > 0 ? (
                <Button
                  label={isSaving ? 'Saving…' : assignmentId ? 'Save changes' : 'Add assignment'}
                  icon={assignmentId ? Check : Plus}
                  loading={isSaving}
                  onPress={() => void saveAssignment()}
                  accessibilityHint="Saves this assignment to your device"
                />
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {Platform.OS === 'ios' ? (
        <Modal
          visible={pickerMode !== null}
          transparent
          animationType="slide"
          onRequestClose={closePicker}
        >
          <View style={styles.modalBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close date and time picker"
              onPress={closePicker}
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.pickerSheet, { backgroundColor: colors.surface }]}>
              <View style={styles.pickerHeader}>
                <Text style={[styles.pickerTitle, { color: colors.text }]}>
                  {pickerMode === 'date' ? 'Choose due date' : 'Choose due time'}
                </Text>
                <Pressable accessibilityRole="button" onPress={closePicker}>
                  <Text style={[styles.pickerCancel, { color: colors.textMuted }]}>Cancel</Text>
                </Pressable>
              </View>
              {pickerMode && pickerDraft ? (
                <DateTimePicker
                  value={pickerDraft}
                  mode={pickerMode}
                  display="spinner"
                  themeVariant={colors.background === '#11121B' ? 'dark' : 'light'}
                  onValueChange={(_event, selectedDate) => {
                    if (selectedDate) setPickerDraft(selectedDate);
                  }}
                />
              ) : null}
              <Button label="Done" onPress={applyPickerValue} />
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

function dateOnly(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function timeOnly(value: Date) {
  return new Date(1970, 0, 1, value.getHours(), value.getMinutes());
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(value);
}

function formatTime(value: Date) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(value);
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginBottom: spacing.xl,
  },
  backLabel: { marginLeft: spacing.xs, fontSize: 14, fontWeight: '700' },
  form: {
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    marginBottom: spacing.lg,
  },
  fieldLabel: { marginTop: spacing.md, marginBottom: spacing.sm, fontSize: 13, fontWeight: '700' },
  courseOptions: { gap: spacing.sm, paddingRight: spacing.sm },
  courseOption: {
    maxWidth: 240,
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 14,
  },
  courseOptionText: { fontSize: 13, fontWeight: '700' },
  descriptionInput: { minHeight: 92, paddingTop: spacing.md },
  priorityOptions: { flexDirection: 'row', gap: spacing.sm },
  priorityOption: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: 14,
  },
  priorityLabel: { fontSize: 13, fontWeight: '700' },
  datetimeRow: { flexDirection: 'row', gap: spacing.sm },
  datetimeButton: { flex: 1 },
  formError: { marginTop: spacing.md, fontSize: 13, lineHeight: 19 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorText: { marginBottom: spacing.lg, fontSize: 14, lineHeight: 20 },
  emptyCard: { marginTop: spacing.xs, marginBottom: spacing.lg },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
  pickerSheet: { padding: spacing.xl, paddingBottom: spacing.xxxl, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  pickerTitle: { fontSize: 16, fontWeight: '800' },
  pickerCancel: { fontSize: 14, fontWeight: '700' },
});
