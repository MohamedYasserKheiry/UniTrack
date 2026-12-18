import { Circle, Line, Polyline, Svg } from 'react-native-svg';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Card } from '@/components/ui/Card';
import { spacing } from '@/theme/colors';
import type { AnalyticsTrendPoint } from '@/domain/analytics';
import { useThemeColors } from '@/theme/use-theme-colors';

type AnalyticsChartsProps = {
  title: string;
  points: readonly AnalyticsTrendPoint[];
  maxValue: number;
  suffix: string;
  emptyMessage: string;
};

export function AnalyticsTrendChart({
  title,
  points,
  maxValue,
  suffix,
  emptyMessage,
}: AnalyticsChartsProps) {
  const colors = useThemeColors();
  const { width: screenWidth } = useWindowDimensions();
  const width = Math.min(screenWidth - spacing.xl * 4, 540);
  const height = 166;
  const plotLeft = 38;
  const plotRight = width - 12;
  const plotTop = 12;
  const plotBottom = height - 24;
  const plotHeight = plotBottom - plotTop;
  const plotWidth = plotRight - plotLeft;
  const pointDetails = points
    .map((point) => `${point.label}: ${formatValue(point.value)}${suffix}`)
    .join(', ');
  const coordinates = points.map((point, index) => {
    const x = points.length === 1 ? plotLeft + plotWidth / 2 : plotLeft + (index / (points.length - 1)) * plotWidth;
    const y = plotBottom - (clamp(point.value, 0, maxValue) / maxValue) * plotHeight;
    return { x, y };
  });

  return (
    <Card style={styles.chartCard}>
      <Text style={[styles.chartTitle, { color: colors.text }]}>{title}</Text>
      {points.length < 2 ? (
        <Text style={[styles.emptyMessage, { color: colors.textMuted }]}>
          {points.length === 1
            ? 'A trend needs recorded data from at least two dates or periods.'
            : emptyMessage}
        </Text>
      ) : (
        <>
          <Svg
            width={width}
            height={height}
            accessibilityLabel={`${title}: ${pointDetails}`}
          >
            {[0, 0.5, 1].map((fraction) => {
              const y = plotBottom - fraction * plotHeight;
              return (
                <Line
                  key={fraction}
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                />
              );
            })}
            <Polyline
              points={coordinates.map(({ x, y }) => `${x},${y}`).join(' ')}
              fill="none"
              stroke={colors.primary}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {coordinates.map(({ x, y }, index) => (
              <Circle
                key={`${points[index]?.label ?? 'point'}-${index}`}
                cx={x}
                cy={y}
                r={4}
                fill={colors.primary}
                stroke={colors.surface}
                strokeWidth={2}
              />
            ))}
          </Svg>
          <View style={styles.axisRow}>
            <Text style={[styles.axisLabel, { color: colors.textMuted }]}>
              First: {points[0]?.label} · {formatValue(points[0]?.value ?? 0)}{suffix}
            </Text>
            <Text style={[styles.axisLabel, { color: colors.textMuted }]}>
              Latest: {points[points.length - 1]?.label} ·{' '}
              {formatValue(points[points.length - 1]?.value ?? 0)}{suffix}
            </Text>
          </View>
          <Text style={[styles.rangeHint, { color: colors.textMuted }]}>
            Scale: 0 to {maxValue}{suffix}
          </Text>
        </>
      )}
    </Card>
  );
}

export function AnalyticsBarChart({
  title,
  points,
  maxValue,
  suffix,
  emptyMessage,
}: AnalyticsChartsProps) {
  const colors = useThemeColors();
  const safeMaximum = Math.max(maxValue, 1);

  return (
    <Card style={styles.chartCard}>
      <Text style={[styles.chartTitle, { color: colors.text }]}>{title}</Text>
      {points.length === 0 ? (
        <Text style={[styles.emptyMessage, { color: colors.textMuted }]}>{emptyMessage}</Text>
      ) : (
        <View style={styles.barList}>
          {points.map((point, index) => (
            <View key={`${point.label}-${index}`} style={styles.barRow}>
              <Text
                numberOfLines={1}
                style={[styles.barLabel, { color: colors.textMuted }]}
              >
                {point.label}
              </Text>
              <View style={[styles.barTrack, { backgroundColor: colors.surfaceSubtle }]}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${(clamp(point.value, 0, safeMaximum) / safeMaximum) * 100}%`,
                      backgroundColor: colors.primary,
                    },
                  ]}
                />
              </View>
              <Text style={[styles.barValue, { color: colors.text }]}>
                {formatValue(point.value)}{suffix}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

const styles = StyleSheet.create({
  chartCard: { marginTop: spacing.md },
  chartTitle: { marginBottom: spacing.md, fontSize: 15, fontWeight: '800' },
  emptyMessage: { fontSize: 12, lineHeight: 18 },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  axisLabel: { flex: 1, fontSize: 10 },
  rangeHint: { marginTop: spacing.xs, fontSize: 10, textAlign: 'right' },
  barList: { gap: spacing.sm },
  barRow: { minHeight: 22, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  barLabel: { width: 84, fontSize: 11 },
  barTrack: { height: 9, flex: 1, overflow: 'hidden', borderRadius: 999 },
  barFill: { height: '100%', borderRadius: 999 },
  barValue: { width: 42, fontSize: 11, fontWeight: '700', textAlign: 'right' },
});
