import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  MessageSquarePlus,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { FollowUpStatus, RiskLevel, WorkspaceData } from '../types';
import {
  Avatar,
  FollowUpStatusBadge,
  RiskBadge,
  formatRelativeTime,
  formatShortDate,
} from './Badge';

export function FollowUpsView({
  workspace,
  onMutated,
  onOpenSubmission,
  onToast,
}: {
  workspace: WorkspaceData;
  onMutated: () => Promise<void>;
  onOpenSubmission: (submissionId: string) => void;
  onToast: (msg: string, tone?: 'success' | 'warn' | 'error') => void;
}) {
  const { currentUser, users, checks, submissions, followUps } = workspace;
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const checkMap = useMemo(() => new Map(checks.map((c) => [c.id, c])), [checks]);
  const subMap = useMemo(() => new Map(submissions.map((s) => [s.id, s])), [submissions]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'open_active' | 'resolved'>('open_active');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [showNewModal, setShowNewModal] = useState(false);

  const [newSubId, setNewSubId] = useState(submissions[0]?.id ?? '');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSeverity, setNewSeverity] = useState<RiskLevel>('high');
  const [newAssigneeId, setNewAssigneeId] = useState(currentUser.id);
  const [creating, setCreating] = useState(false);

  const filtered = useMemo(() => {
    return followUps.filter((f) => {
      if (statusFilter === 'open_active') return !['resolved', 'dismissed'].includes(f.status);
      if (statusFilter === 'resolved') return ['resolved', 'dismissed'].includes(f.status);
      return true;
    });
  }, [followUps, statusFilter]);

  const handleStatusChange = async (fuId: string, status: FollowUpStatus) => {
    try {
      await api.updateFollowUp(fuId, { status, actorId: currentUser.id });
      onToast(`Follow-up updated to "${status.replace('_', ' ')}"`, 'success');
      await onMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleAssigneeChange = async (fuId: string, assigneeId: string) => {
    try {
      await api.updateFollowUp(fuId, { assigneeId, actorId: currentUser.id });
      onToast('Reassigned follow-up.', 'success');
      await onMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleAddNote = async (fuId: string) => {
    const body = (noteDrafts[fuId] ?? '').trim();
    if (!body) return;
    try {
      await api.updateFollowUp(fuId, { note: body, actorId: currentUser.id });
      setNoteDrafts((p) => ({ ...p, [fuId]: '' }));
      onToast('Added follow-up note.', 'success');
      await onMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post note', 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubId || !newTitle.trim()) return;
    setCreating(true);
    try {
      await api.createFollowUp({
        submissionId: newSubId,
        title: newTitle.trim(),
        description: newDesc.trim(),
        severity: newSeverity,
        assigneeId: newAssigneeId,
        createdById: currentUser.id,
        dueDays: 4,
      });
      setNewTitle('');
      setNewDesc('');
      setShowNewModal(false);
      onToast('Created operational follow-up.', 'success');
      await onMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Create failed', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: 'open_active',
                label: 'Open & Active',
                count: followUps.filter((f) => !['resolved', 'dismissed'].includes(f.status)).length,
              },
              {
                id: 'resolved',
                label: 'Resolved',
                count: followUps.filter((f) => ['resolved', 'dismissed'].includes(f.status)).length,
              },
              { id: 'all', label: 'All Follow-ups', count: followUps.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === tab.id
                  ? 'border-plum-700 bg-plum-700 text-white'
                  : 'border-[#E0D9E7] bg-white text-[#4C3E58] hover:border-plum-300'
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  statusFilter === tab.id ? 'bg-white/20 text-white' : 'bg-[#F1ECF5] text-[#5C4E69]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-plum-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-plum-800"
        >
          <Plus className="h-3.5 w-3.5" />
          New Follow-up
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#E6E0EC] bg-white p-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
          <p className="mt-2 text-sm font-semibold text-[#1D1622]">No items match this filter</p>
          <p className="mt-1 text-xs text-[#6B5D77]">
            Flagged submissions and manual operational reminders will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((fu) => {
            const assignee = userMap.get(fu.assigneeId);
            const check = checkMap.get(fu.checkId);
            const sub = subMap.get(fu.submissionId);
            return (
              <div
                key={fu.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E6E0EC] bg-white p-4 shadow-2xs"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-[#7A6C86]">
                        {fu.code}
                      </span>
                      <RiskBadge level={fu.severity} />
                      <FollowUpStatusBadge status={fu.status} />
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#7A6C86]">
                      <Clock className="h-3 w-3" /> Due {formatShortDate(fu.dueDate)}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-[#1D1622]">{fu.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C4E69]">{fu.description}</p>
                  </div>

                  {sub ? (
                    <button
                      type="button"
                      onClick={() => onOpenSubmission(sub.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5DEEB] bg-[#FBF9FC] px-2.5 py-1 text-[11px] font-medium text-plum-800 hover:bg-plum-50"
                    >
                      <span>
                        Linked: <strong>{sub.code}</strong> · {check?.code} {sub.title}
                      </span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  ) : null}

                  {/* Controls */}
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7B6D87]">
                        Status
                      </label>
                      <select
                        value={fu.status}
                        onChange={(e) => handleStatusChange(fu.id, e.target.value as FollowUpStatus)}
                        className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1 text-xs font-medium"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="awaiting_verification">Awaiting Verification</option>
                        <option value="resolved">Resolved</option>
                        <option value="dismissed">Dismissed</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7B6D87]">
                        Owner
                      </label>
                      <div className="flex items-center gap-1.5">
                        <Avatar user={assignee} size="xs" />
                        <select
                          value={fu.assigneeId}
                          onChange={(e) => handleAssigneeChange(fu.id, e.target.value)}
                          className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1 text-xs font-medium"
                        >
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Notes thread */}
                  <div className="space-y-1.5 border-t border-[#F0EBF4] pt-2.5">
                    {fu.notes.map((n) => {
                      const author = userMap.get(n.authorId);
                      return (
                        <div key={n.id} className="flex items-start gap-2 rounded-lg bg-[#F8F6FA] p-2 text-xs">
                          <Avatar user={author} size="xs" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#2B2034]">{author?.name}</span>
                              <span className="text-[10px] text-[#847691]">
                                {formatRelativeTime(n.createdAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[#52455E]">{n.body}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Add Note Composer */}
                <div className="flex items-center gap-2 border-t border-[#F0EBF4] pt-2.5">
                  <MessageSquarePlus className="h-4 w-4 shrink-0 text-[#8B7D98]" />
                  <input
                    value={noteDrafts[fu.id] ?? ''}
                    onChange={(e) => setNoteDrafts((p) => ({ ...p, [fu.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddNote(fu.id);
                      }
                    }}
                    placeholder="Add status update or remediation note..."
                    className="flex-1 rounded-lg border border-[#E2DBE9] px-2.5 py-1.5 text-xs outline-none focus:border-plum-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddNote(fu.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-plum-700 text-white hover:bg-plum-800"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Follow-up Modal */}
      {showNewModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D1622]/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#DFD8E6] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#EFEAF3] bg-[#FBF9FC] px-5 py-3.5">
              <h2 className="text-sm font-bold text-[#1D1622]">Create Operational Follow-up</h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-lg p-1 text-[#6F617C] hover:bg-[#EFEAF3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 p-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-[#4C3E58]">Linked Submission</label>
                <select
                  value={newSubId}
                  onChange={(e) => setNewSubId(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2.5 py-2"
                >
                  {submissions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-[#4C3E58]">Title</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Confirm temporary admin role revocation"
                  className="w-full rounded-lg border border-[#DDD6E3] px-2.5 py-2 outline-none focus:border-plum-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-[#4C3E58]">Description</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD6E3] px-2.5 py-2 outline-none focus:border-plum-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#4C3E58]">Severity</label>
                  <select
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value as RiskLevel)}
                    className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2.5 py-2"
                  >
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="critical">critical</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#4C3E58]">Assignee</label>
                  <select
                    value={newAssigneeId}
                    onChange={(e) => setNewAssigneeId(e.target.value)}
                    className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2.5 py-2"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-[#DDD6E3] px-3.5 py-2 font-semibold text-[#554761]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-plum-700 px-4 py-2 font-semibold text-white hover:bg-plum-800"
                >
                  {creating ? 'Creating…' : 'Create Follow-up'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
