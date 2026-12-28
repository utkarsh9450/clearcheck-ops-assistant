import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import type { OperationalCheck, Submission, WorkspaceData } from '../types';
import {
  Avatar,
  FollowUpStatusBadge,
  RiskBadge,
  RolePill,
  SubmissionStatusBadge,
  formatShortDate,
} from './Badge';

export function UnifiedInboxView({
  workspace,
  onOpenReview,
  onOpenSubmit,
  onOpenFollowUps,
}: {
  workspace: WorkspaceData;
  onOpenReview: (submissionId: string) => void;
  onOpenSubmit: (check: OperationalCheck, existingSubmission?: Submission) => void;
  onOpenFollowUps: () => void;
}) {
  const { currentUser, users, checks, submissions, followUps } = workspace;
  const [roleFilter, setRoleFilter] = useState<'all' | 'REVIEW' | 'SUBMIT' | 'FOLLOW-UP'>('all');

  const checkMap = useMemo(() => new Map(checks.map((c) => [c.id, c])), [checks]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  // Checks where currentUser is a submitter vs reviewer (per-check scoped roles!)
  const submitterCheckCount = useMemo(
    () => checks.filter((c) => c.assignedSubmitterIds.includes(currentUser.id)).length,
    [checks, currentUser.id]
  );

  const reviewerCheckCount = useMemo(
    () =>
      checks.filter((c) =>
        c.workflowSteps.some(
          (st) =>
            st.approverIds.includes(currentUser.id) ||
            st.fallbackApproverId === currentUser.id ||
            st.dynamicApproverRules?.some((r) => r.approverIds.includes(currentUser.id))
        )
      ).length,
    [checks, currentUser.id]
  );

  // Build unified dual-role action feed
  const reviewItems = useMemo(
    () =>
      submissions.filter((s) => {
        if (s.status !== 'in_review' || s.submitterId === currentUser.id) return false;
        const active = s.resolvedSteps.find((st) => st.active && st.status === 'pending');
        return active ? active.approverIds.includes(currentUser.id) : false;
      }),
    [submissions, currentUser.id]
  );

  const submitItems = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.submitterId === currentUser.id &&
          ['pending_submission', 'overdue', 'changes_requested'].includes(s.status)
      ),
    [submissions, currentUser.id]
  );

  const myFollowUps = useMemo(
    () =>
      followUps.filter(
        (f) => f.assigneeId === currentUser.id && !['resolved', 'dismissed'].includes(f.status)
      ),
    [followUps, currentUser.id]
  );

  const myInFlightSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) => s.submitterId === currentUser.id && ['in_review', 'flagged'].includes(s.status)
      ),
    [submissions, currentUser.id]
  );

  const totalActionCount = reviewItems.length + submitItems.length + myFollowUps.length;

  return (
    <div className="space-y-6">
      {/* Dual-Role Context Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-plum-200 bg-gradient-to-br from-white via-[#FBF4F8] to-[#F3EAF0] p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <Avatar user={currentUser} size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-[#1D1622]">
                  {currentUser.name}’s Unified Inbox
                </h1>
                <span className="rounded-full border border-[#DFD5E6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5A4B66]">
                  {currentUser.title} · {currentUser.department}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#5A4B66]">
                One workspace for both hats — roles are scoped{' '}
                <span className="font-semibold text-[#1D1622]">per check and review step</span>, so
                you never have to switch accounts or accidentally approve your own submission.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-plum-200 bg-white px-2.5 py-1 font-medium text-plum-900">
                  <ClipboardCheck className="h-3.5 w-3.5 text-plum-700" />
                  Reviewer on <strong>{reviewerCheckCount}</strong> check{reviewerCheckCount === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 py-1 font-medium text-teal-900">
                  <UploadCloud className="h-3.5 w-3.5 text-teal-700" />
                  Submitter on <strong>{submitterCheckCount}</strong> check{submitterCheckCount === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 font-medium text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                  Separation of duties enforced automatically
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const firstAssigned =
                checks.find((c) => c.assignedSubmitterIds.includes(currentUser.id)) ?? checks[0];
              if (firstAssigned) onOpenSubmit(firstAssigned);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-plum-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-plum-800"
          >
            <UploadCloud className="h-4 w-4" />
            Submit New Evidence
          </button>
        </div>
      </div>

      {/* Role Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Action Items', count: totalActionCount },
              { id: 'REVIEW', label: 'To Review', count: reviewItems.length },
              { id: 'SUBMIT', label: 'To Submit', count: submitItems.length },
              { id: 'FOLLOW-UP', label: 'Follow-ups', count: myFollowUps.length },
            ] as const
          ).map((tab) => {
            const active = roleFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-plum-700 bg-plum-700 text-white shadow-xs'
                    : 'border-[#E0D9E7] bg-white text-[#4C3E58] hover:border-plum-300 hover:bg-plum-50/50'
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-[#F0ECF4] text-[#5C4E69]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs text-[#6B5D77]">
          <Sparkles className="h-3.5 w-3.5 text-plum-600" />
          Switch persona in the top bar to test different dual-role views
        </span>
      </div>

      {/* Unified Action List */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {totalActionCount === 0 ? (
            <div className="rounded-2xl border border-[#E6E0EC] bg-white p-10 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
              <h3 className="mt-3 text-base font-semibold text-[#1D1622]">Inbox zero for {currentUser.name.split(' ')[0]}!</h3>
              <p className="mt-1 text-sm text-[#6B5D77]">
                No pending reviews, overdue submissions, or open follow-ups assigned to you right now.
              </p>
            </div>
          ) : null}

          {/* REVIEW items */}
          {(roleFilter === 'all' || roleFilter === 'REVIEW') &&
            reviewItems.map((sub) => {
              const check = checkMap.get(sub.checkId);
              const submitter = userMap.get(sub.submitterId);
              const pendingStep = sub.resolvedSteps.find((st) => st.active && st.status === 'pending');
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onOpenReview(sub.id)}
                  className="group flex w-full flex-col gap-2.5 rounded-2xl border border-[#E6E0EC] bg-white p-4 text-left shadow-2xs transition hover:border-plum-300 hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <RolePill role="REVIEW" />
                      <span className="font-mono text-[11px] font-medium text-[#7B6D87]">
                        {sub.code} · {check?.code}
                      </span>
                      <RiskBadge level={sub.preScreen.riskLevel} score={sub.preScreen.riskScore} />
                      {pendingStep?.sodRerouted ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <ShieldCheck className="h-3 w-3" />
                          SoD Rerouted to You
                        </span>
                      ) : null}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-plum-700 group-hover:translate-x-0.5 transition">
                      Review (~{sub.preScreen.estimatedReviewSeconds}s)
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#1D1622]">{sub.title}</h3>
                    <p className="mt-0.5 line-clamp-1 text-xs text-[#61546D]">
                      {sub.preScreen.summary}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1ECF5] pt-2 text-[11px] text-[#6E607A]">
                    <div className="flex items-center gap-2">
                      <Avatar user={submitter} size="xs" />
                      <span>Submitted by {submitter?.name}</span>
                      <span>·</span>
                      <span>
                        Step {pendingStep?.order}: <strong>{pendingStep?.name}</strong>
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Due {formatShortDate(sub.dueDate)}
                    </span>
                  </div>
                </button>
              );
            })}

          {/* SUBMIT items */}
          {(roleFilter === 'all' || roleFilter === 'SUBMIT') &&
            submitItems.map((sub) => {
              const check = checkMap.get(sub.checkId);
              if (!check) return null;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onOpenSubmit(check, sub)}
                  className="group flex w-full flex-col gap-2.5 rounded-2xl border border-[#E6E0EC] bg-white p-4 text-left shadow-2xs transition hover:border-teal-300 hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <RolePill role="SUBMIT" />
                      <span className="font-mono text-[11px] font-medium text-[#7B6D87]">
                        {sub.code} · {check.code}
                      </span>
                      <SubmissionStatusBadge status={sub.status} />
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:translate-x-0.5 transition">
                      {sub.status === 'changes_requested' ? 'Revise & Resubmit' : 'Upload Evidence'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#1D1622]">{sub.title}</h3>
                    <p className="mt-0.5 text-xs text-[#61546D]">
                      {sub.status === 'changes_requested'
                        ? sub.resolvedSteps.find((st) => st.status === 'changes_requested')?.comment ||
                          'Reviewer requested updates to your submission.'
                        : check.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#F1ECF5] pt-2 text-[11px] text-[#6E607A]">
                    <span>Expected: {check.evidenceTypes.join(', ')}</span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        sub.status === 'overdue' ? 'text-rose-700' : ''
                      }`}
                    >
                      <AlertCircle className="h-3 w-3" /> Due {formatShortDate(sub.dueDate)}
                    </span>
                  </div>
                </button>
              );
            })}

          {/* FOLLOW-UP items */}
          {(roleFilter === 'all' || roleFilter === 'FOLLOW-UP') &&
            myFollowUps.map((fu) => (
              <button
                key={fu.id}
                type="button"
                onClick={onOpenFollowUps}
                className="group flex w-full flex-col gap-2 rounded-2xl border border-[#E6E0EC] bg-white p-4 text-left shadow-2xs transition hover:border-amber-300 hover:shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <RolePill role="FOLLOW-UP" />
                    <span className="font-mono text-[11px] font-medium text-[#7B6D87]">{fu.code}</span>
                    <RiskBadge level={fu.severity} />
                    <FollowUpStatusBadge status={fu.status} />
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 group-hover:translate-x-0.5 transition">
                    Open Follow-up
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-[#1D1622]">{fu.title}</h3>
                <p className="line-clamp-1 text-xs text-[#61546D]">{fu.description}</p>
              </button>
            ))}
        </div>

        {/* Right sidebar: Submitted by me & tracking */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
              My Submissions in Progress
            </h2>
            <p className="mt-1 text-xs text-[#7B6D87]">
              Checks you submitted that are moving through multi-step review.
            </p>
            <div className="mt-3 space-y-2.5">
              {myInFlightSubmissions.length === 0 ? (
                <p className="rounded-xl bg-[#F8F6FA] p-3 text-xs text-[#7A6C86]">
                  No active submissions waiting on reviewers.
                </p>
              ) : (
                myInFlightSubmissions.map((sub) => {
                  const activeStep = sub.resolvedSteps.find((st) => st.active && st.status === 'pending');
                  const approverNames = activeStep
                    ? activeStep.approverIds
                        .map((id) => userMap.get(id)?.name.split(' ')[0])
                        .filter(Boolean)
                        .join(', ')
                    : '—';
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => onOpenReview(sub.id)}
                      className="w-full rounded-xl border border-[#EAE4F0] bg-[#FCFBFE] p-3 text-left transition hover:border-plum-300"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold text-[#7A6C86]">
                          {sub.code}
                        </span>
                        <SubmissionStatusBadge status={sub.status} />
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs font-semibold text-[#1D1622]">
                        {sub.title}
                      </p>
                      <p className="mt-1 text-[11px] text-[#64576F]">
                        {activeStep
                          ? `At Step ${activeStep.order} (${activeStep.name}) · with ${approverNames}`
                          : 'Awaiting follow-up resolution'}
                      </p>
                      {sub.resolvedSteps.some((st) => st.sodRerouted) ? (
                        <span className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200">
                          <ShieldCheck className="h-3 w-3" />
                          Self-review prevented (SoD)
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
              Fast Keyboard Triage
            </h2>
            <p className="mt-1 text-xs text-[#6B5D77]">
              Inside the Review Queue, clear routine checks without touching the mouse:
            </p>
            <div className="mt-3 space-y-2 text-xs text-[#4C3E58]">
              <div className="flex items-center justify-between">
                <span>Next / Previous item</span>
                <span className="flex gap-1">
                  <kbd>J</kbd> <kbd>K</kbd>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Approve current step</span>
                <kbd>A</kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>Flag & create follow-up</span>
                <kbd>F</kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>Request changes</span>
                <kbd>R</kbd>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
