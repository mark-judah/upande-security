import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';
import { Button } from './Button';
import { SideMenu } from './SideMenu';
import { NotificationBell } from './NotificationBell';

type Props = {
  title?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRefresh?: () => Promise<void> | void;
  hideMenu?: boolean;
  /** When false, the body is rendered as a flex View (no scroll). Default true. */
  scroll?: boolean;
  /** Toggle the scroll container's native scrollEnabled without unmounting it —
   *  used to yield vertical gestures to a nested WebView/map while a finger is
   *  down on it. Default true. Only applies when scroll is true. */
  scrollEnabled?: boolean;
  contentPadded?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  /** Make room for the on-screen keyboard (default true). Off only for a
   *  screen that moves its own content clear of it (the Gate tab's
   *  KeyboardAwareScrollView) - both at once would leave a double gap. */
  avoidKeyboard?: boolean;
};

// Room left between the focused box and the top of the keyboard.
const KEYBOARD_GAP = 24;

export function Screen({
  title,
  loading,
  error,
  onRetry,
  onRefresh,
  hideMenu,
  scroll = true,
  scrollEnabled = true,
  contentPadded = true,
  children,
  footer,
  avoidKeyboard = true,
}: Props) {
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);

  // The app draws edge-to-edge (app.json edgeToEdgeEnabled; required from
  // Expo 54), where Android no longer shrinks the window for the keyboard:
  // the KeyboardAvoidingView below does it, on both platforms. That shrink
  // lands after the box is focused, so the box that opened the keyboard is
  // then scrolled up into what is left of the screen.
  useEffect(() => {
    if (!avoidKeyboard || !scroll) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const view = scrollRef.current;
        const host = view?.getNativeScrollRef();
        if (!input || !view || !host) return;
        // Both on-screen, so the gap between them is how far to scroll.
        host.measureInWindow((_sx, sy, _sw, sh) => {
          input.measureInWindow((_ix, iy, _iw, ih) => {
            const below = iy + ih + KEYBOARD_GAP - (sy + sh);
            const above = sy - iy;
            if (below > 0) view.scrollTo({ y: scrollY.current + below, animated: true });
            else if (above > 0) view.scrollTo({ y: Math.max(0, scrollY.current - above - KEYBOARD_GAP), animated: true });
          });
        });
      }, 150);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [avoidKeyboard, scroll]);

  const handleRefresh = onRefresh
    ? async () => {
        setRefreshing(true);
        try {
          await onRefresh();
        } finally {
          setRefreshing(false);
        }
      }
    : undefined;

  const padding = contentPadded ? s.content : { padding: 0 };

  let body: ReactNode;
  if (loading) {
    body = (
      <View style={s.center}>
        <ActivityIndicator size="large" color={COLORS.text} />
      </View>
    );
  } else if (error) {
    body = (
      <View style={s.center}>
        <Text style={s.errorTitle}>Something went wrong</Text>
        <Text style={s.errorMsg}>{error}</Text>
        {onRetry ? (
          <Button label="Retry" onPress={onRetry} style={{ marginTop: 16, alignSelf: 'stretch' }} />
        ) : null}
      </View>
    );
  } else if (scroll) {
    body = (
      <ScrollView
        ref={scrollRef}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
        contentContainerStyle={[s.content, padding]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        scrollEnabled={scrollEnabled}
        refreshControl={
          handleRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={COLORS.text}
              colors={[COLORS.text]}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    );
  } else {
    body = <View style={[s.flex, padding]}>{children}</View>;
  }

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      {title ? (
        <View style={s.header}>
          {!hideMenu ? (
            <Pressable
              onPress={() => setMenuOpen(true)}
              hitSlop={10}
              style={s.menuBtn}
              accessibilityLabel="Open menu"
            >
              <Ionicons name="menu-outline" size={24} color={COLORS.text} />
            </Pressable>
          ) : (
            <View style={s.menuBtn} />
          )}
          <Text style={s.title} numberOfLines={1}>{title}</Text>
          <NotificationBell />
        </View>
      ) : null}
      {!hideMenu ? <SideMenu visible={menuOpen} onClose={() => setMenuOpen(false)} /> : null}
      {/* The footer (a chat's message box) sits inside, so it rides up
          with the keyboard instead of staying under it. */}
      <KeyboardAvoidingView behavior={avoidKeyboard ? 'padding' : undefined} enabled={avoidKeyboard} style={s.flex}>
        {body}
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgMuted },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  menuBtn: { width: 32, alignItems: 'center', justifyContent: 'center', padding: 4 },
  title: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.lg,
    color: COLORS.text,
  },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  errorTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.danger },
  errorMsg: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted, textAlign: 'center' },
  footer: {
    padding: spacing.lg,
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
});
