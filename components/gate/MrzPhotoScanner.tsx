import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { CameraView } from 'expo-camera';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { MaterialIcons } from '@expo/vector-icons';
import { ENGINE_HTML } from '@/lib/mrz/engineHtml';
import { parseMrz } from '@/lib/utils/mrz';

// One object for the component's lifetime, so re-renders never reload the page.
const ENGINE_SOURCE = { html: ENGINE_HTML };

type Result ={ type: 'result'; id: number; lines: string[] | null; reason: string; ms: number };
type EngineMsg = { type: 'ready' } | Result | { type: 'error'; id: number; message: string };

const REASONS: Record<string, string> = {
  'no MRZ found': 'Could not find the 3 MRZ lines - move closer to the back of the card',
  'did not check out': 'The MRZ did not read clearly - hold steady, avoid glare',
};

// Pause between automatic reads - long enough for the engine's WebView and
// the camera to breathe on a low-end phone, short enough to feel live.
const AUTO_GAP_MS = 500;

/**
 * Our own MRZ reader (mrz-scanner, trained on Kenyan ID layouts) instead of
 * ML Kit. The guard just points at the back of the card: it reads on its own,
 * taking a silent photo, handing it to a hidden WebView that finds the three
 * MRZ lines and returns them only if every check digit passes, and trying
 * again until one does. The result is validated again here with the same
 * parseMrz the ML Kit path uses.
 */
export function MrzPhotoScanner({
  onCard,
  onUseMlKit,
  onManual,
}: {
  onCard: (name: string | undefined, idNumber: string | undefined) => void;
  /** Offer the old ML Kit (card-frame) scanner; omitted = no such link. */
  onUseMlKit?: () => void;
  onManual: () => void;
}) {
  const camera = useRef<CameraView>(null);
  const web = useRef<WebView>(null);
  const pending = useRef(new Map<number, (m: EngineMsg) => void>());
  const nextId = useRef(1);
  const [ready, setReady] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  // Set once a card is read (or the screen closes): the automatic loop stops.
  const finished = useRef(false);
  const onCardRef = useRef(onCard);
  onCardRef.current = onCard;
  const [message, setMessage] = useState<string | null>(null);
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    let msg: EngineMsg;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      setReady(true);
      return;
    }
    const done = pending.current.get(msg.id);
    pending.current.delete(msg.id);
    done?.(msg);
  }, []);

  // A photo around 1280-1600 px across is plenty for the MRZ and quick to
  // move and decode; full-resolution camera photos are 10x the data.
  const onCameraReady = useCallback(async () => {
    setCameraReady(true);
    try {
      const sizes = (await camera.current?.getAvailablePictureSizesAsync()) ?? [];
      const parsed = sizes
        .map((s) => ({ s, w: Math.max(...s.split('x').map(Number)) }))
        .filter((p) => p.w >= 1200)
        .sort((a, b) => a.w - b.w);
      if (parsed.length) setPictureSize(parsed[0].s);
    } catch {
      // keep the camera's default size
    }
  }, []);

  // One read: a silent photo through the engine. True once a card checks out.
  const attempt = useCallback(async (): Promise<boolean> => {
    if (!camera.current) return false;
    setBusy(true);
    try {
      const photo = await camera.current.takePictureAsync({ base64: true, quality: 0.85, shutterSound: false });
      if (!photo?.base64) throw new Error('No photo');
      const id = nextId.current++;
      const reply = await new Promise<EngineMsg>((resolve) => {
        pending.current.set(id, resolve);
        web.current?.postMessage(JSON.stringify({ type: 'read', id, jpeg: photo.base64 }));
      });
      if (finished.current) return true;
      if (reply.type === 'error') {
        setMessage('Scanner error: ' + reply.message);
        return false;
      }
      if (reply.type !== 'result') return false;
      const card = reply.lines ? parseMrz(reply.lines.join('\n')) : null;
      if (card) {
        finished.current = true;
        onCardRef.current(card.name, card.idNumber);
        return true;
      }
      setMessage(REASONS[reply.reason] ?? 'Hold the back of the ID steady');
      return false;
    } catch (e) {
      if (__DEV__) console.warn('[MrzPhotoScanner]', e);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  // Read automatically once the engine and the camera are both up: try,
  // pause, try again, until a card checks out or the screen goes away.
  useEffect(() => {
    if (!ready || !cameraReady) return;
    let stopped = false;
    (async () => {
      while (!stopped && !finished.current) {
        const ok = await attempt();
        if (ok || stopped) break;
        await new Promise((r) => setTimeout(r, AUTO_GAP_MS));
      }
    })();
    return () => {
      stopped = true;
    };
  }, [ready, cameraReady, attempt]);

  useEffect(
    () => () => {
      finished.current = true;
      pending.current.clear();
    },
    [],
  );

  return (
    <View style={s.root}>
      <CameraView ref={camera} style={s.camera} facing="back" pictureSize={pictureSize} onCameraReady={onCameraReady} />
      <View pointerEvents="none" style={s.overlay}>
        {/* No frame: the engine finds the MRZ anywhere in the photo. */}
        <Text style={s.hint}>Point at the back of the ID -{'\n'}the 3 lines of letters and {'<<<'} must be in view</Text>
      </View>
      <View style={s.controls}>
        {message ? <Text style={s.message}>{message}</Text> : null}
        {/* No button: it reads on its own. This only says what it is doing. */}
        <View style={s.status}>
          {!ready || !cameraReady ? (
            <ActivityIndicator color="#000000" />
          ) : (
            <MaterialIcons name="document-scanner" size={22} color="#000000" />
          )}
          <Text style={s.statusText}>
            {!ready || !cameraReady ? 'Starting scanner…' : busy ? 'Reading…' : 'Scanning…'}
          </Text>
        </View>
        <View style={s.links}>
          {onUseMlKit ? (
            <TouchableOpacity onPress={onUseMlKit} style={s.link}>
              <Text style={s.linkText}>Use the old scanner</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => {
              finished.current = true;
              onManual();
            }}
            style={s.link}
          >
            <Text style={s.linkText}>Enter details manually</Text>
          </TouchableOpacity>
        </View>
      </View>
      {/* WebView's own container defaults to flex: 1 - left unboxed it takes
          half the screen, invisibly, on top of the buttons. */}
      <View pointerEvents="none" style={s.engine}>
        <WebView
          ref={web}
          source={ENGINE_SOURCE}
          originWhitelist={['*']}
          javaScriptEnabled
          onMessage={onMessage}
          containerStyle={s.engineFill}
          style={s.engineFill}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  camera: { flex: 1 },
  overlay: { position: 'absolute', top: 48, left: 0, right: 0, alignItems: 'center' },
  hint: { color: '#FFFFFF', fontSize: 13, textAlign: 'center', marginTop: 14, textShadowColor: '#000000', textShadowRadius: 4 },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 20, paddingBottom: 32, alignItems: 'center' },
  message: { color: '#FBBF24', fontSize: 13, textAlign: 'center', marginBottom: 12, textShadowColor: '#000000', textShadowRadius: 4 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    minHeight: 52,
    paddingHorizontal: 28,
    gap: 8,
  },
  statusText: { color: '#000000', fontWeight: '700', fontSize: 16 },
  links: { flexDirection: 'row', marginTop: 10 },
  link: { padding: 10 },
  linkText: { color: '#FFFFFF', textDecorationLine: 'underline' },
  engine: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  engineFill: { flex: 1 },
});
