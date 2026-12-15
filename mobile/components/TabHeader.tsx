import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Colors, { tabHeaderLayout } from '@/constants/Colors';
import { useAppTheme } from '@/contexts/theme-context';

export default function TabHeader({ title, children }: {
  title: ReactNode;
  children?: ReactNode;
}) {
  const { theme } = useAppTheme();
  const { cardBackground, tabHeaderBorder, text } = Colors[theme];

  return (
    <View style={[styles.bar, { backgroundColor: cardBackground, borderBottomColor: tabHeaderBorder }]}>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={[styles.title, { color: text }]}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: tabHeaderLayout.minHeight,
    paddingHorizontal: tabHeaderLayout.paddingHorizontal,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: { flex: 1, fontSize: tabHeaderLayout.titleSize, fontWeight: '800', letterSpacing: -0.7 },
});

export const tabHeaderControlStyle = {
  minWidth: tabHeaderLayout.actionSize,
  minHeight: tabHeaderLayout.actionSize,
  borderRadius: tabHeaderLayout.radius,
} as const;
