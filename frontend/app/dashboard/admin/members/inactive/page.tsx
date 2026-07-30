'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { InactiveMembersPanel } from '@/components/members/InactiveMembersPanel';

export default function AdminInactiveMembersPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || user.role !== 'ADMIN')) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (!user || user.role !== 'ADMIN') return null;

  return (
    <InactiveMembersPanel
      mode="admin"
      token={token}
      accent="sky"
      backHref="/dashboard/admin/members"
      memberViewHref={(id) => `/dashboard/admin/members/${id}`}
    />
  );
}
