import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { labelMembershipStatus } from '@/lib/membershipTaxonomy';

export type MemberExportRow = {
  memberId: string;
  name: string;
  email: string;
  phone: string;
  church: string;
  councils: string;
  membershipStatus: string;
  badge: string;
  memberRole: string;
  accountType: string;
  accountStatus: string;
  joined: string;
  inactiveReason: string;
};

export type MemberExportOptions = {
  title: string;
  subtitle?: string;
  filenameBase?: string;
  includeChurch?: boolean;
  includeInactiveReason?: boolean;
};

function safeFileFragment(s: string): string {
  return (
    String(s || '')
      .replace(/[<>:"/\\|?*]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 48) || 'members'
  );
}

function stamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  return t.toLocaleDateString();
}

function churchNameOf(m: {
  church?: string | { name?: string } | null;
}): string {
  if (!m.church) return '—';
  if (typeof m.church === 'string') return m.church;
  return String(m.church.name || '').trim() || '—';
}

function normalizeRoleLabel(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return 'MEMBER';
  const lowered = raw.toLowerCase();
  if (lowered.includes('spiritual leader') || lowered.includes('spiritual pastor')) {
    return 'Spiritual leader/Pastor';
  }
  return raw;
}

/** Map an API member / user row into a flat export row. */
export function toMemberExportRow(m: Record<string, unknown>): MemberExportRow {
  const councils = Array.isArray(m.councils)
    ? (m.councils as Array<{ name?: string }>)
        .map((c) => String(c?.name || '').trim())
        .filter(Boolean)
        .join(', ')
    : '';
  const badge = String(m.memberBadgeType || '').toUpperCase() === 'BADGED' ? 'Badged' : 'Non-badged';
  const role = String(m.role || '').toUpperCase();
  const accountType = role === 'ADMIN' ? 'Church admin' : role === 'SUPERADMIN' ? 'Superadmin' : 'Member';
  const approval = String(m.approvalStatus || '').toUpperCase();
  let accountStatus = 'Active';
  if (approval === 'PENDING') accountStatus = 'Pending approval';
  else if (m.isActive === false) accountStatus = 'Inactive';

  const membershipDate =
    (m.membershipDate as string | null | undefined) ||
    (m.membership_date as string | null | undefined) ||
    null;

  return {
    memberId: String(m.memberId || '').trim() || '—',
    name: String(m.fullName || m.name || '').trim() || '—',
    email: String(m.email || '').trim() || '—',
    phone: String(m.contactPhone || '').trim() || '—',
    church: churchNameOf(m as { church?: string | { name?: string } | null }),
    councils: councils || '—',
    membershipStatus: labelMembershipStatus(
      (m.membershipStatus as string | null | undefined) || null
    ),
    badge,
    memberRole: normalizeRoleLabel(
      String(m.memberRoleDisplay || m.memberCategory || 'MEMBER')
    ),
    accountType,
    accountStatus,
    joined: formatShortDate(membershipDate),
    inactiveReason:
      String(m.inactiveReasonLabel || m.inactiveReason || '').trim() || '—',
  };
}

function columns(opts: MemberExportOptions): Array<{ key: keyof MemberExportRow; header: string }> {
  const cols: Array<{ key: keyof MemberExportRow; header: string }> = [
    { key: 'memberId', header: 'Member ID' },
    { key: 'name', header: 'Name' },
    { key: 'email', header: 'Email' },
    { key: 'phone', header: 'Phone' },
  ];
  if (opts.includeChurch) cols.push({ key: 'church', header: 'Church' });
  cols.push(
    { key: 'councils', header: 'Councils' },
    { key: 'membershipStatus', header: 'Membership status' },
    { key: 'badge', header: 'Badge' },
    { key: 'memberRole', header: 'Member role' },
    { key: 'accountType', header: 'Account' },
    { key: 'accountStatus', header: 'Status' },
    { key: 'joined', header: 'Joined' }
  );
  if (opts.includeInactiveReason) {
    cols.push({ key: 'inactiveReason', header: 'Inactive reason' });
  }
  return cols;
}

function baseFilename(opts: MemberExportOptions): string {
  return `${safeFileFragment(opts.filenameBase || opts.title)}-${stamp()}`;
}

export function downloadMembersExcel(rows: MemberExportRow[], opts: MemberExportOptions): void {
  const cols = columns(opts);
  const header = cols.map((c) => c.header);
  const body = rows.map((r) => cols.map((c) => r[c.key]));
  const sheetRows: (string | number)[][] = [
    [opts.title],
    [opts.subtitle || `Exported ${rows.length} member${rows.length === 1 ? '' : 's'}`],
    [`Generated ${new Date().toLocaleString()}`],
    [],
    header,
    ...body,
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Members');
  XLSX.writeFile(wb, `${baseFilename(opts)}.xlsx`);
}

export function downloadMembersPdf(rows: MemberExportRow[], opts: MemberExportOptions): void {
  const cols = columns(opts);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const margin = 36;
  let y = 40;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(opts.title, margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  const subtitle = opts.subtitle || `Exported ${rows.length} member${rows.length === 1 ? '' : 's'}`;
  doc.text(subtitle, margin, y);
  y += 12;
  doc.text(`Generated ${new Date().toLocaleString()}`, margin, y);
  y += 14;
  doc.setTextColor(20, 20, 20);

  autoTable(doc, {
    startY: y,
    head: [cols.map((c) => c.header)],
    body: rows.map((r) => cols.map((c) => r[c.key])),
    styles: { fontSize: 7, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: 'bold' },
    margin: { left: margin, right: margin },
  });

  doc.save(`${baseFilename(opts)}.pdf`);
}
