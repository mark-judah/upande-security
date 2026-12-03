import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/services/api';
import type { HostBookVisitInput, ReviewVisitInput } from '@/lib/services/api';
import { useSessionInfo } from './useSessionInfo';

/** True when this login is linked to an Employee - i.e. someone visitors can
 *  come to see. Guards on a Security Guard record (not an Employee) are not. */
export function useIsHost(): boolean {
  const session = useSessionInfo();
  const emp = session.data?.employee as { name?: string } | undefined;
  return !!emp?.name;
}

export function useMyVisits(enabled = true) {
  return useQuery({
    queryKey: ['my-visits'],
    queryFn: () => api.myVisits(),
    enabled,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });
}

export function useReviewVisit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ReviewVisitInput) => api.reviewVisit(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-visits'] });
      qc.invalidateQueries({ queryKey: ['pending-approvals'] });
    },
  });
}

export function useHostBookVisit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: HostBookVisitInput) => api.hostBookVisit(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-visits'] }),
  });
}
