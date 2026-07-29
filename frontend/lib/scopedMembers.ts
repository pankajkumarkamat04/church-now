import { apiFetch, type AuthUser, type Paginated, unwrapPaginatedArray } from '@/lib/api';

export type ScopedMember = AuthUser & {
  id: string;
  _id?: string;
  memberCategory?: string;
  church?: { _id?: string; name?: string; conference?: string | { _id?: string } } | string | null;
};

type ScopeParams = {
  conferenceId?: string;
  churchId?: string;
  councilId?: string;
  memberCategory?: 'PASTOR' | 'LAY' | '';
  isActive?: boolean;
  role?: string;
  /** Max pages to walk (each page up to 3000). */
  maxPages?: number;
};

/**
 * Load members scoped to conference / church / council only.
 * At least one of conferenceId, churchId, or councilId is required.
 */
export async function fetchScopedMembers(
  token: string,
  scope: ScopeParams
): Promise<ScopedMember[]> {
  const { conferenceId, churchId, councilId } = scope;
  if (!conferenceId && !churchId && !councilId) {
    return [];
  }

  const limit = 3000;
  const maxPages = Math.max(1, scope.maxPages ?? 5);
  const all: ScopedMember[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const params = new URLSearchParams({
      role: scope.role || 'ALL',
      page: String(page),
      limit: String(limit),
    });
    if (conferenceId) params.set('conferenceId', conferenceId);
    if (churchId) params.set('churchId', churchId);
    if (councilId) params.set('councilId', councilId);
    if (scope.isActive !== false) params.set('isActive', 'true');
    if (scope.memberCategory === 'PASTOR' || scope.memberCategory === 'LAY') {
      params.set('memberCategory', scope.memberCategory);
    }

    const raw = await apiFetch<ScopedMember[] | Paginated<ScopedMember>>(
      `/api/superadmin/users?${params.toString()}`,
      { token }
    );

    const rows = unwrapPaginatedArray(raw);
    for (const row of rows) {
      const id = String(row.id || row._id || '');
      if (!id) continue;
      all.push({ ...row, id });
    }

    if (raw && !Array.isArray(raw) && typeof raw.totalPages === 'number') {
      totalPages = Math.max(1, raw.totalPages);
    } else {
      totalPages = 1;
    }
    page += 1;
  } while (page <= totalPages && page <= maxPages);

  return all;
}

export function scopedMemberToOption(m: ScopedMember): {
  value: string;
  label: string;
  description?: string;
  memberCategory?: string;
  churchId?: string;
  churchName?: string;
} {
  const name = (m.fullName || `${m.firstName || ''} ${m.surname || ''}`.trim() || m.email || '').trim();
  let churchId = '';
  let churchName = '';
  if (typeof m.church === 'object' && m.church) {
    churchId = String(m.church._id || '');
    churchName = m.church.name || '';
  } else if (typeof m.church === 'string') {
    churchId = m.church;
  }
  return {
    value: m.id,
    label: `${m.memberId ? `${m.memberId} — ` : ''}${name}`,
    description: [m.email, churchName].filter(Boolean).join(' · ') || undefined,
    memberCategory: m.memberCategory,
    churchId: churchId || undefined,
    churchName: churchName || undefined,
  };
}
