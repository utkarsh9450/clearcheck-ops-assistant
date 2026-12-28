import React from 'react';
import type { FollowUpStatus, RiskLevel, SubmissionStatus, User } from '../types';

export function Avatar({
  user,
  size = 'sm',
}: {
  user?: User;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-6 w-6 text-[10px]'
        : size === 'md'
          ? 'h-8 w-8 text-xs'
          : 'h-10 w-10 text-sm';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-1 ring-white/80 ${dims}`}
      style={{ backgroundColor: user?.avatarColor ?? '#6D5E79' }}
      title={user ? `${user.name} · ${user.title}` : 'Unknown user'}
    >
      {user?.avatarInitials ?? '??'}
    </span>
  );
}

export function RolePill({ role }: { role: 'REVIEW' | 'SUBMIT' | 'FOLLOW-UP' }) {
  const styles =
    role === 'REVIEW'
      ? 'bg-plum-100 text-plum-800 border-plum-200'
      : role === 'SUBMIT'
        ? 'bg-teal-50 text-teal-800 border-teal-200'
        : 'bg-amber-50 text-amber-800 border-amber-200';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase ${styles}`}
    >
      {role}
    </span>
  );
}

export function RiskBadge({ level, score }: { level: RiskLevel; score?: number }) {
  const map: Record<RiskLevel, string> = {
    low: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    medium: 'bg-amber-50 text-amber-800 border-amber-200',
    high: 'bg-orange-50 text-orange-800 border-orange-200',
    critical: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  const dot: Record<RiskLevel, string> = {
    low: 'bg-emerald-500',
    medium: 'bg-amber-500',
    high: 'bg-orange-500',
    critical: 'bg-rose-600',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${map[level]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot[level]}`} />
      {level}
      {score !== undefined ? <span className="font-mono text-[10px] opacity-80">{score}</span> : null}
    </span>
  );
}

export function SubmissionStatusBadge({ status }: { status: SubmissionStatus }) {
  const map: Record<SubmissionStatus, { label: string; cls: string }> = {
    pending_submission: { label: 'To Submit', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    overdue: { label: 'Overdue', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    in_review: { label: 'In Review', cls: 'bg-plum-50 text-plum-700 border-plum-200' },
    changes_requested: { label: 'Changes Req.', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    flagged: { label: 'Flagged', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
    approved: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  };
  const entry = map[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${entry.cls}`}
    >
      {entry.label}
    </span>
  );
}

export function FollowUpStatusBadge({ status }: { status: FollowUpStatus }) {
  const map: Record<FollowUpStatus, { label: string; cls: string }> = {
    open: { label: 'Open', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    in_progress: { label: 'In Progress', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    awaiting_verification: {
      label: 'Awaiting Check',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    resolved: { label: 'Resolved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    dismissed: { label: 'Dismissed', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  };
  const entry = map[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${entry.cls}`}
    >
      {entry.label}
    </span>
  );
}

export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const absMins = Math.round(Math.abs(diffMs) / 60_000);
  if (absMins < 1) return 'just now';
  if (absMins < 60) return `${absMins}m ago`;
  const hrs = Math.round(absMins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
