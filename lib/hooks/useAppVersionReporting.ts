import { useEffect } from 'react';
import { useAuthStore } from '@/lib/stores/authStore';
import { startAppVersionReporting } from '@/lib/services/appVersion';
import { startDebugLogUploads } from '@/lib/services/debugLog';

/** Reports this app's version (lib/services/appVersion.ts) and its debug
 *  log (lib/services/debugLog.ts) to the server while logged in. Mount once in the root layout. */
export function useAppVersionReporting(): void {
  const hasSession = useAuthStore((s) => s.hasSession);
  useEffect(() => {
    if (!hasSession) return;
    const stopVersion = startAppVersionReporting();
    // Failed/slow requests kept on the phone go up when it is back online.
    const stopDebug = startDebugLogUploads();
    return () => {
      stopVersion();
      stopDebug();
    };
  }, [hasSession]);
}
