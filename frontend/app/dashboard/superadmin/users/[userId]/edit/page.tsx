'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { KeyRound, Loader2 } from 'lucide-react';
import { ResetUserPasswordModal } from '@/components/users/ResetUserPasswordModal';
import { CouncilCardSelect } from '@/components/forms/CouncilCardSelect';
import { apiFetch, type AuthUser, type Gender, type MemberAddress, type Paginated, unwrapPaginatedArray } from '@/lib/api';
import { MEMBER_CATEGORY_OPTIONS, type MemberCategory } from '@/lib/memberCategories';
import { MembershipTaxonomyFields } from '@/components/members/MembershipTaxonomyFields';
import {
  normalizeMembershipStatus,
  normalizeMembershipType,
  type MembershipStatus,
  type MembershipType,
} from '@/lib/membershipTaxonomy';
import { useAuth } from '@/contexts/AuthContext';
import { approveBtn, fieldViolet, primaryBtnViolet, secondaryBtn } from '@/lib/uiClasses';
import type { ChurchRecord } from '@/app/dashboard/superadmin/churches/types';

const field = fieldViolet;

const emptyAddress: MemberAddress = {
  line1: '',
  line2: '',
  city: '',
  stateOrProvince: '',
  postalCode: '',
  country: '',
};

type UserDetail = AuthUser & { id: string };

function safeReturnPath(from: string | null): string | null {
  if (!from || !from.startsWith('/dashboard/superadmin')) return null;
  return from;
}

export default function SuperadminUserEditPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const userId = params.userId as string;
  const returnTo = safeReturnPath(searchParams.get('from'));
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [row, setRow] = useState<UserDetail | null>(null);
  const [churches, setChurches] = useState<ChurchRecord[]>([]);
  const [conferences, setConferences] = useState<Array<{ _id: string; name: string; conferenceId?: string }>>([]);
  const [councils, setCouncils] = useState<Array<{ _id: string; name: string }>>([]);
  const [churchIds, setChurchIds] = useState<string[]>([]);
  const [conferenceId, setConferenceId] = useState('');
  const [churchId, setChurchId] = useState('');
  const [councilIds, setCouncilIds] = useState<string[]>([]);
  const [memberCategory, setMemberCategory] = useState<MemberCategory>('MEMBER');
  const [memberBadgeType, setMemberBadgeType] = useState<'BADGED' | 'NON_BADGED'>('NON_BADGED');
  const [membershipType, setMembershipType] = useState<MembershipType>('FULL_MEMBER');
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus>('ACTIVE');
  const [expectedYearlyTitheUsd, setExpectedYearlyTitheUsd] = useState('');
  const [fullName, setFullName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [membershipDate, setMembershipDate] = useState('');
  const [baptismDate, setBaptismDate] = useState('');
  const [address, setAddress] = useState<MemberAddress>(emptyAddress);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const load = useCallback(async () => {
    if (!token || !userId) return;
    setLoadErr(null);
    const u = await apiFetch<UserDetail>(`/api/superadmin/users/${userId}`, { token });
    setRow(u);
    setFullName(u.fullName || '');
    const isPromotedChurchAdmin = u.role === 'ADMIN' && String(u.memberId || '').trim() !== '';
    if (u.role === 'ADMIN' && !isPromotedChurchAdmin) {
      const ids =
        u.adminChurches && u.adminChurches.length > 0
          ? u.adminChurches.map((c) => c._id)
          : typeof u.church === 'object' && u.church && '_id' in u.church
            ? [u.church._id]
            : [];
      setChurchIds(ids);
      const allChurchesRaw = await apiFetch<ChurchRecord[] | Paginated<ChurchRecord>>(
        '/api/superadmin/churches?limit=500',
        { token }
      );
      setChurches(unwrapPaginatedArray(allChurchesRaw));
    }
    if (u.role === 'MEMBER' || isPromotedChurchAdmin) {
      const confId =
        Array.isArray(u.conferences) && u.conferences.length > 0
          ? typeof u.conferences[0] === 'string'
            ? u.conferences[0]
            : (u.conferences[0] as { _id: string })._id
          : '';
      const cId =
        typeof u.church === 'object' && u.church && '_id' in u.church ? u.church._id : '';
      setConferenceId(confId || '');
      setChurchId(cId || '');
      setCouncilIds(Array.isArray(u.councilIds) ? u.councilIds : []);
      setMemberCategory((u.memberCategory as MemberCategory) || 'MEMBER');
      setMemberBadgeType(u.memberBadgeType === 'BADGED' ? 'BADGED' : 'NON_BADGED');
      setMembershipType(normalizeMembershipType(u.membershipType));
      setMembershipStatus(normalizeMembershipStatus(u.membershipStatus));
      setExpectedYearlyTitheUsd(
        Number(u.expectedYearlyTitheUsd) > 0 ? String(u.expectedYearlyTitheUsd) : ''
      );
      setFirstName(u.firstName || '');
      setSurname(u.surname || '');
      setIdNumber(u.idNumber || '');
      setContactPhone(u.contactPhone || '');
      setGender(u.gender === 'MALE' || u.gender === 'FEMALE' ? u.gender : '');
      setDateOfBirth(u.dateOfBirth || '');
      setMembershipDate(u.membershipDate || '');
      setBaptismDate(u.baptismDate || '');
      setAddress(u.address ? { ...emptyAddress, ...u.address } : emptyAddress);
      const [allConferencesRaw, allSubChurches, allCouncils] = await Promise.all([
        apiFetch<Array<{ _id: string; name: string; conferenceId?: string }> | Paginated<{ _id: string; name: string; conferenceId?: string }>>(
          '/api/superadmin/conferences?limit=500',
          { token }
        ),
        apiFetch<ChurchRecord[]>('/api/superadmin/sub-churches', { token }),
        apiFetch<Array<{ _id: string; name: string }>>('/api/superadmin/councils', { token }),
      ]);
      setConferences(unwrapPaginatedArray(allConferencesRaw));
      setChurches(allSubChurches);
      setCouncils(allCouncils);
    }
  }, [token, userId]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token && userId) {
      load().catch((e) => setLoadErr(e instanceof Error ? e.message : 'Failed to load'));
    }
  }, [user, token, userId, load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !row) return;
    setErr(null);
    setBusy(true);
    try {
      const isLegacyChurchAdmin = row.role === 'ADMIN' && !String(row.memberId || '').trim();
      const isMemberForm =
        row.role === 'MEMBER' || (row.role === 'ADMIN' && String(row.memberId || '').trim() !== '');
      const pendingMember = isMemberForm && row.approvalStatus === 'PENDING';
      const updated = await apiFetch<UserDetail>(`/api/superadmin/users/${userId}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          ...(!isMemberForm ? { fullName } : {}),
          ...(pendingMember ? { isActive: false } : {}),
          ...(isLegacyChurchAdmin ? { churchIds } : {}),
          ...(isMemberForm
            ? {
                conferenceId,
                churchId,
                memberCategory,
                councilIds,
                memberBadgeType,
                membershipType,
                membershipStatus,
                expectedYearlyTitheUsd:
                  Number(expectedYearlyTitheUsd) > 0 ? Number(expectedYearlyTitheUsd) : 0,
                firstName,
                surname,
                idNumber,
                contactPhone,
                gender: gender || null,
                dateOfBirth: dateOfBirth || null,
                membershipDate: membershipDate || null,
                baptismDate: baptismDate || null,
                address,
              }
            : {}),
        }),
      });
      router.replace(
        pendingMember
          ? '/dashboard/superadmin/pending-approvals'
          : updated.role === 'ADMIN' && !String(updated.memberId || '').trim()
            ? '/dashboard/superadmin/admins'
            : '/dashboard/superadmin/users',
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function onSaveAndApprove() {
    if (!token || !row || row.approvalStatus !== 'PENDING') return;
    setErr(null);
    setBusy(true);
    try {
      await apiFetch<UserDetail>(`/api/superadmin/users/${userId}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          isActive: false,
          conferenceId,
          churchId,
          memberCategory,
          councilIds,
          memberBadgeType,
          membershipType,
          membershipStatus,
          expectedYearlyTitheUsd: Number(expectedYearlyTitheUsd) > 0 ? Number(expectedYearlyTitheUsd) : 0,
          firstName,
          surname,
          idNumber,
          contactPhone,
          gender: gender || null,
          dateOfBirth: dateOfBirth || null,
          membershipDate: membershipDate || null,
          baptismDate: baptismDate || null,
          address,
        }),
      });
      await apiFetch(`/api/superadmin/members/${userId}/approve`, { method: 'PATCH', token });
      router.replace('/dashboard/superadmin/pending-approvals');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveAdmin() {
    if (!token || !row) return;
    if (row.role !== 'ADMIN' || !String(row.memberId || '').trim()) return;
    if (
      !window.confirm(
        'Remove church admin access? This person keeps their member record, congregation, and council assignments, but will no longer administer the church.',
      )
    ) {
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      await apiFetch<UserDetail>(`/api/superadmin/users/${userId}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          fullName: `${firstName} ${surname}`.trim() || fullName,
          removeAdmin: true,
        }),
      });
      router.replace('/dashboard/superadmin/users');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  if (!user || user.role !== 'SUPERADMIN') {
    return null;
  }

  const fallbackBackHref = returnTo || '/dashboard/superadmin/users';

  if (loadErr) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-lg">
        <Link href={fallbackBackHref} className="text-sm text-violet-700">
          ← Back
        </Link>
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {loadErr}
        </p>
      </div>
    );
  }

  if (!row) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="size-8 animate-spin text-violet-600" />
      </div>
    );
  }

  const isLegacyChurchAdmin = row.role === 'ADMIN' && !String(row.memberId || '').trim();
  const isMemberForm =
    row.role === 'MEMBER' || (row.role === 'ADMIN' && String(row.memberId || '').trim() !== '');
  const isPromotedChurchAdmin = row.role === 'ADMIN' && String(row.memberId || '').trim() !== '';
  const defaultBackHref = isLegacyChurchAdmin ? '/dashboard/superadmin/admins' : '/dashboard/superadmin/users';
  const backHref = returnTo || defaultBackHref;
  const viewHref = `/dashboard/superadmin/users/${userId}${
    returnTo ? `?from=${encodeURIComponent(returnTo)}` : ''
  }`;

  return (
    <div className="dashboard-page dashboard-page--narrow w-full min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={backHref} className="text-sm font-medium text-violet-700 hover:text-violet-900">
          ← Back
        </Link>
        <Link
          href={viewHref}
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          View profile
        </Link>
      </div>
      <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-neutral-900">Edit user</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {row.email}
          <span className="ml-2 rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
            {row.role}
          </span>
        </p>
        <p className="mt-1 text-xs text-neutral-500">
          Update display name, sign-in access, and—where applicable—congregation and role details.
        </p>
        {row.approvalStatus === 'PENDING' ? (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Pending self-registration. Optional details can be filled now or left for the member after approval. Use{' '}
            <strong>Save &amp; Approve</strong> or approve from Pending Approvals.
          </div>
        ) : null}
        {row.memberId ? (
          <p className="mt-2 text-sm text-neutral-700">
            Member ID: <span className="font-mono font-semibold text-neutral-900">{row.memberId}</span>
          </p>
        ) : null}
        {row.isActive !== false && token ? (
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-medium text-violet-900 hover:bg-violet-100"
          >
            <KeyRound className="size-4" aria-hidden />
            Reset password
          </button>
        ) : null}
        <form className="mt-6 space-y-4" onSubmit={onSubmit}>
          <div className="grid gap-4 md:grid-cols-2">
            {!isMemberForm ? (
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Full name</label>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={field} />
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">First name</label>
                  <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Surname</label>
                  <input value={surname} onChange={(e) => setSurname(e.target.value)} className={field} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">ID number</label>
                  <input value={idNumber} onChange={(e) => setIdNumber(e.target.value)} className={field} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Contact phone</label>
                  <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className={field} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Sex</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender | '')}
                    className={field}
                  >
                    <option value="">—</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Date of birth</label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className={field}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Membership date</label>
                  <input
                    type="date"
                    value={membershipDate}
                    onChange={(e) => setMembershipDate(e.target.value)}
                    className={field}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Baptism date</label>
                  <input
                    type="date"
                    value={baptismDate}
                    onChange={(e) => setBaptismDate(e.target.value)}
                    className={field}
                  />
                </div>
              </>
            )}
          {isPromotedChurchAdmin ? (
            <div className="md:col-span-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-3 text-sm text-neutral-800">
              <p className="font-medium text-neutral-900">Congregation admin (promoted from member)</p>
              <p className="mt-1 text-xs text-neutral-600">Promoted from member. Admin for this congregation.</p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => onRemoveAdmin()}
                  disabled={busy}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-50"
                >
                  Remove admin access
                </button>
              </div>
            </div>
          ) : null}
          {isLegacyChurchAdmin ? (
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-neutral-600">Churches</label>
              <select
                multiple
                value={churchIds}
                onChange={(e) =>
                  setChurchIds(Array.from(e.target.selectedOptions).map((opt) => opt.value))
                }
                className={`${field} min-h-[120px]`}
              >
                {churches.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-neutral-500">
                Legacy admin (no member ID). Prefer adding new admins from congregation members.
              </p>
            </div>
          ) : null}
          {isMemberForm ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Conference</label>
                <select value={conferenceId} onChange={(e) => setConferenceId(e.target.value)} className={field}>
                  <option value="">Select conference</option>
                  {conferences.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                      {c.conferenceId ? ` (${c.conferenceId})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Church</label>
                <select value={churchId} onChange={(e) => setChurchId(e.target.value)} className={field}>
                  <option value="">Select church</option>
                  {churches
                    .filter((c) => {
                      const conf = c.conference;
                      if (!conferenceId || !conf) return false;
                      return typeof conf === 'string' ? conf === conferenceId : conf._id === conferenceId;
                    })
                    .map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <CouncilCardSelect
                  id="superadmin-user-councils"
                  options={councils}
                  value={councilIds}
                  onChange={setCouncilIds}
                  multiple
                  size="sm"
                  label="Councils"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Member role option</label>
                <select
                  value={memberCategory}
                  onChange={(e) => setMemberCategory(e.target.value as MemberCategory)}
                  className={field}
                >
                  {MEMBER_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Congregation badge</label>
                <select
                  value={memberBadgeType}
                  onChange={(e) => setMemberBadgeType(e.target.value as 'BADGED' | 'NON_BADGED')}
                  className={field}
                >
                  <option value="NON_BADGED">Non-badged</option>
                  <option value="BADGED">Badged</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <MembershipTaxonomyFields
                  membershipType={membershipType}
                  membershipStatus={membershipStatus}
                  onMembershipTypeChange={setMembershipType}
                  onMembershipStatusChange={setMembershipStatus}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">
                  Expected yearly tithe (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={expectedYearlyTitheUsd}
                  onChange={(e) => setExpectedYearlyTitheUsd(e.target.value)}
                  placeholder="Leave blank to use church default"
                  className={field}
                />
                <p className="mt-1 text-xs text-neutral-500">
                  Optional override. Finance reports: Active when tithe ≥ 50% of expected (prorated to the
                  period).
                </p>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Address line 1</label>
                <input
                  value={address.line1}
                  onChange={(e) => setAddress({ ...address, line1: e.target.value })}
                  className={field}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-neutral-600">Address line 2</label>
                <input
                  value={address.line2}
                  onChange={(e) => setAddress({ ...address, line2: e.target.value })}
                  className={field}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">City</label>
                <input
                  value={address.city}
                  onChange={(e) => setAddress({ ...address, city: e.target.value })}
                  className={field}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">State / Province</label>
                <input
                  value={address.stateOrProvince}
                  onChange={(e) => setAddress({ ...address, stateOrProvince: e.target.value })}
                  className={field}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Postal code</label>
                <input
                  value={address.postalCode}
                  onChange={(e) => setAddress({ ...address, postalCode: e.target.value })}
                  className={field}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Country</label>
                <input
                  value={address.country}
                  onChange={(e) => setAddress({ ...address, country: e.target.value })}
                  className={field}
                />
              </div>
            </>
          ) : null}
          </div>
          {row.approvalStatus === 'PENDING' ? null : (
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
              Account status: <span className="font-semibold">{row.isActive === false ? 'Inactive' : 'Active'}</span>.
              Use Inactive / Activate (with a reason) from the users list or profile page so the change is logged.
              Members are never deleted.
            </div>
          )}
          {err ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {err}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={busy}
              className={`${primaryBtnViolet} flex-1`}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Save
            </button>
            {row.approvalStatus === 'PENDING' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveAndApprove()}
                className={`${approveBtn} flex-1`}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Save &amp; Approve
              </button>
            ) : null}
            <Link
              href={row.approvalStatus === 'PENDING' ? '/dashboard/superadmin/pending-approvals' : backHref}
              className={secondaryBtn}
            >
              Cancel
            </Link>
          </div>
        </form>
      </div>
      {token && row && resetOpen ? (
        <ResetUserPasswordModal
          open
          onClose={() => setResetOpen(false)}
          token={token}
          apiPath={`/api/superadmin/users/${userId}/reset-password`}
          userEmail={row.email}
          userName={row.fullName || ''}
          accent="violet"
        />
      ) : null}
    </div>
  );
}
