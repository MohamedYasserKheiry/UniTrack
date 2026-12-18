import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ClipboardCheck,
  Clock3,
  Plus,
  X,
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
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@/domain/attendance';
import { ConflictError } from '@/domain/errors';
import { getLocalDateString } from '@/domain/schedule';
import { useDatabase } from '@/database/DatabaseProvider';
import {
  AttendanceRepository,
  type CreateAttendanceInput,
} from '@/repositories/attendance-repository';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type PickerMode = 'date' | 'start' | 'end';

const statusDescriptions: Record<AttendanceStatus, string> = {
  PRESENT: 'Attended this class',
  ABSENT: 'Did not attend',
  LATE: 'Attended, but arrived late',
  EXCUSED: 'Excused absence',
};

export default function AttendanceFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const {
    id: routeId,
    courseId: routeCourseId,
    date: routeDate,
    startTime: routeStartTime,
    endTime: routeEndTime,
  } = useLocalSearchParams<{
    id?: string;
    courseId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
  }>();
  const attendanceId = typeof routeId === 'string' ? routeId : undefined;
  const initialCourseId = typeof routeCourseId === 'string' ? routeCourseId : undefined;
  const initialDate = typeof routeDate === 'string' ? dateFromString(routeDate) : null;
  const initialStartTime = typeof routeStartTime === 'string' ? timeFromString(routeStartTime) : null;
  const initialEndTime = typeof routeEndTime === 'string' ? timeFromString(routeEndTime) : null;
  const attendanceRepository = useMemo(() => new AttendanceRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [archivedSelectedCourse, setArchivedSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [sessionDate, setSessionDate] = useState<Date | null>(() => initialDate ?? dateOnly(new Date()));
  const [sessionStartTime, setSessionStartTime] = useState<string | null>(initialStartTime);
  const [sessionEndTime, setSessionEndTime] = useState<string | null>(initialEndTime);
  const [status, setStatus] = useState<AttendanceStatus | null>(null);
  const [notes, setNotes] = useState('');
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickerDraft, setPickerDraft] = useState<Date | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [recordLoading, setRecordLoading] = useState(Boolean(attendanceId));
  const [isSaving, setIsSaving] = useState(false);
  const [courseLoadError, setCourseLoadError] = useState<string | null>(null);
  const [recordLoadError, setRecordLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setCoursesLoading(true);
    try {
      const activeCourses = await courseRepository.getAllActive();
      setCourses(activeCourses);
      setCourseLoadError(null);
      if (initialCourseId && activeCourses.some((course) => course.id === initialCourseId)) {
        setSelectedCourseId(initialCourseId);
      }
    } catch (caught) {
      setCourseLoadError(caught instanceof Error ? caught.message : 'Courses could not be loaded.');
    } finally {
      setCoursesLoading(false);
    }
  }, [courseRepository, initialCourseId]);

  useFocusEffect(
    useCallback(() => {
      void loadCourses();
    }, [loadCourses])
  );

  useEffect(() => {
    if (!attendanceId) return;
    let active = true;

    attendanceRepository
      .getById(attendanceId)
      .then(async (record) => {
        if (!active) return;
        if (!record) {
          setRecordLoadError('This attendance record could not be found.');
          return;
        }
        const course = await courseRepository.getById(record.courseId);
        if (!active) return;
        setSelectedCourseId(record.courseId);
        setSessionDate(dateFromString(record.sessionDate));
        setSessionStartTime(record.sessionStartTime);
        setSessionEndTime(record.sessionEndTime);
        setStatus(record.status);
        setNotes(record.notes ?? '');
        if (course?.archivedAt) setArchivedSelectedCourse(course);
      })
      .catch((caught: unknown) => {
        if (active) {
          setRecordLoadError(
            caught instanceof Error ? caught.message : 'Attendance record could not be loaded.'
          );
        }
      })
      .finally(() => {
        if (active) setRecordLoading(false);
      });

    return () => {
      active = false;
    };
  }, [attendanceId, attendanceRepository, courseRepository]);

  const availableCourses = useMemo(() => {
    if (!archivedSelectedCourse) return courses;
    return [
      archivedSelectedCourse,
      ...courses.filter((course) => course.id !== archivedSelectedCourse.id),
    ];
  }, [archivedSelectedCourse, courses]);

  const openPicker = (mode: PickerMode) => {
    const value =
      mode === 'date'
        ? sessionDate ?? new Date()
        : timeAsDate(mode === 'start' ? sessionStartTime : sessionEndTime);
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: mode === 'date' ? 'date' : 'time',
        is24Hour: false,
        onValueChange: (_event, selectedValue) => {
          if (!selectedValue) return;
          applyPickerValue(mode, selectedValue);
        },
      });
      return;
    }
    setPickerDraft(value);
    setPickerMode(mode);
  };

  const clearTime = (mode: 'start' | 'end') => {
    if (mode === 'start') setSessionStartTime(null);
    else setSessionEndTime(null);
    setFormError(null);
  };

  const closePicker = () => {
    setPickerMode(null);
    setPickerDraft(null);
  };

  const applyIosPickerValue = () => {
    if (pickerDraft && pickerMode) applyPickerValue(pickerMode, pickerDraft);
    closePicker();
  };

  const applyPickerValue = (mode: PickerMode, value: Date) => {
    if (mode === 'date') setSessionDate(dateOnly(value));
    if (mode === 'start') setSessionStartTime(formatTimeValue(value));
    if (mode === 'end') setSessionEndTime(formatTimeValue(value));
    setFormError(null);
  };

  const saveAttendance = async () => {
    if (!selectedCourseId) {
      setFormError('Choose a course for this attendance record.');
      return;
    }
    if (!sessionDate) {
      setFormError('Choose the class session date.');
      return;
    }
    if (!status) {
      setFormError('Choose an attendance status.');
      return;
    }
    if (toIsoDate(sessionDate) > getLocalDateString(new Date())) {
      setFormError('Attendance cannot be recorded for a future date.');
      return;
    }
    if (
      sessionStartTime !== null &&
      sessionEndTime !== null &&
      sessionStartTime >= sessionEndTime
    ) {
      setFormError('Session end time must be after its start time.');
      return;
    }

    const input: CreateAttendanceInput = {
      courseId: selectedCourseId,
      sessionDate: toIsoDate(sessionDate),
      sessionStartTime,
      sessionEndTime,
      status,
      notes,
    };
    setIsSaving(true);
    setFormError(null);
    try {
      if (attendanceId) {
        const updated = await attendanceRepository.update(attendanceId, input);
        if (!updated) throw new Error('This attendance record no longer exists.');
      } else {
        await attendanceRepository.create(input);
      }

      Alert.alert(
        attendanceId ? 'Attendance updated' : 'Attendance recorded',
        'Your attendance record has been saved on this device.',
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      setFormError(
        caught instanceof ConflictError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Attendance could not be saved.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const isLoading = coursesLoading || recordLoading;
  const loadError = courseLoadError ?? recordLoadError;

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
            <Text style={[styles.backLabel, { color: colors.primary }]}>Attendance</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={attendanceId ? 'UPDATE YOUR RECORD' : 'RECORD A CLASS'}
            title={attendanceId ? 'Edit attendance' : 'Add attendance'}
            subtitle="Choose the course, session date, and attendance status."
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                {attendanceId ? 'Loading attendance…' : 'Loading courses…'}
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
                icon={ClipboardCheck}
                title="Add a course first"
                description="Attendance records must belong to one of your active courses."
              />
              <View style={styles.emptyAction}>
                <Button label="Go to Courses" icon={Plus} onPress={() => router.push('/courses')} />
              </View>
            </Card>
          ) : (
            <>
              <View
                style={[
                  styles.form,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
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

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Session date</Text>
                <Button
                  label={sessionDate ? formatDate(sessionDate) : 'Choose session date'}
                  accessibilityLabel={
                    sessionDate ? `Session date ${formatDate(sessionDate)}` : 'Choose session date'
                  }
                  accessibilityHint="Opens the native date picker"
                  icon={CalendarDays}
                  variant="secondary"
                  onPress={() => openPicker('date')}
                />

                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Session time (optional)
                </Text>
                <View style={styles.timeRow}>
                  <TimePickerField
                    label="Start time"
                    value={sessionStartTime}
                    onPress={() => openPicker('start')}
                    onClear={() => clearTime('start')}
                  />
                  <TimePickerField
                    label="End time"
                    value={sessionEndTime}
                    onPress={() => openPicker('end')}
                    onClear={() => clearTime('end')}
                  />
                </View>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Status</Text>
                <View style={styles.statusOptions}>
                  {ATTENDANCE_STATUSES.map((option) => {
                    const selected = status === option;
                    const color = statusColor(option, colors);
                    return (
                      <Pressable
                        key={option}
                        accessibilityRole="button"
                        accessibilityLabel={statusLabel(option)}
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setStatus(option);
                          setFormError(null);
                        }}
                        style={[
                          styles.statusOption,
                          {
                            backgroundColor: selected ? `${color}1A` : colors.surfaceSubtle,
                            borderColor: selected ? color : colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.statusOptionTitle, { color }]}>
                          {statusLabel(option)}
                        </Text>
                        <Text style={[styles.statusDescription, { color: colors.textMuted }]}>
                          {statusDescriptions[option]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.fieldLabel, { color: colors.text }]}>Notes (optional)</Text>
                <InputField
                  accessibilityLabel="Attendance notes"
                  placeholder="Add a note about this class"
                  value={notes}
                  onChangeText={(value) => {
                    setNotes(value);
                    setFormError(null);
                  }}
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
                label={isSaving ? 'Saving…' : attendanceId ? 'Save changes' : 'Add attendance'}
                icon={attendanceId ? Check : Plus}
                loading={isSaving}
                onPress={() => void saveAttendance()}
                accessibilityHint="Saves this attendance record to your device"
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
              accessibilityLabel="Close session picker"
              onPress={closePicker}
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.pickerSheet, { backgroundColor: colors.surface }]}>
              <View style={styles.pickerHeader}>
                <Text style={[styles.pickerTitle, { color: colors.text }]}>
                  {pickerMode === 'date'
                    ? 'Session date'
                    : pickerMode === 'start'
                      ? 'Start time'
                      : 'End time'}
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
                  onValueChange={(_event, value) => {
                    if (value) setPickerDraft(value);
                  }}
                />
              ) : null}
              <Button label="Done" onPress={applyIosPickerValue} />
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

function TimePickerField({
  label,
  value,
  onPress,
  onClear,
}: {
  label: string;
  value: string | null;
  onPress: () => void;
  onClear: () => void;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.timeField}>
      <Button
        label={value ? formatTimeLabel(value) : label}
        icon={Clock3}
        variant="secondary"
        onPress={onPress}
        accessibilityHint={`Choose the optional ${label.toLowerCase()}`}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Clear ${label.toLowerCase()}`}
          onPress={onClear}
          style={styles.clearTime}
        >
          <X color={colors.textMuted} size={14} />
          <Text style={[styles.clearTimeText, { color: colors.textMuted }]}>Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function dateFromString(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) && toIsoDate(date) === value ? dateOnly(date) : null;
}

function timeFromString(value: string): string | null {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
}

function dateOnly(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function timeAsDate(value: string | null): Date {
  const date = new Date();
  if (value) {
    const [hour, minute] = value.split(':').map(Number);
    date.setHours(hour ?? 0, minute ?? 0, 0, 0);
  }
  return date;
}

function toIsoDate(value: Date): string {
  const year = String(value.getFullYear()).padStart(4, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(value);
}

function formatTimeValue(value: Date): string {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

function formatTimeLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    timeAsDate(value)
  );
}

function statusLabel(status: AttendanceStatus): string {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function statusColor(
  status: AttendanceStatus,
  colors: ReturnType<typeof useThemeColors>
): string {
  if (status === 'PRESENT') return colors.success;
  if (status === 'ABSENT') return colors.danger;
  if (status === 'LATE') return colors.warning;
  return colors.primary;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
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
  timeRow: { flexDirection: 'row', gap: spacing.sm },
  timeField: { flex: 1 },
  clearTime: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: spacing.xs, paddingVertical: spacing.xs },
  clearTimeText: { fontSize: 11, fontWeight: '600' },
  statusOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  statusOption: { width: '48%', minHeight: 76, justifyContent: 'center', padding: spacing.md, borderWidth: 1, borderRadius: radii.sm },
  statusOptionTitle: { fontSize: 13, fontWeight: '800' },
  statusDescription: { marginTop: spacing.xs, fontSize: 10, lineHeight: 14 },
  notesInput: { minHeight: 84, paddingTop: spacing.md },
  formError: { marginTop: spacing.md, fontSize: 13, fontWeight: '600', lineHeight: 19 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  pickerSheet: { padding: spacing.xl, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  pickerTitle: { fontSize: 16, fontWeight: '800' },
  pickerCancel: { fontSize: 14, fontWeight: '600' },
});
