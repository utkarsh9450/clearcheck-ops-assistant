import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Clock,
  Flag,
  History,
  Info,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import type { RiskLevel, Submission, WorkspaceData } from '../types';
import {
  Avatar,
  RiskBadge,
  SubmissionStatusBadge,
  formatRelativeTime,
  formatShortDate,
} from './Badge';
import { EvidencePreview } from './EvidencePreview';
import { WorkflowStepper } from './WorkflowStepper';

export function ReviewQueueView({
  workspace,
  initialSelectedId,
  onMutated,
  onToast,
}: {
  workspace: WorkspaceData;
  initialSelectedId: string | null;
  onMutated: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'warn' | 'error') => void;
}) {
  const { currentUser, users, checks, submissions } = workspace;
  const checkMap = useMemo(() => new Map(checks.map((c) => [c.id, c])), [checks]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const [filterMode, setFilterMode] = useState<'my_queue' | 'all_active' | 'flagged' | 'approved'>(
    initialSelectedId ? 'all_active' : 'my_queue'
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [comment, setComment] = useState('');
  const [createFollowUpOnFlag, setCreateFollowUpOnFlag] = useState(true);
  const [followUpSeverity, setFollowUpSeverity] = useState<RiskLevel>('high');
  const [busy, setBusy] = useState(false);

  const isMyTurn = useCallback(
    (sub: Submission) => {
      if (sub.status !== 'in_review' || sub.submitterId === currentUser.id) return false;
      const pending = sub.resolvedSteps.find((st) => st.active && st.status === 'pending');
      return pending ? pending.approverIds.includes(currentUser.id) : false;
    },
    [currentUser.id]
  );

  const queueItems = useMemo(() => {
    const filtered = submissions.filter((sub) => {
      if (filterMode === 'my_queue') return isMyTurn(sub);
      if (filterMode === 'all_active') return sub.status === 'in_review';
      if (filterMode === 'flagged') return sub.status === 'flagged' || sub.status === 'changes_requested';
      return sub.status === 'approved';
    });
    // Sort highest urgency/risk first inside review queue
    return [...filtered].sort((a, b) => b.preScreen.riskScore - a.preScreen.riskScore);
  }, [submissions, filterMode, isMyTurn]);

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      const target = submissions.find((s) => s.id === initialSelectedId);
      if (target) {
        if (isMyTurn(target)) setFilterMode('my_queue');
        else if (target.status === 'in_review') setFilterMode('all_active');
        else if (target.status === 'approved') setFilterMode('approved');
        else setFilterMode('flagged');
      }
    }
  }, [initialSelectedId, submissions, isMyTurn]);

  useEffect(() => {
    if (!selectedId || !queueItems.some((s) => s.id === selectedId)) {
      setSelectedId(queueItems[0]?.id ?? null);
    }
  }, [queueItems, selectedId]);

  const selected = useMemo(
    () => queueItems.find((s) => s.id === selectedId) ?? queueItems[0] ?? null,
    [queueItems, selectedId]
  );

  const activeCheck = selected ? checkMap.get(selected.checkId) : undefined;
  const submitter = selected ? userMap.get(selected.submitterId) : undefined;
  const activePendingStep = selected?.resolvedSteps.find((st) => st.active && st.status === 'pending');
  const isSelfSubmission = selected ? selected.submitterId === currentUser.id : false;
  const canAct = Boolean(
    selected && selected.status === 'in_review' && activePendingStep && !isSelfSubmission
  );

  const lowRiskBatchCandidates = useMemo(
    () =>
      queueItems.filter(
        (s) =>
          isMyTurn(s) &&
          s.preScreen.suggestedAction === 'approve' &&
          s.preScreen.riskScore < 25 &&
          s.preScreen.completenessScore === 100
      ),
    [queueItems, isMyTurn]
  );

  const handleAction = useCallback(
    async (action: 'approve' | 'flag' | 'request_changes') => {
      if (!selected || !canAct || busy) return;
      setBusy(true);
      try {
        await api.reviewSubmission(selected.id, {
          actorId: currentUser.id,
          action,
          comment: comment.trim(),
          createFollowUp: action === 'flag' ? createFollowUpOnFlag : false,
          followUpSeverity,
          followUpAssigneeId: selected.submitterId,
        });
        setComment('');
        onToast(
          action === 'approve'
            ? `Approved ${selected.code}`
            : action === 'flag'
              ? `Flagged ${selected.code}${createFollowUpOnFlag ? ' & opened follow-up' : ''}`
              : `Requested changes on ${selected.code}`,
          action === 'approve' ? 'success' : 'warn'
        );
        await onMutated();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Action failed', 'error');
      } finally {
        setBusy(false);
      }
    },
    [selected, canAct, busy, currentUser.id, comment, createFollowUpOnFlag, followUpSeverity, onMutated, onToast]
  );

  const handleBatchApprove = async () => {
    if (lowRiskBatchCandidates.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await api.batchApprove(
        currentUser.id,
        lowRiskBatchCandidates.map((s) => s.id)
      );
      onToast(`Batch-approved ${res.approved} low-risk pre-verified submission(s).`, 'success');
      await onMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch approve failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  // Keyboard shortcuts for fast review triage!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const idx = selected ? queueItems.findIndex((s) => s.id === selected.id) : -1;
      if (e.key.toLowerCase() === 'j' && queueItems.length > 0) {
        e.preventDefault();
        const next = queueItems[Math.min(queueItems.length - 1, idx + 1)];
        if (next) setSelectedId(next.id);
      } else if (e.key.toLowerCase() === 'k' && queueItems.length > 0) {
        e.preventDefault();
        const prev = queueItems[Math.max(0, idx - 1)];
        if (prev) setSelectedId(prev.id);
      } else if (e.key.toLowerCase() === 'a' && canAct) {
        e.preventDefault();
        void handleAction('approve');
      } else if (e.key.toLowerCase() === 'f' && canAct) {
        e.preventDefault();
        void handleAction('flag');
      } else if (e.key.toLowerCase() === 'r' && canAct) {
        e.preventDefault();
        void handleAction('request_changes');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queueItems, selected, canAct, handleAction]);

  const timeSavedSeconds = selected
    ? Math.max(0, selected.preScreen.baselineReviewSeconds - selected.preScreen.estimatedReviewSeconds)
    : 0;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: 'my_queue',
                label: `My Review Queue`,
                count: submissions.filter(isMyTurn).length,
              },
              {
                id: 'all_active',
                label: 'All In Review',
                count: submissions.filter((s) => s.status === 'in_review').length,
              },
              {
                id: 'flagged',
                label: 'Flagged / Changes Req.',
                count: submissions.filter((s) => ['flagged', 'changes_requested'].includes(s.status)).length,
              },
              {
                id: 'approved',
                label: 'Approved',
                count: submissions.filter((s) => s.status === 'approved').length,
              },
            ] as const
          ).map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-plum-700 bg-plum-700 text-white'
                    : 'border-[#E0D9E7] bg-white text-[#4C3E58] hover:border-plum-300'
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    active ? 'bg-white/20 text-white' : 'bg-[#F1ECF5] text-[#5C4E69]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lowRiskBatchCandidates.length > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleBatchApprove}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Batch Approve {lowRiskBatchCandidates.length} Low-Risk
            </button>
          ) : null}
          <div className="hidden items-center gap-1.5 rounded-lg border border-[#E5DEEB] bg-white px-2.5 py-1 text-[11px] text-[#6B5D77] xl:flex">
            <Zap className="h-3 w-3 text-plum-600" />
            <span>
              <kbd>J</kbd>/<kbd>K</kbd> nav · <kbd>A</kbd> approve · <kbd>F</kbd> flag · <kbd>R</kbd> request changes
            </span>
          </div>
        </div>
      </div>

      {/* Split-pane Fast Triage Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Queue Column */}
        <div className="space-y-2 lg:col-span-4">
          {queueItems.length === 0 ? (
            <div className="rounded-2xl border border-[#E6E0EC] bg-white p-8 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
              <p className="mt-2 text-sm font-semibold text-[#1D1622]">Queue cleared!</p>
              <p className="mt-1 text-xs text-[#6B5D77]">
                No items in this view for {currentUser.name}. Try “All In Review” or switch personas.
              </p>
            </div>
          ) : (
            queueItems.map((sub) => {
              const check = checkMap.get(sub.checkId);
              const subUser = userMap.get(sub.submitterId);
              const isSelected = selected?.id === sub.id;
              const mine = isMyTurn(sub);
              const activeStep = sub.resolvedSteps.find((st) => st.active && st.status === 'pending');

              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedId(sub.id)}
                  className={`w-full rounded-2xl border p-3.5 text-left transition ${
                    isSelected
                      ? 'border-plum-400 bg-plum-50/70 shadow-xs ring-1 ring-plum-200'
                      : 'border-[#E6E0EC] bg-white hover:border-plum-200 hover:bg-[#FCFAFD]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10.5px] font-semibold text-[#7A6C86]">
                        {sub.code}
                      </span>
                      <RiskBadge level={sub.preScreen.riskLevel} score={sub.preScreen.riskScore} />
                    </div>
                    {mine ? (
                      <span className="rounded-full bg-plum-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Your Turn
                      </span>
                    ) : (
                      <SubmissionStatusBadge status={sub.status} />
                    )}
                  </div>
                  <h3 className="mt-1.5 line-clamp-1 text-sm font-semibold text-[#1D1622]">
                    {sub.title}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#6A5C76]">{check?.title}</p>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#72647F]">
                    <div className="flex items-center gap-1.5">
                      <Avatar user={subUser} size="xs" />
                      <span>{subUser?.name.split(' ')[0]}</span>
                      {activeStep ? <span>· Step {activeStep.order}</span> : null}
                    </div>
                    <span className="font-mono text-[10px] text-emerald-700">
                      ~{sub.preScreen.estimatedReviewSeconds}s
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Review Dossier */}
        <div className="lg:col-span-8">
          {!selected ? (
            <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-[#D8CFE0] bg-white text-sm text-[#7A6C86]">
              Select a submission from the queue to inspect evidence and pre-screen insights.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Header Card */}
              <div className="rounded-2xl border border-[#E6E0EC] bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-plum-700">
                        {selected.code}
                      </span>
                      <span className="text-[#C7BDD1]">·</span>
                      <span className="text-xs font-medium text-[#6B5D77]">
                        {activeCheck?.code} {activeCheck?.title}
                      </span>
                      <SubmissionStatusBadge status={selected.status} />
                    </div>
                    <h2 className="mt-1.5 text-lg font-bold tracking-tight text-[#1D1622]">
                      {selected.title}
                    </h2>
                    <p className="mt-1 text-sm text-[#5A4B66]">{selected.summary}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <RiskBadge level={selected.preScreen.riskLevel} score={selected.preScreen.riskScore} />
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                      <TrendingDown className="h-3 w-3" />
                      Saves ~{Math.round(timeSavedSeconds / 60 * 10) / 10} min review time
                    </span>
                  </div>
                </div>

                {/* Metadata Chips */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#F0EBF4] pt-3 text-xs">
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#F7F5FA] px-2.5 py-1 text-[#4A3D55]">
                    <Avatar user={submitter} size="xs" />
                    <span>{submitter?.name}</span>
                  </div>
                  <span className="rounded-lg bg-[#F7F5FA] px-2.5 py-1 font-medium text-[#4A3D55]">
                    Dept: {selected.context.department}
                  </span>
                  <span className="rounded-lg bg-[#F7F5FA] px-2.5 py-1 font-medium text-[#4A3D55]">
                    Cycle: {selected.cycleLabel}
                  </span>
                  {typeof selected.context.amount === 'number' ? (
                    <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-mono font-semibold text-emerald-800">
                      ${selected.context.amount.toLocaleString()}
                    </span>
                  ) : null}
                  {selected.context.vendorTier ? (
                    <span className="rounded-lg bg-[#F7F5FA] px-2.5 py-1 font-medium capitalize text-[#4A3D55]">
                      Tier: {selected.context.vendorTier}
                    </span>
                  ) : null}
                  {selected.context.containsPii ? (
                    <span className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">
                      Contains PII
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#F7F5FA] px-2.5 py-1 text-[#6B5D77]">
                    <Clock className="h-3 w-3" /> Due {formatShortDate(selected.dueDate)}
                  </span>
                </div>
              </div>

              {/* Automated Pre-Screen Assistant Card (Problem #1 Hero!) */}
              <div className="rounded-2xl border border-plum-200 bg-gradient-to-br from-[#FBF5F8] to-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-plum-700 text-white">
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[#1D1622]">
                        Pre-Screen Review Assistant
                      </h3>
                      <p className="text-[11px] text-[#6B5D77]">
                        Auto-checks completeness, log anomalies, duplicates, and prior-cycle variance
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-[#DFD5E6] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#4A3D55]">
                      {selected.preScreen.completenessScore}% Complete
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        selected.preScreen.suggestedAction === 'approve'
                          ? 'bg-emerald-100 text-emerald-800'
                          : selected.preScreen.suggestedAction === 'flag'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      Suggests: {selected.preScreen.suggestedAction.replace('_', ' ')}
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-xs font-medium text-[#372B41]">{selected.preScreen.summary}</p>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {selected.preScreen.findings.map((f) => (
                    <div
                      key={f.id}
                      className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
                        f.severity === 'critical'
                          ? 'border-rose-200 bg-rose-50/80 text-rose-900'
                          : f.severity === 'warning'
                            ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                            : 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                      }`}
                    >
                      {f.severity === 'critical' ? (
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                      ) : f.severity === 'warning' ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      )}
                      <div>
                        <p className="font-semibold leading-snug">{f.title}</p>
                        <p className="mt-0.5 text-[11px] opacity-85">{f.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {selected.preScreen.diffHighlights.length > 0 ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-plum-100 pt-2.5 text-[11px] text-[#5B4C67]">
                    <span className="inline-flex items-center gap-1 font-semibold text-plum-800">
                      <Info className="h-3 w-3" /> Prior-cycle comparison:
                    </span>
                    {selected.preScreen.diffHighlights.map((d, i) => (
                      <span
                        key={i}
                        className="rounded-md bg-white px-2 py-0.5 ring-1 ring-[#E4DCEB]"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Evidence Viewer */}
              <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
                  Attached Evidence ({selected.evidenceFiles.length})
                </h3>
                <EvidencePreview files={selected.evidenceFiles} />
              </div>

              {/* Multi-Step Routing & Decisions */}
              <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
                    Multi-Step Conditional Approval Path
                  </h3>
                  <span className="text-[11px] text-[#7A6C86]">
                    {selected.resolvedSteps.filter((s) => s.active).length} active ·{' '}
                    {selected.resolvedSteps.filter((s) => !s.active).length} skipped
                  </span>
                </div>
                <WorkflowStepper steps={selected.resolvedSteps} users={users} />
              </div>

              {/* Review Action Composer */}
              <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
                  Record Decision
                </h3>

                {isSelfSubmission ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-semibold">Separation of Duties Active</p>
                      <p className="mt-0.5">
                        You submitted this evidence as <strong>{currentUser.name}</strong>, so you
                        cannot approve or flag your own submission. Switch to the assigned reviewer
                        persona to act on this step.
                      </p>
                    </div>
                  </div>
                ) : !canAct ? (
                  <div className="rounded-xl bg-[#F7F5FA] p-3 text-xs text-[#6B5D77]">
                    No pending review action available (status: <strong>{selected.status}</strong>).
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeCheck && activeCheck.cannedTemplates.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {activeCheck.cannedTemplates.map((tpl, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setComment(tpl)}
                            className="rounded-full border border-[#E3DCE9] bg-[#FBF9FC] px-2.5 py-1 text-[11px] text-[#4E4059] transition hover:border-plum-300 hover:bg-plum-50"
                          >
                            + {tpl}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <textarea
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Add optional reviewer note or click a quick template above..."
                      className="w-full rounded-xl border border-[#DDD6E3] px-3 py-2 text-sm outline-none focus:border-plum-500"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#554761]">
                        <input
                          type="checkbox"
                          checked={createFollowUpOnFlag}
                          onChange={(e) => setCreateFollowUpOnFlag(e.target.checked)}
                          className="h-3.5 w-3.5 accent-plum-700"
                        />
                        Auto-create follow-up if flagged
                        <select
                          value={followUpSeverity}
                          onChange={(e) => setFollowUpSeverity(e.target.value as RiskLevel)}
                          className="rounded border border-[#DDD6E3] bg-white px-1.5 py-0.5 text-[11px]"
                        >
                          <option value="medium">medium</option>
                          <option value="high">high</option>
                          <option value="critical">critical</option>
                        </select>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAction('request_changes')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Request Changes <kbd className="ml-1">R</kbd>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAction('flag')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          <Flag className="h-3.5 w-3.5" />
                          Flag Risk <kbd className="ml-1">F</kbd>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAction('approve')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-plum-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-plum-800 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve Step {activePendingStep?.order}{' '}
                          <kbd className="ml-1 border-plum-400 bg-plum-600 text-white">A</kbd>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Immutable Audit Trail */}
              <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
                <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
                  <History className="h-3.5 w-3.5" />
                  Audit Timeline ({selected.reviewHistory.length})
                </h3>
                {selected.reviewHistory.length === 0 ? (
                  <p className="text-xs text-[#7D6E89]">No review events recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {selected.reviewHistory.map((ev) => {
                      const actor = userMap.get(ev.actorId);
                      return (
                        <div key={ev.id} className="flex items-start gap-2.5 text-xs">
                          <Avatar user={actor} size="xs" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#1D1622]">{actor?.name}</span>
                              <span className="rounded bg-[#F2EDF6] px-1.5 py-0.5 font-mono text-[10px] text-[#5D4E6A]">
                                {ev.action.replace('_', ' ')}
                              </span>
                              <span className="text-[#887A95]">{ev.stepName}</span>
                              <span className="ml-auto text-[11px] text-[#887A95]">
                                {formatRelativeTime(ev.createdAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[#584A64]">{ev.comment}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
