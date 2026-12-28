import type {
  ConditionGroup,
  ResolvedStep,
  RoutingEvaluationInput,
  RuleCondition,
  User,
  WorkflowStep,
} from '../types.js';

function getFieldValue(
  input: RoutingEvaluationInput,
  field: RuleCondition['field']
): string | number | boolean | string[] | undefined {
  switch (field) {
    case 'riskLevel':
      return input.riskLevel;
    case 'riskScore':
      return input.riskScore;
    case 'amount':
      return input.amount ?? 0;
    case 'vendorTier':
      return input.vendorTier ?? 'standard';
    case 'department':
      return input.department;
    case 'evidenceType':
      return input.evidenceTypes;
    case 'hasWarnings':
      return input.hasWarnings;
    case 'containsPii':
      return input.containsPii;
    case 'isOverdue':
      return input.isOverdue;
    default:
      return undefined;
  }
}

export function describeCondition(cond: RuleCondition): string {
  const labels: Record<RuleCondition['field'], string> = {
    riskLevel: 'Risk level',
    riskScore: 'Risk score',
    amount: 'Amount',
    vendorTier: 'Vendor tier',
    department: 'Department',
    evidenceType: 'Evidence type',
    hasWarnings: 'Has warnings',
    containsPii: 'Contains PII',
    isOverdue: 'Is overdue',
  };
  const ops: Record<RuleCondition['operator'], string> = {
    eq: '=',
    neq: '≠',
    gt: '>',
    gte: '≥',
    lt: '<',
    lte: '≤',
    in: 'in',
    contains: 'contains',
  };
  const val = Array.isArray(cond.value)
    ? cond.value.join(', ')
    : cond.field === 'amount' && typeof cond.value === 'number'
      ? `$${cond.value.toLocaleString()}`
      : String(cond.value);
  return `${labels[cond.field]} ${ops[cond.operator]} ${val}`;
}

export function describeConditionGroup(group?: ConditionGroup): string {
  if (!group || group.rules.length === 0) return 'Always runs';
  const joiner = group.match === 'all' ? ' AND ' : ' OR ';
  return group.rules.map(describeCondition).join(joiner);
}

export function evaluateCondition(
  cond: RuleCondition,
  input: RoutingEvaluationInput
): boolean {
  const actual = getFieldValue(input, cond.field);
  const expected = cond.value;

  if (actual === undefined) return false;

  // Special handling for array field (evidenceTypes)
  if (Array.isArray(actual)) {
    if (cond.operator === 'eq' || cond.operator === 'contains') {
      return actual.includes(String(expected));
    }
    if (cond.operator === 'neq') {
      return !actual.includes(String(expected));
    }
    if (cond.operator === 'in' && Array.isArray(expected)) {
      return expected.some((v) => actual.includes(String(v)));
    }
    return false;
  }

  switch (cond.operator) {
    case 'eq':
      return String(actual).toLowerCase() === String(expected).toLowerCase();
    case 'neq':
      return String(actual).toLowerCase() !== String(expected).toLowerCase();
    case 'gt':
      return Number(actual) > Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'in':
      if (Array.isArray(expected)) {
        return expected.map((x) => String(x).toLowerCase()).includes(String(actual).toLowerCase());
      }
      return String(expected)
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .includes(String(actual).toLowerCase());
    case 'contains':
      return String(actual).toLowerCase().includes(String(expected).toLowerCase());
    default:
      return false;
  }
}

export function evaluateConditionGroup(
  group: ConditionGroup | undefined,
  input: RoutingEvaluationInput
): { matched: boolean; reason: string } {
  if (!group || group.rules.length === 0) {
    return { matched: true, reason: 'Default stage (always required)' };
  }

  const evaluations = group.rules.map((rule) => ({
    rule,
    ok: evaluateCondition(rule, input),
    text: describeCondition(rule),
  }));

  const matched =
    group.match === 'all'
      ? evaluations.every((e) => e.ok)
      : evaluations.some((e) => e.ok);

  if (matched) {
    const passed = evaluations.filter((e) => e.ok).map((e) => e.text);
    return {
      matched: true,
      reason: `Matched: ${passed.join(group.match === 'all' ? ' & ' : ' or ')}`,
    };
  }

  const failed = evaluations.filter((e) => !e.ok).map((e) => e.text);
  return {
    matched: false,
    reason: `Skipped (not met: ${failed.join(', ')})`,
  };
}

/**
 * Pure multi-step conditional routing engine.
 * Computes active vs skipped stages, resolves dynamic context-based approvers,
 * and enforces Separation of Duties (a submitter can never approve their own submission).
 */
export function resolveWorkflowSteps(
  workflowSteps: WorkflowStep[],
  input: RoutingEvaluationInput,
  users: User[],
  existingSteps?: ResolvedStep[]
): ResolvedStep[] {
  const userMap = new Map(users.map((u) => [u.id, u]));
  const sorted = [...workflowSteps].sort((a, b) => a.order - b.order);
  const existingMap = new Map((existingSteps ?? []).map((s) => [s.stepId, s]));

  let firstActiveAssigned = false;

  return sorted.map((step) => {
    const prev = existingMap.get(step.id);
    const { matched, reason } = evaluateConditionGroup(step.condition, input);

    // 1. Determine base approvers (checking dynamic context overrides first)
    let targetApproverIds = [...step.approverIds];
    let dynamicRuleMatched: string | undefined;

    if (matched && step.dynamicApproverRules?.length) {
      for (const dynRule of step.dynamicApproverRules) {
        const res = evaluateConditionGroup(dynRule.condition, input);
        if (res.matched && dynRule.approverIds.length > 0) {
          targetApproverIds = [...dynRule.approverIds];
          dynamicRuleMatched = dynRule.label;
          break;
        }
      }
    }

    const originalApproverIds = [...targetApproverIds];

    // 2. Enforce Separation of Duties: submitter cannot approve their own submission
    let sodRerouted = false;
    let sodNote: string | undefined;

    if (matched && targetApproverIds.includes(input.submitterId)) {
      const submitter = userMap.get(input.submitterId);
      const filtered = targetApproverIds.filter((id) => id !== input.submitterId);

      if (filtered.length > 0) {
        targetApproverIds = filtered;
        sodRerouted = true;
        sodNote = `Removed submitter (${submitter?.name ?? input.submitterId}) to preserve separation of duties.`;
      } else {
        // Need a fallback approver
        const fallbackCandidates = [
          step.fallbackApproverId,
          submitter?.backupReviewerId,
          users.find((u) => u.id !== input.submitterId && u.isCheckOwner)?.id,
          users.find((u) => u.id !== input.submitterId)?.id,
        ].filter((id): id is string => Boolean(id) && id !== input.submitterId);

        const fallbackId = fallbackCandidates[0];
        if (fallbackId) {
          targetApproverIds = [fallbackId];
          sodRerouted = true;
          const fallbackUser = userMap.get(fallbackId);
          sodNote = `Auto-rerouted from ${submitter?.name ?? input.submitterId} to ${fallbackUser?.name ?? fallbackId} (Separation of Duties: submitter cannot review own submission).`;
        }
      }
    }

    // 3. Preserve historical decision state if already resolved in prior step
    let status: ResolvedStep['status'];
    if (!matched) {
      status = 'skipped';
    } else if (prev && prev.active && ['approved', 'flagged', 'changes_requested'].includes(prev.status)) {
      status = prev.status;
      firstActiveAssigned = true;
    } else if (!firstActiveAssigned) {
      status = 'pending';
      firstActiveAssigned = true;
    } else {
      status = 'waiting';
    }

    return {
      stepId: step.id,
      order: step.order,
      name: step.name,
      description: step.description,
      active: matched,
      reason,
      approverIds: matched ? targetApproverIds : originalApproverIds,
      originalApproverIds,
      sodRerouted,
      sodNote,
      dynamicRuleMatched,
      status,
      slaHours: step.slaHours,
      decidedById: prev?.decidedById,
      decidedAt: prev?.decidedAt,
      comment: prev?.comment,
    };
  });
}

export function getNextPendingStepOrder(steps: ResolvedStep[]): number | null {
  const pending = steps.find((s) => s.active && s.status === 'pending');
  return pending ? pending.order : null;
}
