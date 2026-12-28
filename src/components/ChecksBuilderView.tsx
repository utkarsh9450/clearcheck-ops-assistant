import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  Play,
  Plus,
  Save,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  CheckCategory,
  Department,
  EvidenceType,
  OperationalCheck,
  RiskLevel,
  RuleCondition,
  RuleOperator,
  SimulationResult,
  WorkflowStep,
  WorkspaceData,
} from '../types';
import { WorkflowStepper } from './WorkflowStepper';

const FIELD_OPTIONS: Array<{ value: RuleCondition['field']; label: string }> = [
  { value: 'amount', label: 'Amount ($)' },
  { value: 'vendorTier', label: 'Vendor Tier' },
  { value: 'riskLevel', label: 'Risk Level' },
  { value: 'riskScore', label: 'Risk Score' },
  { value: 'department', label: 'Department' },
  { value: 'containsPii', label: 'Contains PII' },
  { value: 'hasWarnings', label: 'Has Pre-screen Warnings' },
  { value: 'isOverdue', label: 'Is Overdue' },
];

const OPERATOR_OPTIONS: Array<{ value: RuleOperator; label: string }> = [
  { value: 'eq', label: '=' },
  { value: 'neq', label: '≠' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'in', label: 'in (comma-sep)' },
];

function createEmptyCheck(ownerId: string): Omit<OperationalCheck, 'id' | 'code' | 'createdAt' | 'updatedAt'> {
  return {
    title: 'New Operational Check',
    description: 'Describe what submitters need to upload and how reviewers verify it.',
    category: 'Recurring Ops',
    cadence: 'Monthly',
    ownerId,
    evidenceTypes: ['document', 'screenshot'],
    requiredFields: [{ key: 'vendorName', label: 'System / Vendor Name', type: 'text', required: true }],
    assignedSubmitterIds: ['priya', 'sam'],
    dueDays: 7,
    status: 'active',
    cannedTemplates: ['Verified and complete — approved.'],
    workflowSteps: [
      {
        id: `st-${Date.now()}-1`,
        order: 1,
        name: 'Initial Triage',
        description: 'Default first-step verification.',
        approverIds: ['elena'],
        fallbackApproverId: 'priya',
        slaHours: 12,
      },
      {
        id: `st-${Date.now()}-2`,
        order: 2,
        name: 'High-Risk Escalation',
        description: 'Triggered automatically when risk is high or critical.',
        approverIds: ['maya'],
        fallbackApproverId: 'elena',
        slaHours: 24,
        condition: {
          match: 'any',
          rules: [{ field: 'riskLevel', operator: 'in', value: ['high', 'critical'] }],
        },
      },
    ],
  };
}

export function ChecksBuilderView({
  workspace,
  onMutated,
  onOpenSubmit,
  onToast,
}: {
  workspace: WorkspaceData;
  onMutated: () => Promise<void>;
  onOpenSubmit: (check: OperationalCheck) => void;
  onToast: (msg: string, tone?: 'success' | 'warn' | 'error') => void;
}) {
  const { users, checks, currentUser } = workspace;
  const [selectedCheckId, setSelectedCheckId] = useState<string>(checks[0]?.id ?? 'new');
  const [draft, setDraft] = useState<Omit<OperationalCheck, 'id' | 'code' | 'createdAt' | 'updatedAt'>>(
    () => {
      const first = checks[0];
      if (first) {
        const { id: _i, code: _c, createdAt: _ca, updatedAt: _ua, ...rest } = first;
        return structuredClone(rest);
      }
      return createEmptyCheck(currentUser.id);
    }
  );
  const [saving, setSaving] = useState(false);

  // Live Rule Simulator State
  const [simScenario, setSimScenario] = useState({
    submitterId: 'priya',
    department: 'Engineering' as Department,
    amount: 2500,
    vendorTier: 'critical' as 'standard' | 'preferred' | 'critical',
    riskLevel: 'high' as RiskLevel,
    riskScore: 62,
    containsPii: true,
    hasWarnings: true,
    isOverdue: false,
    evidenceTypes: ['document', 'receipt'] as EvidenceType[],
  });
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);

  const selectCheck = (checkId: string) => {
    setSelectedCheckId(checkId);
    if (checkId === 'new') {
      setDraft(createEmptyCheck(currentUser.id));
      return;
    }
    const found = checks.find((c) => c.id === checkId);
    if (found) {
      const { id: _i, code: _c, createdAt: _ca, updatedAt: _ua, ...rest } = found;
      setDraft(structuredClone(rest));
    }
  };

  // Run Live Routing Rule Simulator whenever steps or scenario change!
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api
        .simulateRouting(draft.workflowSteps, simScenario)
        .then((res) => {
          if (active) setSimResult(res);
        })
        .catch(() => {
          /* ignore transient invalid step state */
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [draft.workflowSteps, simScenario]);

  const updateStep = (idx: number, patch: Partial<WorkflowStep>) => {
    setDraft((prev) => {
      const next = [...prev.workflowSteps];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, workflowSteps: next };
    });
  };

  const addStep = () => {
    const nextOrder = draft.workflowSteps.length + 1;
    setDraft((prev) => ({
      ...prev,
      workflowSteps: [
        ...prev.workflowSteps,
        {
          id: `st-${Date.now()}`,
          order: nextOrder,
          name: `Step ${nextOrder} Approval`,
          description: 'Conditional approver stage',
          approverIds: ['maya'],
          fallbackApproverId: 'elena',
          slaHours: 24,
          condition: {
            match: 'any',
            rules: [{ field: 'amount', operator: 'gt', value: 1000 }],
          },
        },
      ],
    }));
  };

  const removeStep = (idx: number) => {
    if (draft.workflowSteps.length <= 1) return;
    setDraft((prev) => {
      const filtered = prev.workflowSteps
        .filter((_, i) => i !== idx)
        .map((st, i) => ({ ...st, order: i + 1 }));
      return { ...prev, workflowSteps: filtered };
    });
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.workflowSteps.length) return;
    setDraft((prev) => {
      const copy = [...prev.workflowSteps];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return { ...prev, workflowSteps: copy.map((s, i) => ({ ...s, order: i + 1 })) };
    });
  };

  const addRule = (stepIdx: number) => {
    const step = draft.workflowSteps[stepIdx];
    const current = step.condition ?? { match: 'any' as const, rules: [] };
    updateStep(stepIdx, {
      condition: {
        ...current,
        rules: [...current.rules, { field: 'amount', operator: 'gt', value: 1000 }],
      },
    });
  };

  const addDynamicOverride = (stepIdx: number) => {
    const step = draft.workflowSteps[stepIdx];
    const current = step.dynamicApproverRules ?? [];
    updateStep(stepIdx, {
      dynamicApproverRules: [
        ...current,
        {
          id: `dyn-${Date.now()}`,
          label: 'Finance → Arjun',
          condition: {
            match: 'all',
            rules: [{ field: 'department', operator: 'eq', value: 'Finance' }],
          },
          approverIds: ['arjun'],
        },
      ],
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (selectedCheckId === 'new') {
        const created = await api.createCheck(draft);
        onToast(`Created ${created.code}: ${created.title}`, 'success');
        await onMutated();
        setSelectedCheckId(created.id);
      } else {
        await api.updateCheck(selectedCheckId, draft);
        onToast(`Saved workflow & rules for ${draft.title}`, 'success');
        await onMutated();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeSavedCheck = checks.find((c) => c.id === selectedCheckId);

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Left Check Selector */}
      <div className="space-y-2.5 xl:col-span-3">
        <button
          type="button"
          onClick={() => selectCheck('new')}
          className={`flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2.5 text-xs font-semibold transition ${
            selectedCheckId === 'new'
              ? 'border-plum-600 bg-plum-50 text-plum-800'
              : 'border-[#CFC6D8] bg-white text-[#4A3D55] hover:border-plum-400'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          New Operational Check
        </button>

        {checks.map((c) => {
          const active = c.id === selectedCheckId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => selectCheck(c.id)}
              className={`w-full rounded-xl border p-3 text-left transition ${
                active
                  ? 'border-plum-400 bg-plum-50/70 ring-1 ring-plum-200'
                  : 'border-[#E6E0EC] bg-white hover:border-plum-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold text-plum-700">{c.code}</span>
                <span className="rounded bg-[#F1ECF5] px-1.5 py-0.5 text-[10px] font-medium text-[#5D4E6A]">
                  {c.workflowSteps.length} steps
                </span>
              </div>
              <h3 className="mt-1 text-xs font-semibold text-[#1D1622]">{c.title}</h3>
              <p className="mt-0.5 text-[11px] text-[#72647F]">
                {c.category} · {c.cadence}
              </p>
            </button>
          );
        })}
      </div>

      {/* Center Multi-Step Workflow Builder */}
      <div className="space-y-4 xl:col-span-5">
        <div className="rounded-2xl border border-[#E6E0EC] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAF3] pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#1D1622]">
                {selectedCheckId === 'new' ? 'Create Operational Check' : `Edit ${activeSavedCheck?.code}`}
              </h2>
              <p className="text-[11px] text-[#6B5D77]">
                Define multi-step approval stages with conditional & context-based approvers
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeSavedCheck ? (
                <button
                  type="button"
                  onClick={() => onOpenSubmit(activeSavedCheck)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6E3] px-2.5 py-1.5 text-xs font-semibold text-[#4A3D55] hover:bg-[#F5F2F8]"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Test Submit
                </button>
              ) : null}
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-lg bg-plum-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-plum-800 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving…' : 'Save Check'}
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#4C3E58]">Check Name</label>
              <input
                value={draft.title}
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                className="w-full rounded-lg border border-[#DDD6E3] px-2.5 py-1.5 text-xs outline-none focus:border-plum-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#4C3E58]">Category</label>
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, category: e.target.value as CheckCategory }))
                  }
                  className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1.5 text-xs"
                >
                  <option>Vendor Management</option>
                  <option>Access & Security</option>
                  <option>Policy & Acknowledgements</option>
                  <option>Finance & Receipts</option>
                  <option>Recurring Ops</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#4C3E58]">Cadence</label>
                <select
                  value={draft.cadence}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cadence: e.target.value as OperationalCheck['cadence'],
                    }))
                  }
                  className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1.5 text-xs"
                >
                  <option>Weekly</option>
                  <option>Monthly</option>
                  <option>Quarterly</option>
                  <option>One-time</option>
                  <option>Event-driven</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Workflow Steps Editor */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
              <GitBranch className="h-3.5 w-3.5" />
              Review Stages ({draft.workflowSteps.length})
            </h3>
            <button
              type="button"
              onClick={addStep}
              className="inline-flex items-center gap-1 rounded-lg border border-plum-300 bg-plum-50 px-2.5 py-1 text-[11px] font-semibold text-plum-800 hover:bg-plum-100"
            >
              <Plus className="h-3 w-3" /> Add Stage
            </button>
          </div>

          {draft.workflowSteps.map((step, sIdx) => (
            <div key={step.id} className="space-y-2.5 rounded-2xl border border-[#E6E0EC] bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-1 items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-700 text-[11px] font-bold text-white">
                    {step.order}
                  </span>
                  <input
                    value={step.name}
                    onChange={(e) => updateStep(sIdx, { name: e.target.value })}
                    className="w-full rounded-lg border border-[#E2DBE9] px-2 py-1 text-xs font-semibold outline-none focus:border-plum-500"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveStep(sIdx, -1)}
                    className="rounded p-1 text-[#7D6E89] hover:bg-[#F3EFF7]"
                    title="Move up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveStep(sIdx, 1)}
                    className="rounded p-1 text-[#7D6E89] hover:bg-[#F3EFF7]"
                    title="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStep(sIdx)}
                    className="rounded p-1 text-[#7D6E89] hover:bg-rose-50 hover:text-rose-600"
                    title="Remove stage"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-semibold text-[#64576F]">
                    Default Approver
                  </label>
                  <select
                    value={step.approverIds[0] ?? ''}
                    onChange={(e) => updateStep(sIdx, { approverIds: [e.target.value] })}
                    className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1 text-xs"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.department})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-semibold text-[#64576F]">
                    SoD Fallback Reviewer
                  </label>
                  <select
                    value={step.fallbackApproverId ?? ''}
                    onChange={(e) =>
                      updateStep(sIdx, { fallbackApproverId: e.target.value || undefined })
                    }
                    className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1 text-xs"
                  >
                    <option value="">Auto-pick</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Activation Condition Rules */}
              <div className="rounded-xl bg-[#FBF9FC] p-2.5 ring-1 ring-[#ECE6F1]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#6B5D77]">
                    Run stage when
                  </span>
                  <div className="flex items-center gap-1.5">
                    {step.condition && step.condition.rules.length > 0 ? (
                      <select
                        value={step.condition.match}
                        onChange={(e) =>
                          updateStep(sIdx, {
                            condition: {
                              ...step.condition!,
                              match: e.target.value as 'all' | 'any',
                            },
                          })
                        }
                        className="rounded border border-[#DDD6E3] bg-white px-1.5 py-0.5 text-[10px] font-semibold"
                      >
                        <option value="any">ANY rule</option>
                        <option value="all">ALL rules</option>
                      </select>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => addRule(sIdx)}
                      className="rounded border border-[#DDD6E3] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-plum-700 hover:bg-plum-50"
                    >
                      + Rule
                    </button>
                  </div>
                </div>

                {!step.condition || step.condition.rules.length === 0 ? (
                  <p className="mt-1 text-[11px] text-[#7D6E89]">Always runs for every submission.</p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {step.condition.rules.map((rule, rIdx) => (
                      <div key={rIdx} className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={rule.field}
                          onChange={(e) => {
                            const rules = [...step.condition!.rules];
                            rules[rIdx] = {
                              ...rule,
                              field: e.target.value as RuleCondition['field'],
                            };
                            updateStep(sIdx, { condition: { ...step.condition!, rules } });
                          }}
                          className="rounded border border-[#DDD6E3] bg-white px-1.5 py-1 text-[11px]"
                        >
                          {FIELD_OPTIONS.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={rule.operator}
                          onChange={(e) => {
                            const rules = [...step.condition!.rules];
                            rules[rIdx] = { ...rule, operator: e.target.value as RuleOperator };
                            updateStep(sIdx, { condition: { ...step.condition!, rules } });
                          }}
                          className="rounded border border-[#DDD6E3] bg-white px-1.5 py-1 text-[11px]"
                        >
                          {OPERATOR_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <input
                          value={Array.isArray(rule.value) ? rule.value.join(', ') : String(rule.value)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            let parsedVal: RuleCondition['value'] = raw;
                            if (rule.operator === 'in') {
                              parsedVal = raw.split(',').map((s) => s.trim()).filter(Boolean);
                            } else if (raw === 'true') {
                              parsedVal = true;
                            } else if (raw === 'false') {
                              parsedVal = false;
                            } else if (rule.field === 'amount' || rule.field === 'riskScore') {
                              parsedVal = Number(raw) || 0;
                            }
                            const rules = [...step.condition!.rules];
                            rules[rIdx] = { ...rule, value: parsedVal };
                            updateStep(sIdx, { condition: { ...step.condition!, rules } });
                          }}
                          className="w-24 flex-1 rounded border border-[#DDD6E3] bg-white px-1.5 py-1 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const rules = step.condition!.rules.filter((_, i) => i !== rIdx);
                            updateStep(sIdx, {
                              condition: rules.length ? { ...step.condition!, rules } : undefined,
                            });
                          }}
                          className="text-[#8E809B] hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Dynamic Approver Overrides */}
              <div className="flex items-center justify-between pt-0.5 text-[11px]">
                <span className="font-medium text-[#665872]">
                  Context overrides: {step.dynamicApproverRules?.length ?? 0}
                </span>
                <button
                  type="button"
                  onClick={() => addDynamicOverride(sIdx)}
                  className="text-[11px] font-semibold text-indigo-700 hover:underline"
                >
                  + Override approver by dept/context
                </button>
              </div>
              {step.dynamicApproverRules?.map((dr, dIdx) => (
                <div
                  key={dr.id}
                  className="flex flex-wrap items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/50 px-2 py-1.5 text-[11px]"
                >
                  <span className="font-medium text-indigo-800">If dept =</span>
                  <select
                    value={String(dr.condition.rules[0]?.value ?? 'Finance')}
                    onChange={(e) => {
                      const next = [...(step.dynamicApproverRules ?? [])];
                      const targetName =
                        users.find((u) => u.id === dr.approverIds[0])?.name.split(' ')[0] ?? '';
                      next[dIdx] = {
                        ...dr,
                        label: `${e.target.value} department → ${targetName}`,
                        condition: {
                          match: 'all',
                          rules: [{ field: 'department', operator: 'eq', value: e.target.value }],
                        },
                      };
                      updateStep(sIdx, { dynamicApproverRules: next });
                    }}
                    className="rounded border border-indigo-200 bg-white px-1.5 py-0.5"
                  >
                    {['Engineering', 'Finance', 'Security', 'Operations', 'People', 'Product'].map(
                      (d) => (
                        <option key={d}>{d}</option>
                      )
                    )}
                  </select>
                  <span className="text-indigo-800">→</span>
                  <select
                    value={dr.approverIds[0] ?? ''}
                    onChange={(e) => {
                      const next = [...(step.dynamicApproverRules ?? [])];
                      const uName =
                        users.find((u) => u.id === e.target.value)?.name.split(' ')[0] ?? '';
                      next[dIdx] = {
                        ...dr,
                        label: `${dr.condition.rules[0]?.value ?? ''} department → ${uName}`,
                        approverIds: [e.target.value],
                      };
                      updateStep(sIdx, { dynamicApproverRules: next });
                    }}
                    className="rounded border border-indigo-200 bg-white px-1.5 py-0.5"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      updateStep(sIdx, {
                        dynamicApproverRules: step.dynamicApproverRules?.filter((_, i) => i !== dIdx),
                      })
                    }
                    className="ml-auto text-indigo-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Right Live Rule Simulator (Hero for Problem #2!) */}
      <div className="xl:col-span-4">
        <div className="sticky top-20 space-y-3 rounded-2xl border border-plum-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 border-b border-[#EFEAF3] pb-3">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-plum-100 text-plum-800">
              <Play className="h-3.5 w-3.5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[#1D1622]">Live Routing Simulator</h3>
              <p className="text-[11px] text-[#6B5D77]">
                Test context inputs to preview active stages & SoD rerouting
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#5E4F6A]">
                Submitter
              </label>
              <select
                value={simScenario.submitterId}
                onChange={(e) => {
                  const u = users.find((x) => x.id === e.target.value);
                  setSimScenario((p) => ({
                    ...p,
                    submitterId: e.target.value,
                    department: u?.department ?? p.department,
                  }));
                }}
                className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#5E4F6A]">
                Department
              </label>
              <select
                value={simScenario.department}
                onChange={(e) =>
                  setSimScenario((p) => ({ ...p, department: e.target.value as Department }))
                }
                className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1"
              >
                {['Engineering', 'Finance', 'Security', 'Operations', 'People', 'Product'].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#5E4F6A]">
                Amount ($)
              </label>
              <input
                type="number"
                value={simScenario.amount}
                onChange={(e) =>
                  setSimScenario((p) => ({ ...p, amount: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-lg border border-[#DDD6E3] px-2 py-1 font-mono"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#5E4F6A]">
                Vendor Tier
              </label>
              <select
                value={simScenario.vendorTier}
                onChange={(e) =>
                  setSimScenario((p) => ({
                    ...p,
                    vendorTier: e.target.value as 'standard' | 'preferred' | 'critical',
                  }))
                }
                className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2 py-1"
              >
                <option value="standard">standard</option>
                <option value="preferred">preferred</option>
                <option value="critical">critical</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#5E4F6A]">
                Risk Level (Pre-screen score: {simScenario.riskScore})
              </label>
              <div className="flex gap-1">
                {(['low', 'medium', 'high', 'critical'] as RiskLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      setSimScenario((p) => ({
                        ...p,
                        riskLevel: lvl,
                        riskScore: lvl === 'low' ? 14 : lvl === 'medium' ? 32 : lvl === 'high' ? 60 : 84,
                      }))
                    }
                    className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-semibold capitalize ${
                      simScenario.riskLevel === lvl
                        ? 'border-plum-700 bg-plum-700 text-white'
                        : 'border-[#DDD6E3] bg-white text-[#564862]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-[#4C3E58]">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={simScenario.containsPii}
                onChange={(e) => setSimScenario((p) => ({ ...p, containsPii: e.target.checked }))}
                className="accent-plum-700"
              />
              Contains PII
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={simScenario.hasWarnings}
                onChange={(e) => setSimScenario((p) => ({ ...p, hasWarnings: e.target.checked }))}
                className="accent-plum-700"
              />
              Warnings
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={simScenario.isOverdue}
                onChange={(e) => setSimScenario((p) => ({ ...p, isOverdue: e.target.checked }))}
                className="accent-plum-700"
              />
              Overdue
            </label>
          </div>

          <div className="border-t border-[#EFEAF3] pt-3">
            {simResult ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-full bg-plum-100 px-2 py-0.5 font-semibold text-plum-800">
                    {simResult.activeCount} active
                  </span>
                  <span className="rounded-full bg-[#EFEAF3] px-2 py-0.5 font-medium text-[#6B5D77]">
                    {simResult.skippedCount} skipped
                  </span>
                  {simResult.sodTriggered ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                      SoD Rerouted!
                    </span>
                  ) : null}
                </div>
                <WorkflowStepper steps={simResult.steps} users={users} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
