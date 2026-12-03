import { create } from 'zustand';
import { CheckInType } from '@/constants/checkInTypes';
import type { ParsedIdCard } from '@/lib/utils/idCard';

type GateState = {
  selectedType: CheckInType;
  pendingScannedEmployee: string | null;
  pendingScannedIdCard: ParsedIdCard | null;
  // The same ID scanner (app/scan-id.tsx) is reachable from two different
  // places: the walk-in form (fills Name/ID fields directly - the existing
  // pendingScannedIdCard above) and, now, the search bar itself (scan an ID
  // as a shortcut for typing it in and searching). Both write their result
  // into a shared screen's single onMRZRead callback, so the screen needs
  // to know which one asked - set this right before navigating there.
  scanIdContext: 'walkin' | 'search';
  pendingScannedIdForSearch: ParsedIdCard | null;
  pendingScannedBadge: string | null;
  // The visit whose SCAN BADGE QR was pressed: only that card takes the
  // scan (the Approved list shows a badge box on every card).
  badgeScanTarget: string | null;
  pendingScannedAsset: string | null;
  pendingScannedDispatch: string | null;
  pendingScannedReceiving: string | null;
  pendingScannedVehicle: string | null;
  pendingScannedStaffSticker: string | null;
  pendingScannedContractorBadge: string | null;
  pendingScannedVisitorBadge: string | null;
  // Checkpoint QR read on patrol, and the same QR read in Set position mode -
  // two fields so the two screens can never consume each other's scan.
  pendingScannedCheckpoint: string | null;
  pendingScannedCheckpointSetup: string | null;
  // Pipeline point QR read from Pipeline Trace - to record a scan, or (Setup)
  // to set the point's position.
  pendingScannedPipeline: string | null;
  pendingScannedPipelineSetup: string | null;
  setSelectedType: (t: CheckInType) => void;
  setPendingScannedEmployee: (v: string | null) => void;
  setPendingScannedIdCard: (v: ParsedIdCard | null) => void;
  setScanIdContext: (v: 'walkin' | 'search') => void;
  setPendingScannedIdForSearch: (v: ParsedIdCard | null) => void;
  setPendingScannedBadge: (v: string | null) => void;
  setBadgeScanTarget: (v: string | null) => void;
  setPendingScannedAsset: (v: string | null) => void;
  setPendingScannedDispatch: (v: string | null) => void;
  setPendingScannedReceiving: (v: string | null) => void;
  setPendingScannedVehicle: (v: string | null) => void;
  setPendingScannedStaffSticker: (v: string | null) => void;
  setPendingScannedContractorBadge: (v: string | null) => void;
  setPendingScannedVisitorBadge: (v: string | null) => void;
  setPendingScannedCheckpoint: (v: string | null) => void;
  setPendingScannedCheckpointSetup: (v: string | null) => void;
  setPendingScannedPipeline: (v: string | null) => void;
  setPendingScannedPipelineSetup: (v: string | null) => void;
};

export const useGateStore = create<GateState>((set) => ({
  selectedType: CheckInType.Visitor,
  pendingScannedEmployee: null,
  pendingScannedIdCard: null,
  scanIdContext: 'walkin',
  pendingScannedIdForSearch: null,
  pendingScannedBadge: null,
  badgeScanTarget: null,
  pendingScannedAsset: null,
  pendingScannedDispatch: null,
  pendingScannedReceiving: null,
  pendingScannedVehicle: null,
  pendingScannedStaffSticker: null,
  pendingScannedContractorBadge: null,
  pendingScannedVisitorBadge: null,
  pendingScannedCheckpoint: null,
  pendingScannedCheckpointSetup: null,
  pendingScannedPipeline: null,
  pendingScannedPipelineSetup: null,
  setSelectedType: (t) => set({ selectedType: t }),
  setPendingScannedEmployee: (v) => set({ pendingScannedEmployee: v }),
  setPendingScannedIdCard: (v) => set({ pendingScannedIdCard: v }),
  setScanIdContext: (v) => set({ scanIdContext: v }),
  setPendingScannedIdForSearch: (v) => set({ pendingScannedIdForSearch: v }),
  setPendingScannedBadge: (v) => set({ pendingScannedBadge: v }),
  setBadgeScanTarget: (v) => set({ badgeScanTarget: v }),
  setPendingScannedAsset: (v) => set({ pendingScannedAsset: v }),
  setPendingScannedDispatch: (v) => set({ pendingScannedDispatch: v }),
  setPendingScannedReceiving: (v) => set({ pendingScannedReceiving: v }),
  setPendingScannedVehicle: (v) => set({ pendingScannedVehicle: v }),
  setPendingScannedStaffSticker: (v) => set({ pendingScannedStaffSticker: v }),
  setPendingScannedContractorBadge: (v) => set({ pendingScannedContractorBadge: v }),
  setPendingScannedVisitorBadge: (v) => set({ pendingScannedVisitorBadge: v }),
  setPendingScannedCheckpoint: (v) => set({ pendingScannedCheckpoint: v }),
  setPendingScannedCheckpointSetup: (v) => set({ pendingScannedCheckpointSetup: v }),
  setPendingScannedPipeline: (v) => set({ pendingScannedPipeline: v }),
  setPendingScannedPipelineSetup: (v) => set({ pendingScannedPipelineSetup: v }),
}));
