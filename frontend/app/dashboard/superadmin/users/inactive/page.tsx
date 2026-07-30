'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, type Paginated, unwrapPaginatedArray } from '@/lib/api';
import { InactiveMembersPanel } from '@/components/members/InactiveMembersPanel';

type ChurchOpt = { _id: string; name: string };

export default function SuperadminInactiveMembersPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [churchId, setChurchId] = useState('');
  const [churches, setChurches] = useState<ChurchOpt[]>([]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  const loadChurches = useCallback(async () => {
    if (!token) return;
    const raw = await apiFetch<ChurchOpt[] | Paginated<ChurchOpt>>('/api/superadmin/churches?limit=500', {
      token,
    });
    setChurches(unwrapPaginatedArray(raw));
  }, [token]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token) {
      loadChurches().catch(() => {});
    }
  }, [user, token, loadChurches]);

  if (!user || user.role !== 'SUPERADMIN') return null;

  return (
    <InactiveMembersPanel
      mode="superadmin"
      token={token}
      accent="violet"
      churchId={churchId}
      churches={churches}
      onChurchChange={setChurchId}
      backHref="/dashboard/superadmin/users"
      backLabel="← Users"
      memberViewHref={(id) => `/dashboard/superadmin/users/${id}`}
    />
  );
}
