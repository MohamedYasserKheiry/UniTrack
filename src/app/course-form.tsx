import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, BookOpen, Save } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { InputField } from '@/components/ui/InputField';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import { CourseRepository } from '@/repositories/course-repository';
import { spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

export default function CourseFormScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const { id: routeId } = useLocalSearchParams<{ id?: string }>();
  const courseId = typeof routeId === 'string' ? routeId : undefined;
  const repository = useMemo(() => new CourseRepository(database), [database]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [credits, setCredits] = useState('');
  const [isLoading, setIsLoading] = useState(Boolean(courseId));
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!courseId) return;
    let active = true;

    repository
      .getById(courseId)
      .then((course) => {
        if (!active) return;
        if (!course) {
          setLoadError('This course could not be found.');
          return;
        }
        setName(course.name);
        setCode(course.code ?? '');
        setCredits(String(course.credits));
      })
      .catch((caught: unknown) => {
        if (active) {
          setLoadError(caught instanceof Error ? caught.message : 'Course could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseId, repository]);

  const saveCourse = async () => {
    const trimmedName = name.trim();
    const trimmedCredits = credits.trim();
    const parsedCredits = Number(trimmedCredits.replace(',', '.'));

    if (!trimmedName) {
      setFormError('Enter a course name.');
      return;
    }
    if (!trimmedCredits || !Number.isFinite(parsedCredits) || parsedCredits < 0) {
      setFormError('Enter a valid, non-negative number of credit hours.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (courseId) {
        const updated = await repository.update(courseId, {
          name: trimmedName,
          code,
          credits: parsedCredits,
        });
        if (!updated) throw new Error('This course no longer exists.');
      } else {
        await repository.create({ name: trimmedName, code, credits: parsedCredits });
      }

      Alert.alert(
        courseId ? 'Course updated' : 'Course added',
        `${trimmedName} has been saved on this device.`,
        [{ text: 'Continue', onPress: () => router.back() }]
      );
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Course could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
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
            <Text style={[styles.backLabel, { color: colors.primary }]}>Courses</Text>
          </Pressable>

          <ScreenHeader
            eyebrow={courseId ? 'UPDATE YOUR DETAILS' : 'BUILD YOUR ACADEMIC PLAN'}
            title={courseId ? 'Edit course' : 'Add course'}
            subtitle={
              courseId
                ? 'Keep your course information up to date.'
                : 'Add the details you want to keep track of.'
            }
          />

          {isLoading ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading course…</Text>
            </View>
          ) : loadError ? (
            <View style={[styles.errorPanel, { backgroundColor: colors.surface }]}>
              <Text style={[styles.errorText, { color: colors.text }]}>{loadError}</Text>
              <Button label="Go back" onPress={() => router.back()} />
            </View>
          ) : (
            <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <FieldLabel label="Course name" colors={colors} />
              <InputField
                accessibilityLabel="Course name"
                placeholder="e.g. Introduction to Biology"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                returnKeyType="next"
                maxLength={120}
              />

              <FieldLabel label="Course code (optional)" colors={colors} />
              <InputField
                accessibilityLabel="Course code"
                placeholder="e.g. BIO 101"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                returnKeyType="next"
                maxLength={40}
              />

              <FieldLabel label="Credit hours" colors={colors} />
              <InputField
                accessibilityLabel="Credit hours"
                placeholder="e.g. 3"
                value={credits}
                onChangeText={setCredits}
                keyboardType="decimal-pad"
                maxLength={8}
              />
              <Text style={[styles.helperText, { color: colors.textMuted }]}>
                Use the credit value assigned by your institution.
              </Text>

              {formError ? (
                <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                  {formError}
                </Text>
              ) : null}
            </View>
          )}

          {!isLoading && !loadError ? (
            <Button
              label={isSaving ? 'Saving…' : courseId ? 'Save changes' : 'Add course'}
              icon={courseId ? BookOpen : Save}
              loading={isSaving}
              onPress={() => void saveCourse()}
              accessibilityHint="Saves course details to your device"
            />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function FieldLabel({
  label,
  colors,
}: {
  label: string;
  colors: ReturnType<typeof useThemeColors>;
}) {
  return <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { marginLeft: spacing.xs, fontSize: 14, fontWeight: '700' },
  form: { padding: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, marginBottom: spacing.lg },
  fieldLabel: { marginTop: spacing.md, marginBottom: spacing.sm, fontSize: 13, fontWeight: '700' },
  helperText: { marginTop: spacing.sm, fontSize: 12, lineHeight: 18 },
  formError: { marginTop: spacing.md, fontSize: 13, lineHeight: 19 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  errorPanel: { padding: spacing.lg, borderRadius: 18 },
  errorText: { marginBottom: spacing.lg, fontSize: 14, lineHeight: 20 },
});
