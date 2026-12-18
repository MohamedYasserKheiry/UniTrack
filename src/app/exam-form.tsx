import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, CalendarDays, Check, Clock3, Plus } from 'lucide-react-native';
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
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type PickerMode = 'date' | 'start' | 'end';

export default function ExamFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const examId = typeof routeId === 'string' ? routeId : undefined;
  const examRepository = useMemo(() => new ExamRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [archivedSelectedCourse, setArchivedSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [examDate, setExamDate] = useState<Date | null>(null);
  const [startTime, setStartTime] = useState<Date | null>(null);
  const [endTime, setEndTime] = useState<Date | null>(null);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickerDraft, setPickerDraft] = useState<Date | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [examLoading, setExamLoading] = useState(Boolean(examId));
  const [isSaving, setIsSaving] = useState(false);
  const [courseLoadError, setCourseLoadError] = useState<string | null>(null);
  const [examLoadError, setExamLoadError] = useState<string | null>(null);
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
    if (!examId) return;
    let active = true;

    examRepository
      .getById(examId)
      .then(async (exam) => {
        if (!active) return;
        if (!exam) {
          setExamLoadError('This exam could not be found.');
          return;
        }
        const course = await courseRepository.getById(exam.courseId);
        if (!active) return;
        setSelectedCourseId(exam.courseId);
        setTitle(exam.title);
        setLocation(exam.location ?? '');
        setNotes(exam.notes ?? '');
        const start = new Date(exam.startsAt);
        setExamDate(dateOnly(start));
        setStartTime(timeOnly(start));
        setEndTime(exam.endsAt ? timeOnly(new Date(exam.endsAt)) : null);
        if (course?.archivedAt) setArchivedSelectedCourse(course);
      })
      .catch((caught: unknown) => {
        if (active) {
          setExamLoadError(caught instanceof Error ? caught.message : 'Exam could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setExamLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseRepository, examId, examRepository]);

  const availableCourses = useMemo(() => {
    if (!archivedSelectedCourse) return courses;
    return [
      archivedSelectedCourse,
      ...courses.filter((course) => course.id !== archivedSelectedCourse.id),
    ];
  }, [archivedSelectedCourse, courses]);

  const openPicker = (mode: PickerMode) => {
    const selected =
      mode === 'date' ? examDate : mode === 'start' ? startTime : endTime;
    const value = selected ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: mode === 'date' ? 'date' : 'time',
        is24Hour: false,
        onValueChange: (_event, selectedValue) => {
          if (!selectedValue) return;
          if (mode === 'date') setExamDate(dateOnly(selectedValue));
          else if (mode === 'start') setStartTime(timeOnly(selectedValue));
          else setEndTime(timeOnly(selectedValue));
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
    if (pickerDraft && pickerMode === 'date') setExamDate(dateOnly(pickerDraft));
    if (pickerDraft && pickerMode === 'start') setStartTime(timeOnly(pickerDraft));
    if (pickerDraft && pickerMode === 'end') setEndTime(timeOnly(pickerDraft));
    setFormError(null);
    closePicker();
  };

  const saveExam = async () => {
    const trimmedTitle = title.trim();
    if (!selectedCourseId) {
      setFormError('Choose a course for this exam.');
      return;
    }
    if (!trimmedTitle) {
      setFormError('Enter an exam title.');
      return;
    }
    if (!examDate) {
      setFormError('Choose an exam date.');
      return;
    }
    if (!startTime || !endTime) {
      setFormError('Choose both a start and end time.');
      return;
    }
    const startMinutes = startTime.getHours() * 60 + startTime.getMinutes();
    const endMinutes = endTime.getHours() * 60 + endTime.getMinutes();
    if (endMinutes <= startMinutes) {
      setFormError('End time must be later than start time.');
      return;
    }

    const startsAt = combineDateAndTime(examDate, startTime);
    const endsAt = combineDateAndTime(examDate, endTime);
    setIsSaving(true);
    setFormError(null);
    try {
      if (examId) {
        const updated = await examRepository.update(examId, {
          courseId: selectedCourseId,
          title: trimmedTitle,
          startsAt,
          endsAt,
          location,
          notes,
        });
        if (!updated) throw new Error('This exam no longer exists.');
      } else {
        await examRepository.create({
          courseId: selectedCourseId,
          title: trimmedTitle,
          startsAt,
          endsAt,
          location,
          notes,
        });
      }

      const reminderError = await synchronizeRemindersAfterChange(database);
      Alert.alert(
        examId ? 'Exam updated' : 'Exam added',
        reminderError
          ? `${trimmedTitle} was saved, but reminders could not be updated: ${reminderError}`
          : `${trimmedTitle} has been saved on this device.`,
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      if (caught instanceof ConflictError) {
        setFormError(caught.message);
      } else {
        setFormError(caught instanceof Error ? caught.message : 'The exam could not be saved.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const isLoading = coursesLoading || examLoading;
  const loadError = courseLoadError ?? examLoadError;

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
            <Text style={[styles.backLabel, { color: colors.primary }]}>Exams</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={examId ? 'UPDATE YOUR EXAM' : 'PLAN AHEAD'}
            title={examId ? 'Edit exam' : 'Add exam'}
            subtitle="Choose a course, date, and time for your exam."
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                {examId ? 'Loading exam…' : 'Loading courses…'}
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
          ) : availableCourses.length === 0 ? (
            <Card>
              <EmptyState
                icon={CalendarDays}
                title="Add a course first"
                description="Exams need to belong to one of your active courses."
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

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Exam title</Text>
                <InputField
                  accessibilityLabel="Exam title"
                  placeholder="e.g. Midterm"
                  value={title}
                  onChangeText={(value) => {
                    setTitle(value);
                    setFormError(null);
                  }}
                  autoCapitalize="sentences"
                  returnKeyType="next"
                  maxLength={160}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Exam date</Text>
                <Button
                  label={examDate ? formatDate(examDate) : 'Choose exam date'}
                  icon={CalendarDays}
                  variant="secondary"
                  onPress={() => openPicker('date')}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Exam time</Text>
                <View style={styles.timeRow}>
                  <View style={styles.timeButton}>
                    <Button
                      label={startTime ? formatTime(startTime) : 'Start time'}
                      icon={Clock3}
                      variant="secondary"
                      onPress={() => openPicker('start')}
                    />
                  </View>
                  <View style={styles.timeButton}>
                    <Button
                      label={endTime ? formatTime(endTime) : 'End time'}
                      icon={Clock3}
                      variant="secondary"
                      onPress={() => openPicker('end')}
                    />
                  </View>
                </View>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Location (optional)</Text>
                <InputField
                  accessibilityLabel="Exam location"
                  placeholder="e.g. Science Hall 204"
                  value={location}
                  onChangeText={setLocation}
                  autoCapitalize="words"
                  maxLength={120}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Notes (optional)</Text>
                <InputField
                  accessibilityLabel="Exam notes"
                  placeholder="Add instructions or materials to bring"
                  value={notes}
                  onChangeText={setNotes}
                  autoCapitalize="sentences"
                  multiline
                  textAlignVertical="top"
                  style={styles.notesInput}
                  maxLength={2000}
                />

                {formError ? (
                  <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                    {formError}
                  </Text>
                ) : null}
              </View>
              <Button
                label={isSaving ? 'Saving…' : examId ? 'Save changes' : 'Add exam'}
                icon={examId ? Check : Plus}
                loading={isSaving}
                onPress={() => void saveExam()}
                accessibilityHint="Saves this exam to your device"
              />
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
              accessibilityLabel="Close exam date and time picker"
              onPress={closePicker}
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.pickerSheet, { backgroundColor: colors.surface }]}>
              <View style={styles.pickerHeader}>
                <Text style={[styles.pickerTitle, { color: colors.text }]}>
                  {pickerMode === 'date'
                    ? 'Choose exam date'
                    : pickerMode === 'start'
                      ? 'Choose start time'
                      : 'Choose end time'}
                </Text>
                <Pressable accessibilityRole="button" onPress={closePicker}>
                  <Text style={[styles.pickerCancel, { color: colors.textMuted }]}>Cancel</Text>
                </Pressable>
              </View>
              {pickerMode && pickerDraft ? (
                <DateTimePicker
                  value={pickerDraft}
                  mode={pickerMode === 'date' ? 'date' : 'time'}
                  display="spinner"
                  themeVariant={colors.background === '#11121B' ? 'dark' : 'light'}
                  onValueChange={(_event, value) => {
                    if (value) setPickerDraft(value);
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

function combineDateAndTime(date: Date, time: Date) {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    time.getHours(),
    time.getMinutes()
  ).toISOString();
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
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(value);
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { marginLeft: spacing.xs, fontSize: 14, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorText: { marginBottom: spacing.lg, fontSize: 14, lineHeight: 20 },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  form: { padding: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, marginBottom: spacing.lg },
  fieldLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, fontSize: 14, fontWeight: '700' },
  courseOptions: { gap: spacing.sm, paddingRight: spacing.xs },
  courseOption: { maxWidth: 250, minHeight: 42, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: radii.pill },
  courseOptionText: { fontSize: 13, fontWeight: '700' },
  timeRow: { flexDirection: 'row', gap: spacing.sm },
  timeButton: { flex: 1 },
  notesInput: { minHeight: 92, paddingTop: spacing.md },
  formError: { marginTop: spacing.md, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  pickerSheet: { padding: spacing.xl, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  pickerTitle: { fontSize: 16, fontWeight: '800' },
  pickerCancel: { fontSize: 14, fontWeight: '600' },
});
