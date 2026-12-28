import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FastForward,
  GitBranch,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ResolvedStep, User } from '../types';
import { Avatar } from './Badge';

export function WorkflowStepper({
  steps,
  users,
  compact = false,
}: {
  steps: ResolvedStep[];
  users: User[];
  compact?: boolean;
}) {
  const userMap = new Map(users.map((u) => [u.id, u]));

  return (
    <div className="space-y-2">
      {steps.map((step) => {
        const approvers = step.approverIds.map((id) => userMap.get(id)).filter(Boolean) as User[];
        const decider = step.decidedById ? userMap.get(step.decidedById) : undefined;

        const borderClass =
          step.status === 'pending'
            ? 'border-plum-300 bg-plum-50/60 ring-1 ring-plum-200/70'
            : step.status === 'approved'
              ? 'border-emerald-200 bg-emerald-50/40'
              : step.status === 'flagged'
                ? 'border-rose-200 bg-rose-50/50'
                : step.status === 'changes_requested'
                  ? 'border-amber-200 bg-amber-50/50'
                  : step.status === 'skipped'
                    ? 'border-dashed border-[#DFD8E6] bg-[#FAF9FB] opacity-75'
                    : 'border-[#E6E0EC] bg-white';

        const icon =
          step.status === 'approved' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : step.status === 'flagged' ? (
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          ) : step.status === 'changes_requested' ? (
            <XCircle className="h-4 w-4 text-amber-600" />
          ) : step.status === 'skipped' ? (
            <FastForward className="h-4 w-4 text-[#8E819A]" />
          ) : step.status === 'pending' ? (
            <Clock className="h-4 w-4 text-plum-700" />
          ) : (
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-[#CFC6D8] text-[10px] font-semibold text-[#6F617C]">
              {step.order}
            </span>
          );

        return (
          <div key={step.stepId} className={`rounded-xl border p-3 transition ${borderClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="mt-0.5 shrink-0">{icon}</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-semibold uppercase text-[#7E6F8B]">
                      Step {step.order}
                    </span>
                    <span
                      className={`text-sm font-semibold ${
                        step.status === 'skipped' ? 'line-through text-[#7B6E87]' : 'text-[#1D1622]'
                      }`}
                    >
                      {step.name}
                    </span>
                    {step.status === 'pending' ? (
                      <span className="rounded-full bg-plum-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Active
                      </span>
                    ) : step.status === 'skipped' ? (
                      <span className="rounded-full bg-[#ECE7F1] px-2 py-0.5 text-[10px] font-medium text-[#6B5D77]">
                        Skipped
                      </span>
                    ) : step.status === 'approved' ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Approved
                      </span>
                    ) : null}
                  </div>
                  {!compact ? (
                    <p className="mt-0.5 text-xs text-[#64576F]">{step.reason}</p>
                  ) : null}
                  {step.dynamicRuleMatched ? (
                    <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-medium text-indigo-800">
                      <GitBranch className="h-3 w-3" />
                      Dynamic routing: {step.dynamicRuleMatched}
                    </div>
                  ) : null}
                  {step.sodRerouted && step.sodNote ? (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>{step.sodNote}</span>
                    </div>
                  ) : null}
                  {step.comment ? (
                    <p className="mt-1.5 rounded-md bg-white/80 px-2 py-1 text-xs italic text-[#463A50] ring-1 ring-[#EAE4EF]">
                      “{step.comment}” {decider ? `— ${decider.name}` : ''}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Approver avatars */}
              <div className="flex shrink-0 items-center gap-1.5">
                {approvers.map((u) => (
                  <div
                    key={u.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#E5DEEB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#3A2E44]"
                  >
                    <Avatar user={u} size="xs" />
                    <span>{u.name.split(' ')[0]}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
