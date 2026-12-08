import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import type { CctvStreamTicket } from '@/lib/services/api';
import { COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/**
 * Plays one stream from a site's media gateway (MediaMTX), the same way the
 * web CCTV dashboard does (frontend/src/components/cctv/VideoPlayer.tsx):
 * WebRTC via WHEP inside a WebView - Android's WebView has WebRTC, so no
 * native video module and no new APK. The ticket (a short-lived pass for this
 * one camera and path) comes from ERPNext each time; the phone never sees a
 * camera address or password.
 */
const PAGE = (whepUrl: string, hlsUrl: string) => `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain;background:#000}</style>
</head><body><video id="v" playsinline autoplay muted></video><script>
var WHEP=${JSON.stringify(whepUrl)}, HLS=${JSON.stringify(hlsUrl)};
var v=document.getElementById('v'), pc=null;
function say(kind,msg){window.ReactNativeWebView.postMessage(JSON.stringify({kind:kind,message:msg||''}));}
v.addEventListener('playing',function(){say('playing');});
async function start(){
  try{
    pc=new RTCPeerConnection({iceServers:[]});
    pc.addTransceiver('video',{direction:'recvonly'});
    pc.addTransceiver('audio',{direction:'recvonly'});
    pc.ontrack=function(e){if(v.srcObject!==e.streams[0])v.srcObject=e.streams[0];};
    pc.onconnectionstatechange=function(){if(pc.connectionState==='failed'||pc.connectionState==='disconnected')say('error','The stream dropped.');};
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise(function(res){
      if(pc.iceGatheringState==='complete')return res();
      var t=setTimeout(res,1500);
      pc.addEventListener('icegatheringstatechange',function(){if(pc.iceGatheringState==='complete'){clearTimeout(t);res();}});
    });
    var r=await fetch(WHEP,{method:'POST',headers:{'Content-Type':'application/sdp'},body:pc.localDescription.sdp});
    if(!r.ok){pc.close();throw new Error(r.status===401?'The viewing pass was refused or has expired.':'The camera gateway answered '+r.status+'.');}
    await pc.setRemoteDescription({type:'answer',sdp:await r.text()});
    v.play().catch(function(){});
  }catch(e){
    if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=HLS;v.play().catch(function(){});}
    else say('error',(e&&e.message)||'Could not reach the camera gateway.');
  }
}
start();
</script></body></html>`;

/** The jti of a ticket's token - CCTV Live View Log's token_id. */
export function ticketId(ticket: CctvStreamTicket): string | null {
  try {
    const body = ticket.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(body + '='.repeat((4 - (body.length % 4)) % 4))).jti ?? null;
  } catch {
    return null;
  }
}

type State = { kind: 'connecting' } | { kind: 'playing' } | { kind: 'error'; message: string };

export function StreamPlayer({
  getTicket,
  onTicket,
  label,
}: {
  /** Asks ERPNext for a pass; called on mount and on retry. */
  getTicket: () => Promise<CctvStreamTicket>;
  onTicket?: (t: CctvStreamTicket) => void;
  label: string;
}) {
  const [ticket, setTicket] = useState<CctvStreamTicket | null>(null);
  const [state, setState] = useState<State>({ kind: 'connecting' });
  const [attempt, setAttempt] = useState(0);
  const ticketFn = useRef(getTicket);
  ticketFn.current = getTicket;
  const onTicketRef = useRef(onTicket);
  onTicketRef.current = onTicket;

  useEffect(() => {
    let cancelled = false;
    setTicket(null);
    setState({ kind: 'connecting' });
    ticketFn
      .current()
      .then((t) => {
        if (cancelled) return;
        onTicketRef.current?.(t);
        setTicket(t);
      })
      .catch((e) => {
        if (!cancelled) setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not get a viewing pass.' });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const html = useMemo(() => (ticket ? PAGE(ticket.whep_url, ticket.hls_url) : null), [ticket]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { kind: string; message?: string };
      if (m.kind === 'playing') setState({ kind: 'playing' });
      else if (m.kind === 'error') setState({ kind: 'error', message: m.message || 'The stream stopped.' });
    } catch {
      // not ours
    }
  };

  return (
    <View style={s.frame} accessibilityLabel={label}>
      {html ? (
        <WebView
          key={attempt}
          source={{ html, baseUrl: 'https://localhost' }}
          originWhitelist={['*']}
          javaScriptEnabled
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          mixedContentMode="always"
          androidLayerType="hardware"
          onMessage={onMessage}
          style={s.web}
          scrollEnabled={false}
        />
      ) : null}
      {state.kind === 'connecting' ? (
        <View style={s.overlay} pointerEvents="none">
          <ActivityIndicator color="#fff" />
          <Text style={s.overlayText}>Connecting…</Text>
        </View>
      ) : null}
      {state.kind === 'error' ? (
        <Pressable style={s.overlay} onPress={() => setAttempt((n) => n + 1)}>
          <Ionicons name="alert-circle-outline" size={26} color="#fff" />
          <Text style={s.overlayText}>{state.message}</Text>
          <Text style={s.retry}>Tap to try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 10, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  overlayText: { color: '#fff', fontFamily: fontFamily.medium, fontSize: fontSize.sm, textAlign: 'center' },
  retry: { color: COLORS.border, fontFamily: fontFamily.regular, fontSize: fontSize.xs },
});
