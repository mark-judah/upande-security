import React from 'react';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, fontFamily, fontSize } from '@/src/core/theme';
import { AnimatedTabIcon } from '@/src/core/ui/AnimatedTabIcon';
import { useIsApprover } from '@/lib/hooks/usePendingApprovals';
import { useFeatureFlag, useHasCommandCenterAccess } from '@/lib/hooks/useSessionInfo';

type TabIconPair = {
  outline: keyof typeof Ionicons.glyphMap;
  filled: keyof typeof Ionicons.glyphMap;
};

/** Bottom-tab icons. Hidden routes (Reports / Settings) live in
 *  the drawer only and don't need entries here — they're declared with
 *  href: null below so the navigator knows the routes exist. */
const ICONS: Record<string, TabIconPair> = {
  index:     { outline: 'home-outline',              filled: 'home' },
  gate:      { outline: 'log-in-outline',            filled: 'log-in' },
  approved:  { outline: 'checkmark-circle-outline',  filled: 'checkmark-circle' },
  patrol:    { outline: 'walk-outline',              filled: 'walk' },
  incidents: { outline: 'warning-outline',           filled: 'warning' },
  // Role-gated tabs: without an entry they fell back to the "?" icon below.
  // Hourglass = visits waiting for a decision (the Pending ... Review states).
  approvals: { outline: 'hourglass-outline',         filled: 'hourglass' },
  'command-center': { outline: 'desktop-outline',    filled: 'desktop' },
};

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  // Approvals only exists while hosts approve visits (feature_visitor_approval_workflow).
  const isApprover = useIsApprover();
  const approvalWorkflowEnabled = useFeatureFlag('feature_visitor_approval_workflow');
  const showApprovals = isApprover && approvalWorkflowEnabled;
  const hasCommandCenterAccess = useHasCommandCenterAccess();

  return (
    <Tabs
      screenOptions={({ route }) => ({
        // Each screen mounts its own <Screen title=...> (from src/core/ui),
        // which renders the canonical hairline header + hamburger that opens
        // the SideMenu drawer. So the Tabs navigator stays headerless.
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          height: 64 + insets.bottom,
          paddingTop: 10,
          paddingBottom: insets.bottom,
        },
        tabBarActiveTintColor: COLORS.text,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarItemStyle: { paddingTop: 4 },
        tabBarLabelStyle: { fontFamily: fontFamily.medium, fontSize: fontSize.xs },
        tabBarIcon: ({ focused, size }) => {
          const pair = ICONS[route.name];
          if (!pair) return <Ionicons name="help-outline" size={size} color={COLORS.textMuted} />;
          return (
            <AnimatedTabIcon
              outline={pair.outline}
              filled={pair.filled}
              focused={focused}
              size={size}
            />
          );
        },
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="gate" options={{ title: 'Gate' }} />
      <Tabs.Screen name="approved" options={{ title: 'Approved' }} />
      <Tabs.Screen name="patrol" options={{ title: 'Patrol' }} />
      <Tabs.Screen name="incidents" options={{ title: 'Incidents' }} />

      {/* Drawer-only routes — registered so they're navigable, hidden from the bar */}
      <Tabs.Screen name="reports" options={{ title: 'Reports', href: null }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', href: null }} />
      {/* Role-gated — only Secretary / Department Head see this in the drawer. */}
      <Tabs.Screen
        name="approvals"
        options={{ title: 'Approvals', href: showApprovals ? undefined : null }}
      />
      {/* Role-gated — Security Head / System Manager, or anyone allow-listed
       *  in Security Ops Settings (has_command_center_access). Drawer-only,
       *  same as Reports/Settings — the bottom bar is
       *  already full at 5 icons. */}
      <Tabs.Screen
        name="command-center"
        options={{ title: 'Command Center', href: hasCommandCenterAccess ? undefined : null }}
      />
    </Tabs>
  );
}
