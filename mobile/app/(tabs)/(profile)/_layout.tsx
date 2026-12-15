import { Stack } from 'expo-router';

export const unstable_settings = { anchor: 'settings' };

export default function ProfileLayout() {
  return (
    <Stack screenOptions={{ headerBackTitle: 'Hồ sơ', headerShadowVisible: false }}>
      <Stack.Screen name="settings" options={{ title: 'Hồ sơ', headerShown: false }} />
      <Stack.Screen name="arena" options={{ title: 'Thi đua' }} />
      <Stack.Screen name="translate" options={{ title: 'Dịch' }} />
    </Stack>
  );
}
