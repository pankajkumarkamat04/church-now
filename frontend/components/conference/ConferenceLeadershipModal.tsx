'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Users, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { SelectOption, type SelectOptionItem } from '@/components/ui/SelectOption';
import { fetchScopedMembers, scopedMemberToOption } from '@/lib/scopedMembers';

type ConferenceLeadership = {
  superintendent?: string | { _id?: string };
  viceSuperintendent?: string | { _id?: string };
  moderator?: string | { _id?: string };
  viceModerator?: string | { _id?: string };
  secretary?: string | { _id?: string };
  viceSecretary?: string | { _id?: string };
  treasurer?: string | { _id?: string };
  viceTreasurer?: string | { _id?: string };
  conferenceMinister1?: string | { _id?: string };
  conferenceMinister2?: string | { _id?: string };
};

type ConferenceRow = {
  _id: string;
  name?: string;
  localLeadership?: ConferenceLeadership;
};

type LeadershipState = {
  superintendent: string;
  viceSuperintendent: string;
  moderator: string;
  viceModerator: string;
  secretary: string;
  viceSecretary: string;
  treasurer: string;
  viceTreasurer: string;
  conferenceMinister1: string;
  conferenceMinister2: string;
};

type MemberOption = {
  id: string;
  label: string;
  description?: string;
  memberCategory?: string;
  churchId?: string;
  churchName?: string;
};

type ChurchOption = { _id: string; name: string };

const PASTOR_ONLY_KEYS = new Set<keyof LeadershipState>([
  'superintendent',
  'viceSuperintendent',
  'conferenceMinister1',
  'conferenceMinister2',
]);

const LAY_MEMBER_KEYS = new Set<keyof LeadershipState>([
  'moderator',
  'viceModerator',
  'secretary',
  'viceSecretary',
  'treasurer',
  'viceTreasurer',
]);

function normCat(c?: string) {
  return String(c || 'MEMBER').toUpperCase();
}

function memberRefId(value: string | { _id?: string } | null | undefined): string {
  if (!value) return '';
  return typeof value === 'string' ? value : value._id || '';
}

function memberOptionsForField(
  key: keyof LeadershipState,
  all: MemberOption[],
  selectedId: string
): MemberOption[] {
  const filtered = all.filter((m) => {
    const cat = normCat(m.memberCategory);
    if (PASTOR_ONLY_KEYS.has(key)) return cat === 'PASTOR';
    if (LAY_MEMBER_KEYS.has(key)) return cat !== 'PASTOR';
    return true;
  });
  const sel = all.find((m) => m.id === selectedId);
  if (selectedId && sel && !filtered.some((m) => m.id === selectedId)) {
    return [...filtered, sel];
  }
  return filtered;
}

function toSelectItems(rows: MemberOption[]): SelectOptionItem[] {
  return rows.map((m) => ({
    value: m.id,
    label: m.label,
    description: m.description,
  }));
}

const LEADERSHIP_FIELDS: Array<{ key: keyof LeadershipState; label: string }> = [
  { key: 'superintendent', label: 'Substantive supt (pastor only)' },
  { key: 'viceSuperintendent', label: 'Vice supt (pastor only)' },
  { key: 'moderator', label: 'Moderator (member only)' },
  { key: 'viceModerator', label: 'Vice moderator (member only)' },
  { key: 'secretary', label: 'Secretary (member only)' },
  { key: 'viceSecretary', label: 'Vice secretary (member only)' },
  { key: 'treasurer', label: 'Treasurer (member only)' },
  { key: 'viceTreasurer', label: 'Vice treasurer (member only)' },
  { key: 'conferenceMinister1', label: 'Conference minister 1 (pastor only)' },
  { key: 'conferenceMinister2', label: 'Conference minister 2 (pastor only)' },
];

const emptyLeadership = (): LeadershipState => ({
  superintendent: '',
  viceSuperintendent: '',
  moderator: '',
  viceModerator: '',
  secretary: '',
  viceSecretary: '',
  treasurer: '',
  viceTreasurer: '',
  conferenceMinister1: '',
  conferenceMinister2: '',
});

function leadershipFromConference(row: ConferenceRow | null): LeadershipState {
  if (!row?.localLeadership) return emptyLeadership();
  const l = row.localLeadership;
  return {
    superintendent: memberRefId(l.superintendent),
    viceSuperintendent: memberRefId(l.viceSuperintendent),
    moderator: memberRefId(l.moderator),
    viceModerator: memberRefId(l.viceModerator),
    secretary: memberRefId(l.secretary),
    viceSecretary: memberRefId(l.viceSecretary),
    treasurer: memberRefId(l.treasurer),
    viceTreasurer: memberRefId(l.viceTreasurer),
    conferenceMinister1: memberRefId(l.conferenceMinister1),
    conferenceMinister2: memberRefId(l.conferenceMinister2),
  };
}

export type ConferenceLeadershipModalProps = {
  open: boolean;
  onClose: () => void;
  conferenceId: string;
  conferenceName: string;
  token: string | null;
  onSaved: () => void | Promise<void>;
};
export function conferenceLeadershipSummary(
  row: { localLeadership?: Partial<Record<string, string | { _id?: string } | null | undefined>> } | null
): string {
  if (!row?.localLeadership) return 'Not set';
  const l = row.localLeadership;
  const keys = LEADERSHIP_FIELDS.map((f) => f.key);
  const filled = keys.filter((k) => memberRefId(l[k])).length;
  return filled ? `${filled} role(s) assigned` : 'Not set';
}

export function ConferenceLeadershipModal({
  open,
  onClose,
  conferenceId,
  conferenceName,
  token,
  onSaved,
}: ConferenceLeadershipModalProps) {
  const [leadership, setLeadership] = useState<LeadershipState>(emptyLeadership);
  const [memberOptions, setMemberOptions] = useState<MemberOption[]>([]);
  const [churches, setChurches] = useState<ChurchOption[]>([]);
  const [churchFilter, setChurchFilter] = useState('');
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token || !conferenceId) return;
    setLoadErr(null);
    setLoading(true);
    try {
      const [conf, members, churchRows] = await Promise.all([
        apiFetch<ConferenceRow>(`/api/superadmin/conferences/${conferenceId}`, { token }),
        fetchScopedMembers(token, { conferenceId, isActive: true }),
        apiFetch<ChurchOption[]>(
          `/api/superadmin/sub-churches?conferenceId=${encodeURIComponent(conferenceId)}`,
          { token }
        ).catch(() => [] as ChurchOption[]),
      ]);
      setLeadership(leadershipFromConference(conf));
      setChurches(Array.isArray(churchRows) ? churchRows : []);
      setMemberOptions(
        members.map((m) => {
          const opt = scopedMemberToOption(m);
          return {
            id: opt.value,
            memberCategory: opt.memberCategory,
            label: opt.label,
            description: opt.description,
            churchId: opt.churchId,
            churchName: opt.churchName,
          };
        })
      );
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [token, conferenceId]);

  useEffect(() => {
    if (!open || !conferenceId || !token) return;
    setChurchFilter('');
    void load();
  }, [open, conferenceId, token, load]);

  useEffect(() => {
    if (!open) {
      setErr(null);
      setLoadErr(null);
      setChurchFilter('');
    }
  }, [open]);

  const filteredMembers = useMemo(() => {
    if (!churchFilter) return memberOptions;
    return memberOptions.filter((m) => m.churchId === churchFilter);
  }, [memberOptions, churchFilter]);

  const fieldOptions = useMemo(() => {
    const map = {} as Record<keyof LeadershipState, SelectOptionItem[]>;
    for (const item of LEADERSHIP_FIELDS) {
      map[item.key] = toSelectItems(
        memberOptionsForField(item.key, filteredMembers, leadership[item.key])
      );
    }
    return map;
  }, [filteredMembers, leadership]);

  async function onSave() {
    if (!token || !conferenceId) return;
    setErr(null);
    setBusy(true);
    try {
      await apiFetch(`/api/superadmin/conferences/${conferenceId}/leadership`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ localLeadership: leadership }),
      });
      await Promise.resolve(onSaved());
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/40 p-4 backdrop-blur-[1px]">
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conference-leadership-title"
      >
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 px-5 py-4 dark:border-neutral-700">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">
              Conference leadership
            </p>
            <h2
              id="conference-leadership-title"
              className="text-lg font-semibold text-neutral-900 dark:text-neutral-100"
            >
              {conferenceName}
            </h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              Only members linked to congregations in this conference are listed. Optionally filter by church, then use
              Select to search.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            aria-label="Close"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="size-8 animate-spin text-violet-600" />
            </div>
          ) : null}
          {loadErr ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{loadErr}</p>
          ) : null}

          {!loading && !loadErr ? (
            <section className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-800/50">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Roles
              </p>
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  Filter by church (optional)
                </label>
                <SelectOption
                  value={churchFilter}
                  onChange={setChurchFilter}
                  placeholder="All churches in this conference"
                  noneLabel="All churches in this conference"
                  dialogTitle="Filter by church"
                  searchPlaceholder="Search churches…"
                  options={churches.map((c) => ({ value: c._id, label: c.name }))}
                />
                <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Showing {filteredMembers.length} of {memberOptions.length} conference member
                  {memberOptions.length === 1 ? '' : 's'}
                  {churchFilter ? ' for the selected church' : ''}.
                </p>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {LEADERSHIP_FIELDS.map((item) => (
                  <div key={item.key}>
                    <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      {item.label}
                    </label>
                    <SelectOption
                      value={leadership[item.key]}
                      onChange={(next) => setLeadership((prev) => ({ ...prev, [item.key]: next }))}
                      options={fieldOptions[item.key]}
                      dialogTitle={`Select ${item.label}`}
                      dialogDescription={`${fieldOptions[item.key].length} eligible member(s)${
                        churchFilter ? ' in selected church' : ' in this conference'
                      }`}
                      emptyMessage="No eligible members match your search."
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <div className="border-t border-neutral-200 bg-neutral-50 px-5 py-3 dark:border-neutral-700 dark:bg-neutral-900">
          {err ? (
            <p className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || loading || Boolean(loadErr)}
              onClick={() => void onSave()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Users className="size-4" />}
              Save leadership
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
