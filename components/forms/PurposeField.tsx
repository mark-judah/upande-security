import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/services/api';
import { FormInput } from '@/components/forms/FormInput';
import { FormSelect } from '@/components/forms/FormSelect';
import { useSessionInfo } from '@/lib/hooks/useSessionInfo';

const OTHER = 'Other…';

/**
 * Purpose of a visit: a pick from the site's list (Security Ops Settings >
 * Visit Purposes, sent with the session), with "Other…" for typing one in.
 * No list (none set, or an older server): a plain text box as before.
 */
export function PurposeField({
  value,
  onChange,
  onBlur,
  label = 'Purpose',
  editable = true,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  label?: string;
  editable?: boolean;
}) {
  const session = useSessionInfo();
  const fromSession = session.data?.visit_purposes;
  // A server that predates visit_purposes in the session may still offer the
  // list through a stopgap Server Script; if not, Purpose stays free text.
  const fallback = useQuery({
    queryKey: ['visit-purposes'],
    queryFn: () => api.visitPurposes().catch(() => [] as string[]),
    enabled: !!session.data && fromSession === undefined,
    staleTime: 10 * 60 * 1000,
  });
  const purposes = useMemo(() => fromSession ?? fallback.data ?? [], [fromSession, fallback.data]);
  const listed = purposes.includes(value);
  // Typing mode: "Other…" picked, or a value from before that is not listed.
  const [other, setOther] = useState(!!value && !listed);
  useEffect(() => {
    if (value && !purposes.includes(value)) setOther(true);
  }, [value, purposes]);

  const textBox = (
    <FormInput
      label={purposes.length ? 'Other purpose' : label}
      value={value}
      onChangeText={onChange}
      onBlur={onBlur}
      editable={editable}
      multiline
      numberOfLines={2}
      style={{ minHeight: 54, textAlignVertical: 'top' }}
    />
  );
  if (!purposes.length) return textBox;

  return (
    <View>
      <FormSelect
        label={label}
        title="Purpose of the visit"
        value={other ? OTHER : listed ? value : ''}
        options={[...purposes, OTHER]}
        onChange={(v) => {
          if (v === OTHER) {
            setOther(true);
            if (listed) onChange('');
          } else {
            setOther(false);
            onChange(v);
          }
        }}
        iconFor={(o) => (o === OTHER ? 'create-outline' : 'chatbox-ellipses-outline')}
      />
      {other ? textBox : null}
    </View>
  );
}
