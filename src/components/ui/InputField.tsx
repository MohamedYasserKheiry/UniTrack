import { Search } from 'lucide-react-native';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type InputFieldProps = TextInputProps & {
  icon?: boolean;
};

export function InputField({ icon = false, style, ...props }: InputFieldProps) {
  const colors = useThemeColors();

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {icon ? <Search color={colors.textMuted} size={18} /> : null}
      <TextInput
        accessibilityRole={props.accessibilityRole ?? (icon ? 'search' : undefined)}
        placeholderTextColor={colors.textMuted}
        {...props}
        style={[styles.input, { color: colors.text }, style]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radii.sm,
  },
  input: { flex: 1, minHeight: 46, fontSize: 15 },
});
