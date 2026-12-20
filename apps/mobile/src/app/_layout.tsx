import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { DialogProvider } from '../components/Dialog';
import { AuthProvider, useAuth } from '../lib/auth';
import { useKeys } from '../lib/keys-state';
import { colors } from '../lib/theme';
import { useAppSync } from '../lib/use-app-sync';
import { useAutoUpdate } from '../lib/use-auto-update';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator() {
  const { status, me } = useAuth();
  const keys = useKeys();
  useAppSync();
  useAutoUpdate();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync().catch(() => {});
  }, [status]);

  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';
  const paired = signedIn && me.paired;
  // Your chat is locked and this phone can't open it, or you two are new: first the key, so nothing is ever sent without it.
  const needsKey = paired && ((keys.sealed && keys.status === 'need_key') || (keys.status === 'none' && !keys.readable));

  // When a guard closes the screen you're on, the router opens the first one left by file name: `sign-in` has to come
  // before the other signed-out screens, and `pair` before the ones for everybody who's signed in.
  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.cream },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontWeight: '800' },
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.cream },
      }}
    >
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)/sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/sign-up" options={{ title: '' }} />
        <Stack.Screen name="(auth)/sign-in-forgot" options={{ title: '' }} />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && !paired}>
        <Stack.Screen name="pair" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={paired && !needsKey}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="list" options={{ title: 'Things to do together' }} />
        <Stack.Screen name="kiss" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="saved" options={{ title: 'Saved messages' }} />
        <Stack.Screen
          name="jar"
          options={{ title: 'Love jar', headerTransparent: true, headerStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen name="question" options={{ title: 'Question of the day' }} />
        <Stack.Screen name="moment/edit" options={{ title: '', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="moment/[id]" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="photo" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="send-photos" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="draw" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="history" options={{ title: 'Our drawings' }} />
        <Stack.Screen name="drawing/[id]" options={{ headerShown: false, animation: 'fade' }} />
      </Stack.Protected>

      <Stack.Protected guard={paired}>
        <Stack.Screen name="keys" options={{ title: '', headerBackVisible: !needsKey }} />
      </Stack.Protected>

      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="settings-email" options={{ title: '' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <DialogProvider>
          <StatusBar style="dark" />
          <RootNavigator />
        </DialogProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
