'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { SelectOption, type SelectOptionItem } from '@/components/ui/SelectOption';
import { fetchScopedMembers, scopedMemberToOption } from '@/lib/scopedMembers';

type Conference = {
  _id: string;
  conferenceId?: string;
  name: string;
  description?: string;
  email?: string;
  phone?: string;
  isActive: boolean;
  localLeadership?: {
    superintendent?: string | { _id: string };
    viceSuperintendent?: string | { _id: string };
    moderator?: string | { _id: string };
    viceModerator?: string | { _id: string };
    secretary?: string | { _id: string };
    viceSecretary?: string | { _id: string };
    treasurer?: string | { _id: string };
    viceTreasurer?: string | { _id: string };
    conferenceMinister1?: string | { _id: string };
    conferenceMinister2?: string | { _id: string };
  };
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
  return rows.map((m) => ({ value: m.id, label: m.label }));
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

function memberRefId(value: string | { _id: string } | null | undefined): string {
  if (!value) return '';
  return typeof value === 'string' ? value : value._id || '';
}

const field =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20';

export default function SuperadminConferenceEditPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const conferenceId = params.conferenceId as string;
  const [conference, setConference] = useState<Conference | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [memberOptions, setMemberOptions] = useState<MemberOption[]>([]);
  const [churches, setChurches] = useState<ChurchOption[]>([]);
  const [churchFilter, setChurchFilter] = useState('');
  const [leadership, setLeadership] = useState<LeadershipState>({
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
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadConference() {
    if (!token || !conferenceId) return;
    const row = await apiFetch<Conference>(`/api/superadmin/conferences/${conferenceId}`, { token });
    setConference(row);
    setName(row.name || '');
    setDescription(row.description || '');
    setEmail(row.email || '');
    setPhone(row.phone || '');
    setIsActive(row.isActive !== false);
    setLeadership({
      superintendent: memberRefId(row.localLeadership?.superintendent),
      viceSuperintendent: memberRefId(row.localLeadership?.viceSuperintendent),
      moderator: memberRefId(row.localLeadership?.moderator),
      viceModerator: memberRefId(row.localLeadership?.viceModerator),
      secretary: memberRefId(row.localLeadership?.secretary),
      viceSecretary: memberRefId(row.localLeadership?.viceSecretary),
      treasurer: memberRefId(row.localLeadership?.treasurer),
      viceTreasurer: memberRefId(row.localLeadership?.viceTreasurer),
      conferenceMinister1: memberRefId(row.localLeadership?.conferenceMinister1),
      conferenceMinister2: memberRefId(row.localLeadership?.conferenceMinister2),
    });
    const [members, churchRows] = await Promise.all([
      fetchScopedMembers(token, { conferenceId, isActive: true }),
      apiFetch<ChurchOption[]>(
        `/api/superadmin/sub-churches?conferenceId=${encodeURIComponent(conferenceId)}`,
        { token }
      ).catch(() => [] as ChurchOption[]),
    ]);
    setChurches(Array.isArray(churchRows) ? churchRows : []);
    setMemberOptions(
      members.map((m) => {
        const opt = scopedMemberToOption(m);
        return {
          id: opt.value,
          memberCategory: opt.memberCategory,
          label: opt.label,
          churchId: opt.churchId,
          churchName: opt.churchName,
        };
      })
    );
  }

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token && conferenceId) {
      loadConference().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
    }
  }, [user, token, conferenceId]);

  async function saveConference(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/superadmin/conferences/${conferenceId}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          name: name.trim(),
          description,
          email,
          phone,
          isActive,
          localLeadership: leadership,
        }),
      });
      await loadConference();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save conference');
    } finally {
      setBusy(false);
    }
  }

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

  if (!user || user.role !== 'SUPERADMIN') return null;

  if (!conference) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="size-8 animate-spin text-violet-600" />
      </div>
    );
  }

  return (
    <div className="dashboard-page dashboard-page--narrow w-full min-w-0">
      <div className="mb-6">
        <Link href="/dashboard/superadmin/conferences" className="text-sm font-medium text-violet-700 hover:text-violet-900">
          ← Back to conferences
        </Link>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-violet-700">Conference</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">Edit conference</h1>
      </div>
      {err ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}
      <div className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <form className="space-y-4" onSubmit={saveConference}>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} className={field} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Conference ID</label>
                <div
                  className={`${field} cursor-default bg-neutral-50 text-neutral-700`}
                  title="Conference ID cannot be changed"
                >
                  {conference.conferenceId || '—'}
                </div>
                <p className="mt-1 text-xs text-neutral-500">Set when the conference was created; it cannot be edited.</p>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Description</label>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} className={`${field} min-h-[90px]`} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Email</label>
                <input value={email} onChange={(e) => setEmail(e.target.value)} className={field} placeholder="Email" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Phone</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} className={field} placeholder="Phone" />
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600">Conference leadership</p>
              <p className="mt-1 text-xs text-neutral-500">
                Only members belonging to this conference are listed. Optionally filter by church.
              </p>
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-neutral-600">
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
                <p className="mt-1.5 text-xs text-neutral-500">
                  Showing {filteredMembers.length} of {memberOptions.length} conference member
                  {memberOptions.length === 1 ? '' : 's'}
                  {churchFilter ? ' for the selected church' : ''}.
                </p>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {LEADERSHIP_FIELDS.map((item) => (
                  <div key={item.key}>
                    <label className="mb-1 block text-xs font-medium text-neutral-600">{item.label}</label>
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
            </div>
            <label className="flex items-center gap-2 text-sm text-neutral-800">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="size-4 rounded border-neutral-300" />
              Active
            </label>

            <div className="flex gap-2">
              <button disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60">
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Save conference
              </button>
            </div>
          </form>
      </div>
    </div>
  );
}
