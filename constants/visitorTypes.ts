import type { Ionicons } from '@expo/vector-icons';

// Walk-ins are a Visitor or an Other Visit (server: upande_security
// utils/visitor_types). An Other Visit also stores its kind - Service
// Provider, Mechanic... - from the site's Other Visit Type list
// (api.listOtherVisitTypes), and goes to the host for approval like any
// walk-in. A server older than this ignores both and stores a Visitor.
export const VISITOR = 'Visitor';
export const OTHER_VISIT = 'Other Visit';

const KIND_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  'Service Provider': 'briefcase-outline',
  Mechanic: 'build-outline',
  Supplier: 'cube-outline',
  Casual: 'people-outline',
};

export function otherVisitIcon(kind: string): keyof typeof Ionicons.glyphMap {
  return KIND_ICONS[kind] ?? 'ellipse-outline';
}
