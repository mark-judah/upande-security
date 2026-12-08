import '../src/mobile-kit';
import { useEffect, type ReactNode } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { AppState, type AppStateStatus } from 'react-native';
import { QueryClientProvider, focusManager } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_500Medium,
} from '@expo-google-fonts/dm-sans';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
import 'react-native-reanimated';
import { useAuthStore } from '@/lib/stores/authStore';
import { useNetworkStore } from '@/src/core/network/store';
import { ToastProvider } from '@/src/core/ui/Toast';
import { DrawerItemsProvider, type DrawerItem } from '@/src/core/ui/drawer-items-context';
import { useIsHost } from '@/lib/hooks/useMyVisits';
import { initPatrolDb } from '@/lib/services/patrolDb';
import { useSosWatcher } from '@/lib/hooks/useSosWatcher';
import { useNearbyGuardAlerts } from '@/lib/hooks/useNearbyGuardAlerts';
import { useLocationPing } from '@/lib/hooks/useLocationPing';
import { useAppVersionReporting } from '@/lib/hooks/useAppVersionReporting';
import { useIsApprover } from '@/lib/hooks/usePendingApprovals';
import {
  useCanTracePipeline,
  useFeatureFlag,
  useHasCommandCenterAccess,
  useOccurrenceBookOn,
} from '@/lib/hooks/useSessionInfo';
import { useDutyTracking } from '@/lib/hooks/useDutyTracking';
import '@/lib/services/patrolTracking';
import { MobileKitProvider } from '@upande/mobile-kit';

// Hold the native splash until fonts + auth hydrated.
SplashScreen.preventAutoHideAsync().catch(() => {});

// The biometric-lock screen lives at app/biometric-lock.tsx and is routable
// when this flag is true. The auth store's biometricLocked flag still drives
// when the route activates — see the routing effect below.
const BIOMETRIC_LOCK_ROUTE_AVAILABLE = true;


const DRAWER_ITEMS: DrawerItem[] = [
  { label: 'Home',      route: '',           icon: 'home-outline' },
  { label: 'Gate',      route: 'gate',       icon: 'log-in-outline' },
  { label: 'Approved',  route: 'approved',   icon: 'checkmark-circle-outline' },
  { label: 'Incidents', route: 'incidents',  icon: 'warning-outline' },
  { label: 'Patrol',    route: 'patrol',     icon: 'walk-outline' },
  { label: 'Messages',  route: 'messages',   icon: 'chatbubbles-outline' },
  { label: 'Reports',   route: 'reports',    icon: 'bar-chart-outline' },
];

const APPROVALS_DRAWER_ITEM: DrawerItem = {
  label: 'Approvals',
  route: 'approvals',
  icon: 'checkmark-done-outline',
};

// Its own screen, not under Patrol: the pipeline tracers are not guards.
// Anyone visitors can come to see (login linked to an Employee).
const MY_VISITORS_DRAWER_ITEM: DrawerItem = {
  label: 'My Visitors',
  route: 'my-visitors',
  icon: 'people-circle-outline',
};

const PIPELINE_DRAWER_ITEM: DrawerItem = {
  label: 'Pipeline Trace',
  route: 'pipeline-trace',
  icon: 'water-outline',
};

// The guards' running log and end-of-shift handover (api/occurrence_book.py).
const OCCURRENCE_BOOK_DRAWER_ITEM: DrawerItem = {
  label: 'Occurrence Book',
  route: 'occurrence-book',
  icon: 'book-outline',
};

const COMMAND_CENTER_DRAWER_ITEM: DrawerItem = {
  label: 'Command Center',
  route: 'command-center',
  icon: 'shield-checkmark-outline',
};

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  const hydrate = useAuthStore((s) => s.hydrate);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hasSession = useAuthStore((s) => s.hasSession);
  const biometricLocked = useAuthStore((s) => s.biometricLocked);
  const initNetwork = useNetworkStore((s) => s.init);
  const isApprover = useIsApprover();

  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    hydrate();
    initNetwork();
  }, [hydrate, initNetwork]);

  useEffect(() => {
    initPatrolDb().catch(() => {});
  }, []);

  // React Query's focus-triggered refetching (refetchOnWindowFocus and
  // friends) does nothing on React Native out of the box - it's wired to
  // the browser's visibility API by default, which doesn't exist here.
  // Without this, a query like useSessionInfo() (which is how Security Ops
  // Settings' feature flags reach the app) only ever refetches on cold
  // start or a remount past its staleTime; backgrounding/foregrounding the
  // app - by far the most common thing a guard actually does - never
  // triggers anything. This is React Query's own documented React Native
  // recipe: treat AppState "active" as focused, everything else as not.
  // Registered inside a mounted component's effect, not at module scope -
  // AppState.addEventListener throws if the native module hasn't resolved
  // yet (real risk this early, especially timing-sensitive under an EAS
  // Update OTA re-evaluating JS against an already-running native side),
  // and every other native-module touch in this file is already wrapped
  // this same way (see SplashScreen.preventAutoHideAsync().catch() above).
  useEffect(() => {
    try {
      const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
        focusManager.setFocused(status === 'active');
      });
      return () => subscription.remove();
    } catch {
      return undefined;
    }
  }, []);

  // useSosWatcher is NOT called here - it reads a feature flag, which is a
  // useQuery-backed hook, so it has to run inside QueryClientProvider. See
  // <SosWatcher /> below. The other three touch no React Query.
  useNearbyGuardAlerts();
  useLocationPing();
  useAppVersionReporting();

  useEffect(() => {
    if (fontsLoaded && hydrated) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, hydrated]);

  // Safety net: never hold the splash forever. If fonts hang for 5 s, give up.
  useEffect(() => {
    const timeout = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 5000);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const first = segments[0];
    if (!hasSession && first !== 'login') {
      router.replace('/login');
      return;
    }
    if (
      BIOMETRIC_LOCK_ROUTE_AVAILABLE &&
      hasSession &&
      biometricLocked &&
      (first as string) !== 'biometric-lock'
    ) {
      router.replace('/biometric-lock' as any);
      return;
    }
    if (
      hasSession &&
      !biometricLocked &&
      (first as string) === 'login'
    ) {
      router.replace('/' as any);
      return;
    }
  }, [hydrated, hasSession, biometricLocked, segments, router]);

  if (!fontsLoaded || !hydrated) {
    // Splash is still showing.
    return null;
  }

  return (
    <MobileKitProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <ToastProvider>
            <QueryClientProvider client={queryClient}>
              {/* DrawerItems needs hasCommandCenterAccess, which is a
               *  useQuery-backed hook — it can only be called from a
               *  component that's already a DESCENDANT of this
               *  QueryClientProvider, never from RootLayout's own body
               *  (that runs before RootLayout's own returned JSX, including
               *  this provider, has mounted). Hence the separate component
               *  below rather than computing drawerItems up here like
               *  isApprover (a plain Zustand read, no provider needed). */}
              <SosWatcher />
              <AppDrawerItems isApprover={isApprover}>
                <StatusBar style="dark" />
                <Stack screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="login" />
                  <Stack.Screen name="biometric-lock" />
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="scan-id" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="incident-new" />
                  <Stack.Screen name="patrol-active" />
                  <Stack.Screen name="sos-alert" />
                  <Stack.Screen name="my-visitors" />
                  <Stack.Screen name="visit-new" />
                  {/* Command Center sub-screens — pushed from the
                   *  app/(tabs)/command-center.tsx landing screen, same
                   *  top-level-stack-route pattern as incident-new above
                   *  (this app doesn't nest routes under a tab folder
                   *  anywhere else, so this mirrors the established
                   *  convention rather than introducing a new one). */}
                  <Stack.Screen name="command-center-ops" />
                  <Stack.Screen name="command-center-shifts" />
                  <Stack.Screen name="messages" />
                  <Stack.Screen name="message-thread" />
                  <Stack.Screen name="message-new" />
                  <Stack.Screen name="command-center-performance" />
                  <Stack.Screen name="command-center-patrol-map" />
                  <Stack.Screen name="command-center-settings" />
                  <Stack.Screen name="command-center-corrections" />
                  <Stack.Screen name="command-center-cctv" />
                  <Stack.Screen name="command-center-handovers" />
                  <Stack.Screen name="occurrence-book" />
                  <Stack.Screen name="handover" />
                  <Stack.Screen name="handover-view" />
                </Stack>
              </AppDrawerItems>
            </QueryClientProvider>
          </ToastProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </MobileKitProvider>
  );
}

/** Rendered inside QueryClientProvider for the same reason AppDrawerItems is:
 *  useSosWatcher reads the feature_sos_alert flag through useSessionInfo,
 *  which is useQuery-backed. Called from RootLayout's own body it throws
 *  "No QueryClient set" during the root render - a crash on launch, before
 *  any screen appears, rather than a broken SOS button. */
function SosWatcher() {
  useSosWatcher();
  useDutyTracking();
  return null;
}

/** Rendered inside QueryClientProvider so useHasCommandCenterAccess() (which
 *  uses useQuery under the hood) has a QueryClient to find. */
function AppDrawerItems({
  isApprover,
  children,
}: {
  isApprover: boolean;
  children: ReactNode;
}) {
  const hasCommandCenterAccess = useHasCommandCenterAccess();
  const canTracePipeline = useCanTracePipeline();
  const isHost = useIsHost();
  const approvalWorkflowEnabled = useFeatureFlag('feature_visitor_approval_workflow');
  const occurrenceBookOn = useOccurrenceBookOn();
  let drawerItems =
    isApprover && approvalWorkflowEnabled ? [...DRAWER_ITEMS, APPROVALS_DRAWER_ITEM] : DRAWER_ITEMS;
  if (occurrenceBookOn) {
    drawerItems = [...drawerItems, OCCURRENCE_BOOK_DRAWER_ITEM];
  }
  if (isHost) {
    drawerItems = [...drawerItems, MY_VISITORS_DRAWER_ITEM];
  }
  if (canTracePipeline) {
    drawerItems = [...drawerItems, PIPELINE_DRAWER_ITEM];
  }
  if (hasCommandCenterAccess) {
    drawerItems = [...drawerItems, COMMAND_CENTER_DRAWER_ITEM];
  }
  return <DrawerItemsProvider items={drawerItems}>{children}</DrawerItemsProvider>;
}
