import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, CalendarDays, Check, GraduationCap, Plus } from 'lucide-react-native';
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
import {
  calculateAssessmentPercentage,
} from '@/domain/grade-calculations';
import {
  DEFAULT_GRADING_SCALE,
  normalizeGradingScale,
  resolveGrade,
} from '@/domain/grading-scale';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { GradeRepository } from '@/repositories/grade-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

const normalizedDefaultScale = normalizeGradingScale(DEFAULT_GRADING_SCALE);

export default function GradeFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const gradeId = typeof routeId === 'string' ? routeId : undefined;
  const gradeRepository = useMemo(() => new GradeRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [archivedSelectedCourse, setArchivedSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('');
  const [assessmentDate, setAssessmentDate] = useState<Date | null>(null);
  const [notes, setNotes] = useState('');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerDraft, setPickerDraft] = useState<Date | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [gradeLoading, setGradeLoading] = useState(Boolean(gradeId));
  const [isSaving, setIsSaving] = useState(false);
  const [courseLoadError, setCourseLoadError] = useState<string | null>(null);
  const [gradeLoadError, setGradeLoadError] = useState<string | null>(null);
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
    if (!gradeId) return;
    let active = true;

    gradeRepository
      .getById(gradeId)
      .then(async (entry) => {
        if (!active) return;
        if (!entry) {
          setGradeLoadError('This grade record could not be found.');
          return;
        }
        const course = await courseRepository.getById(entry.courseId);
        if (!active) return;
        setSelectedCourseId(entry.courseId);
        setTitle(entry.title);
        setScore(entry.score === null ? '' : String(entry.score));
        setMaxScore(entry.maxScore === null ? '' : String(entry.maxScore));
        setAssessmentDate(
          entry.assessmentDate ? dateOnly(new Date(`${entry.assessmentDate}T00:00:00`)) : null
        );
        setNotes(entry.notes ?? '');
        if (course?.archivedAt) setArchivedSelectedCourse(course);
      })
      .catch((caught: unknown) => {
        if (active) {
          setGradeLoadError(caught instanceof Error ? caught.message : 'Grade could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setGradeLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseRepository, gradeId, gradeRepository]);

  const availableCourses = useMemo(() => {
    if (!archivedSelectedCourse) return courses;
    return [
      archivedSelectedCourse,
      ...courses.filter((course) => course.id !== archivedSelectedCourse.id),
    ];
  }, [archivedSelectedCourse, courses]);

  const scoreValue = parseNumericInput(score);
  const maxScoreValue = parseNumericInput(maxScore);
  const percentage =
    scoreValue !== null &&
    maxScoreValue !== null &&
    Number.isFinite(scoreValue) &&
    Number.isFinite(maxScoreValue) &&
    scoreValue >= 0 &&
    maxScoreValue > 0 &&
    scoreValue <= maxScoreValue
      ? calculateAssessmentPercentage(scoreValue, maxScoreValue)
      : null;
  const previewGrade = percentage === null ? null : resolveGrade(percentage, normalizedDefaultScale);

  const openDatePicker = () => {
    const value = assessmentDate ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: 'date',
        onValueChange: (_event, selectedDate) => {
          if (!selectedDate) return;
          setAssessmentDate(dateOnly(selectedDate));
          setFormError(null);
        },
      });
      return;
    }
    setPickerDraft(value);
    setPickerVisible(true);
  };

  const closePicker = () => {
    setPickerVisible(false);
    setPickerDraft(null);
  };

  const applyPickerValue = () => {
    if (pickerDraft) setAssessmentDate(dateOnly(pickerDraft));
    setFormError(null);
    closePicker();
  };

  const saveGrade = async () => {
    const trimmedTitle = title.trim();
    if (!selectedCourseId) {
      setFormError('Choose a course for this assessment.');
      return;
    }
    if (!trimmedTitle) {
      setFormError('Enter an assessment title.');
      return;
    }
    if (scoreValue === null || !Number.isFinite(scoreValue) || scoreValue < 0) {
      setFormError('Enter a valid, non-negative score obtained.');
      return;
    }
    if (
      maxScoreValue === null ||
      !Number.isFinite(maxScoreValue) ||
      maxScoreValue <= 0
    ) {
      setFormError('Maximum score must be greater than zero.');
      return;
    }
    if (scoreValue > maxScoreValue) {
      setFormError('Score obtained must not exceed the maximum score.');
      return;
    }
    if (!assessmentDate) {
      setFormError('Choose the assessment date.');
      return;
    }

    const input = {
      courseId: selectedCourseId,
      title: trimmedTitle,
      score: scoreValue,
      maxScore: maxScoreValue,
      assessmentDate: toIsoDate(assessmentDate),
      notes,
    };
    setIsSaving(true);
    setFormError(null);
    try {
      if (gradeId) {
        const updated = await gradeRepository.update(gradeId, input);
        if (!updated) throw new Error('This grade record no longer exists.');
      } else {
        await gradeRepository.create(input);
      }

      Alert.alert(
        gradeId ? 'Grade updated' : 'Grade recorded',
        `${trimmedTitle} has been saved on this device.`,
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      setFormError(
        caught instanceof ConflictError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'The grade could not be saved.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const isLoading = coursesLoading || gradeLoading;
  const loadError = courseLoadError ?? gradeLoadError;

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
            <Text style={[styles.backLabel, { color: colors.primary }]}>Grades</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={gradeId ? 'UPDATE YOUR RESULT' : 'RECORD YOUR RESULT'}
            title={gradeId ? 'Edit grade' : 'Add grade'}
            subtitle="Enter an assessment score to calculate its percentage and letter grade."
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                {gradeId ? 'Loading grade…' : 'Loading courses…'}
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
                icon={GraduationCap}
                title="Add a course first"
                description="Grade records must be linked to one of your active courses."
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

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Assessment title</Text>
                <InputField
                  accessibilityLabel="Assessment title"
                  placeholder="e.g. Midterm Exam"
                  value={title}
                  onChangeText={(value) => {
                    setTitle(value);
                    setFormError(null);
                  }}
                  autoCapitalize="sentences"
                  returnKeyType="next"
                  maxLength={160}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Score obtained</Text>
                <InputField
                  accessibilityLabel="Score obtained"
                  placeholder="e.g. 45"
                  value={score}
                  onChangeText={(value) => {
                    setScore(value);
                    setFormError(null);
                  }}
                  keyboardType="decimal-pad"
                  maxLength={12}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Maximum score</Text>
                <InputField
                  accessibilityLabel="Maximum score"
                  placeholder="e.g. 50"
                  value={maxScore}
                  onChangeText={(value) => {
                    setMaxScore(value);
                    setFormError(null);
                  }}
                  keyboardType="decimal-pad"
                  maxLength={12}
                />

                {percentage !== null && previewGrade ? (
                  <View style={[styles.preview, { backgroundColor: colors.primarySoft }]}>
                    <Text style={[styles.previewLabel, { color: colors.textMuted }]}>
                      CALCULATED RESULT
                    </Text>
                    <Text style={[styles.previewValue, { color: colors.primary }]}>
                      {percentage.toFixed(1)}% · {previewGrade.label} ·{' '}
                      {previewGrade.points.toFixed(1)} GPA points
                    </Text>
                  </View>
                ) : null}

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Assessment date</Text>
                <Button
                  label={assessmentDate ? formatDate(assessmentDate) : 'Choose assessment date'}
                  icon={CalendarDays}
                  variant="secondary"
                  onPress={openDatePicker}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Notes (optional)</Text>
                <InputField
                  accessibilityLabel="Grade notes"
                  placeholder="Add feedback or details"
                  value={notes}
                  onChangeText={setNotes}
                  autoCapitalize="sentences"
                  multiline
                  textAlignVertical="top"
                  style={styles.notesInput}
                  maxLength={2000}
                />

                <Text style={[styles.scaleNote, { color: colors.textMuted }]}>
                  Default scale: A 90+, B 80+, C 70+, D 60+, F below 60. Your institution may use a
                  different scale.
                </Text>
                {formError ? (
                  <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                    {formError}
                  </Text>
                ) : null}
              </View>
              <Button
                label={isSaving ? 'Saving…' : gradeId ? 'Save changes' : 'Add grade'}
                icon={gradeId ? Check : Plus}
                loading={isSaving}
                onPress={() => void saveGrade()}
                accessibilityHint="Saves this grade to your device"
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {Platform.OS === 'ios' ? (
        <Modal
          visible={pickerVisible}
          transparent
          animationType="slide"
          onRequestClose={closePicker}
        >
          <View style={styles.modalBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close assessment date picker"
              onPress={closePicker}
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.pickerSheet, { backgroundColor: colors.surface }]}>
              <View style={styles.pickerHeader}>
                <Text style={[styles.pickerTitle, { color: colors.text }]}>
                  Assessment date
                </Text>
                <Pressable accessibilityRole="button" onPress={closePicker}>
                  <Text style={[styles.pickerCancel, { color: colors.textMuted }]}>Cancel</Text>
                </Pressable>
              </View>
              {pickerDraft ? (
                <DateTimePicker
                  value={pickerDraft}
                  mode="date"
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

function parseNumericInput(value: string): number | null {
  if (!value.trim()) return null;
  return Number(value.trim().replace(',', '.'));
}

function dateOnly(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function toIsoDate(value: Date) {
  const year = String(value.getFullYear()).padStart(4, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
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
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorText: { marginBottom: spacing.lg, fontSize: 14, lineHeight: 20 },
  emptyAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  form: {
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    marginBottom: spacing.lg,
  },
  fieldLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, fontSize: 14, fontWeight: '700' },
  courseOptions: { gap: spacing.sm, paddingRight: spacing.xs },
  courseOption: {
    maxWidth: 250,
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radii.pill,
  },
  courseOptionText: { fontSize: 13, fontWeight: '700' },
  preview: { padding: spacing.md, marginTop: spacing.md, borderRadius: radii.sm },
  previewLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  previewValue: { marginTop: spacing.xs, fontSize: 14, fontWeight: '800' },
  notesInput: { minHeight: 92, paddingTop: spacing.md },
  scaleNote: { marginTop: spacing.md, fontSize: 11, lineHeight: 16 },
  formError: { marginTop: spacing.md, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  pickerSheet: {
    padding: spacing.xl,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  pickerTitle: { fontSize: 16, fontWeight: '800' },
  pickerCancel: { fontSize: 14, fontWeight: '600' },
});
