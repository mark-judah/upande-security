import { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Linking, StyleSheet } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useGateStore } from '@/lib/stores/gateStore';
import { audio } from '@/src/core/audio';
import { COLORS, fontFamily, fontSize, spacing, borderRadius } from '@/src/core/theme';

type Intent =
  | 'employee'
  | 'badge'
  | 'asset'
  | 'dispatch'
  | 'receiving'
  | 'vehicle'
  | 'staffSticker'
  | 'contractorBadge'
  | 'visitorBadge'
  | 'gateBadge'
  | 'checkpoint'
  | 'checkpointSetup'
  | 'pipeline'
  | 'pipelineSetup';

export default function ScanModal() {
  const params = useLocalSearchParams<{ intent?: string }>();
  const intent: Intent | null =
    params.intent === 'employee'
      ? 'employee'
      : params.intent === 'badge'
        ? 'badge'
        : params.intent === 'asset'
          ? 'asset'
          : params.intent === 'dispatch'
            ? 'dispatch'
            : params.intent === 'receiving'
              ? 'receiving'
              : params.intent === 'vehicle'
                ? 'vehicle'
                : params.intent === 'staffSticker'
                  ? 'staffSticker'
                  : params.intent === 'contractorBadge'
                    ? 'contractorBadge'
                    : params.intent === 'visitorBadge'
                      ? 'visitorBadge'
                    : params.intent === 'gateBadge'
                      ? 'gateBadge'
                    : params.intent === 'checkpoint'
                      ? 'checkpoint'
                      : params.intent === 'checkpointSetup'
                        ? 'checkpointSetup'
                        : params.intent === 'pipeline'
                          ? 'pipeline'
                          : params.intent === 'pipelineSetup'
                            ? 'pipelineSetup'
                            : null;
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const handledRef = useRef(false);
  const setPendingScannedEmployee = useGateStore((s) => s.setPendingScannedEmployee);
  const setPendingScannedBadge = useGateStore((s) => s.setPendingScannedBadge);
  const setPendingScannedAsset = useGateStore((s) => s.setPendingScannedAsset);
  const setPendingScannedDispatch = useGateStore((s) => s.setPendingScannedDispatch);
  const setPendingScannedReceiving = useGateStore((s) => s.setPendingScannedReceiving);
  const setPendingScannedVehicle = useGateStore((s) => s.setPendingScannedVehicle);
  const setPendingScannedStaffSticker = useGateStore((s) => s.setPendingScannedStaffSticker);
  const setPendingScannedContractorBadge = useGateStore((s) => s.setPendingScannedContractorBadge);
  const setPendingScannedVisitorBadge = useGateStore((s) => s.setPendingScannedVisitorBadge);
  const setPendingScannedCheckpoint = useGateStore((s) => s.setPendingScannedCheckpoint);
  const setPendingScannedCheckpointSetup = useGateStore((s) => s.setPendingScannedCheckpointSetup);
  const setPendingScannedPipeline = useGateStore((s) => s.setPendingScannedPipeline);
  const setPendingScannedPipelineSetup = useGateStore((s) => s.setPendingScannedPipelineSetup);

  if (!permission) {
    return <View style={s.cameraBg} />;
  }

  if (!permission.granted) {
    return (
      <View style={s.permissionScreen}>
        <Ionicons name="camera-outline" size={56} color={COLORS.textMuted} />
        <Text style={s.permissionTitle}>Camera permission required</Text>
        <Text style={s.permissionSubtitle}>
          We need camera access to scan QR codes.
        </Text>
        {permission.canAskAgain ? (
          <TouchableOpacity
            onPress={() => requestPermission()}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={s.permissionBtn}
          >
            <Text style={s.permissionBtnText}>Grant Permission</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={s.permissionBtn}
          >
            <Text style={s.permissionBtnText}>Open Settings</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const onBarcodeScanned = ({ data }: { data: string }) => {
    if (handledRef.current) return;
    handledRef.current = true;
    setScanned(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    audio.beep();
    if (intent === 'employee') {
      setPendingScannedEmployee(data);
    } else if (intent === 'badge') {
      setPendingScannedBadge(data);
    } else if (intent === 'asset') {
      setPendingScannedAsset(data);
    } else if (intent === 'dispatch') {
      setPendingScannedDispatch(data);
    } else if (intent === 'receiving') {
      setPendingScannedReceiving(data);
    } else if (intent === 'vehicle') {
      setPendingScannedVehicle(data);
    } else if (intent === 'staffSticker') {
      setPendingScannedStaffSticker(data);
    } else if (intent === 'contractorBadge') {
      setPendingScannedContractorBadge(data);
    } else if (intent === 'visitorBadge') {
      setPendingScannedVisitorBadge(data);
    } else if (intent === 'gateBadge') {
      // The Gate screen's one Scan button: a visitor badge's QR opens
      // /visitor-received; a contractor badge is .../app/gate-badge/<name>;
      // any other document link (.../app/<doctype>/<name>: delivery note,
      // farm transfer, purchase return) goes to the Dispatch check, which
      // the Gate screen opens for it. Anything else: contractor badge check,
      // which says plainly when it is not a contractor badge either.
      if (/visitor-received/i.test(data)) setPendingScannedVisitorBadge(data);
      else if (/\/app\/(?!gate-badge\/)[a-z0-9-]+\/[^/]+/i.test(data)) setPendingScannedDispatch(data);
      else setPendingScannedContractorBadge(data);
    } else if (intent === 'checkpoint') {
      setPendingScannedCheckpoint(data);
    } else if (intent === 'checkpointSetup') {
      setPendingScannedCheckpointSetup(data);
    } else if (intent === 'pipeline') {
      setPendingScannedPipeline(data);
    } else if (intent === 'pipelineSetup') {
      setPendingScannedPipelineSetup(data);
    } else if (__DEV__) {
      console.warn('[scan.tsx] opened with no recognized intent param, ignoring scan');
    }
    setTimeout(() => {
      if (router.canDismiss()) router.dismiss();
      else router.back();
    }, 50);
  };

  return (
    <View style={s.cameraBg}>
      <CameraView
        style={s.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : onBarcodeScanned}
      />
      <View pointerEvents="none" style={s.overlay}>
        <View style={s.frame} />
        <Text style={s.frameHint}>
          {intent === 'employee'
            ? 'Scan the staff badge or vehicle sticker'
            : intent === 'badge'
              ? 'Scan visitor badge QR'
              : intent === 'asset'
                ? 'Scan the asset QR sticker'
                : intent === 'dispatch'
                  ? 'Scan the dispatch document QR / barcode'
                  : intent === 'receiving'
                    ? 'Scan the receiving/PO document QR / barcode'
                    : intent === 'vehicle'
                      ? "Scan the vehicle's number plate / serial"
                      : intent === 'staffSticker'
                        ? 'Scan the vehicle/motorcycle sticker'
                        : intent === 'contractorBadge'
                          ? "Scan the contractor's badge"
                          : intent === 'visitorBadge'
                            ? "Scan the visitor's badge"
                          : intent === 'gateBadge'
                            ? 'Scan a badge or a document QR'
                          : intent === 'checkpoint' || intent === 'checkpointSetup'
                            ? 'Scan the checkpoint QR'
                            : intent === 'pipeline' || intent === 'pipelineSetup'
                              ? 'Scan the pipeline point QR'
                              : 'Position QR code in the frame'}
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  cameraBg: { flex: 1, backgroundColor: '#000000' },
  camera: { flex: 1 },
  permissionScreen: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
  },
  permissionTitle: {
    color: COLORS.textOnPrimary,
    fontSize: fontSize.md,
    fontFamily: fontFamily.semiBold,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
  permissionSubtitle: {
    color: COLORS.textMuted,
    fontSize: fontSize.sm,
    fontFamily: fontFamily.regular,
    marginTop: spacing.sm - 2,
    textAlign: 'center',
  },
  permissionBtn: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: borderRadius.sm,
    marginTop: spacing.xl - 4,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionBtnText: {
    color: COLORS.text,
    fontFamily: fontFamily.bold,
    fontSize: fontSize.sm,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    width: 260,
    height: 260,
    borderWidth: 3,
    borderColor: COLORS.textOnPrimary,
    borderRadius: borderRadius.lg,
    backgroundColor: 'transparent',
  },
  frameHint: {
    color: COLORS.textOnPrimary,
    fontSize: fontSize.sm,
    fontFamily: fontFamily.semiBold,
    marginTop: spacing.xl - 4,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 4,
  },
});
