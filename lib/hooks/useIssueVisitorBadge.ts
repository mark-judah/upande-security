import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/services/api';
import { useFeedback } from './useFeedback';

export function useIssueVisitorBadge() {
  const qc = useQueryClient();
  const feedback = useFeedback();
  return useMutation({
    mutationFn: ({
      name,
      badgeNumber,
      reference,
      holder,
    }: {
      name: string;
      badgeNumber: string;
      reference?: string;
      holder?: { holder_name: string; holder_id_number?: string };
    }) => api.issueVisitorBadge(name, badgeNumber, reference, holder),
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: ['appointment', vars.name] });
      qc.invalidateQueries({ queryKey: ['approved-appointments'] });
      qc.invalidateQueries({ queryKey: ['passenger-badges', vars.name] });
      feedback.success(
        result.holder_name
          ? `Badge #${result.badge_number} issued to ${result.holder_name} ✓`
          : `Badge #${result.badge_number} issued ✓`
      );
    },
    onError: (err: Error) => feedback.error(err.message || 'Could not issue badge'),
  });
}
