import { SymbolView } from 'expo-symbols';
import { Tabs } from 'expo-router';
import { PlatformPressable } from 'expo-router/react-navigation';
import { StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors from '@/constants/Colors';
import { useAppTheme } from '@/contexts/theme-context';
import { interceptArenaNavigation } from '@/services/arena-navigation';

const tabs = [
  { name: 'index', title: 'Học tập', icon: { ios: 'book.fill', android: 'menu_book', web: 'menu_book' } },
  { name: 'talk', title: 'Video', icon: { ios: 'play.rectangle.fill', android: 'smart_display', web: 'smart_display' } },
  { name: 'ranking', title: 'Xếp hạng', icon: { ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' } },
  { name: 'gara', title: 'Gara', icon: { ios: 'storefront.fill', android: 'storefront', web: 'storefront' } },
  { name: '(profile)', title: 'Hồ sơ', icon: { ios: 'person.crop.circle.fill', android: 'account_circle', web: 'account_circle' } },
] as const;

export default function TabLayout() {
  const { theme } = useAppTheme();
  const colors = Colors[theme];
  const { bottom, left, right } = useSafeAreaInsets();

  return (
    <Tabs
      screenListeners={({ navigation, route }) => ({
        tabPress: (event) => {
          if (route.name !== '(profile)' && interceptArenaNavigation(() => navigation.navigate(route.name))) {
            event.preventDefault();
          }
        },
      })}
      screenOptions={{
        headerShown: false,
        tabBarLabelPosition: 'below-icon',
        tabBarActiveTintColor: colors.tabIconSelected,
        tabBarInactiveTintColor: colors.tabIconDefault,
        tabBarActiveBackgroundColor: colors.tabActiveBackground,
        tabBarStyle: {
          height: 60 + bottom,
          paddingHorizontal: Math.max(left, right) + 3,
          backgroundColor: colors.tabBarBackground,
          borderTopColor: colors.border,
        },
        tabBarItemStyle: styles.item,
        tabBarButton: (props) => (
          <PlatformPressable {...props} pressColor="transparent" style={[props.style, styles.button]} />
        ),
        tabBarIconStyle: styles.iconSlot,
        tabBarLabel: ({ focused, color, children }) => focused ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.35} style={[styles.label, { color }]}>
            {children}
          </Text>
        ) : null,
      }}
    >
      {tabs.map(({ name, title, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarAccessibilityLabel: title,
            tabBarIcon: ({ color }) => (
              <SymbolView name={icon} tintColor={color} size={23} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  item: { flex: 1, minWidth: 0, marginHorizontal: 2, marginVertical: 4 },
  button: { justifyContent: 'center', borderRadius: 14, paddingHorizontal: 2, paddingVertical: 2 },
  iconSlot: { width: 27, height: 25, flexShrink: 0 },
  label: { maxWidth: '100%', fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' },
});
