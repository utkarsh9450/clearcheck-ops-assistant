import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runPreScreen } from '../preScreenEngine.js';
import { getNextPendingStepOrder, resolveWorkflowSteps } from '../routingEngine.js';
import type { OperationalCheck, User, WorkflowStep } from '../../types.js';

const testUsers: User[] = [
  {
    id: 'priya',
    name: 'Priya Nair',
    email: 'priya@test.local',
    title: 'Engineering Manager',
    department: 'Engineering',
    avatarInitials: 'PN',
    avatarColor: '#6D2853',
    isCheckOwner: true,
    backupReviewerId: 'elena',
  },
  {
    id: 'arjun',
    name: 'Arjun Mehta',
    email: 'arjun@test.local',
    title: 'Finance Lead',
    department: 'Finance',
    avatarInitials: 'AM',
    avatarColor: '#1E5E63',
    isCheckOwner: true,
    backupReviewerId: 'maya',
  },
  {
    id: 'maya',
    name: 'Maya Lin',
    email: 'maya@test.local',
    title: 'Security Lead',
    department: 'Security',
    avatarInitials: 'ML',
    avatarColor: '#3B3486',
    isCheckOwner: true,
    backupReviewerId: 'elena',
  },
  {
    id: 'elena',
    name: 'Elena Ortiz',
    email: 'elena@test.local',
    title: 'Operations Manager',
    department: 'Operations',
    avatarInitials: 'EO',
    avatarColor: '#8B4513',
    isCheckOwner: true,
    backupReviewerId: 'priya',
  },
];

const vendorWorkflow: WorkflowStep[] = [
  {
    id: 's1',
    order: 1,
    name: 'Ops Triage',
    description: 'Always runs',
    approverIds: ['elena'],
    fallbackApproverId: 'priya',
  },
  {
    id: 's2',
    order: 2,
    name: 'Finance Approval',
    description: 'Over $1,000',
    approverIds: ['arjun'],
    fallbackApproverId: 'maya',
    condition: {
      match: 'any',
      rules: [
        { field: 'amount', operator: 'gt', value: 1000 },
        { field: 'vendorTier', operator: 'eq', value: 'critical' },
      ],
    },
  },
  {
    id: 's3',
    order: 3,
    name: 'Security Escalation',
    description: 'High risk or PII',
    approverIds: ['maya'],
    fallbackApproverId: 'elena',
    condition: {
      match: 'any',
      rules: [
        { field: 'riskLevel', operator: 'in', value: ['high', 'critical'] },
        { field: 'containsPii', operator: 'eq', value: true },
      ],
    },
  },
];

describe('Multi-Step Conditional Routing Engine', () => {
  it('skips conditional steps for low-risk small purchases', () => {
    const steps = resolveWorkflowSteps(
      vendorWorkflow,
      {
        department: 'Operations',
        amount: 450,
        vendorTier: 'standard',
        riskLevel: 'low',
        riskScore: 12,
        evidenceTypes: ['receipt'],
        hasWarnings: false,
        containsPii: false,
        isOverdue: false,
        submitterId: 'priya',
      },
      testUsers
    );

    assert.equal(steps[0].active, true);
    assert.equal(steps[0].status, 'pending');
    assert.equal(steps[1].active, false);
    assert.equal(steps[1].status, 'skipped');
    assert.equal(steps[2].active, false);
    assert.equal(steps[2].status, 'skipped');
    assert.equal(getNextPendingStepOrder(steps), 1);
  });

  it('activates all steps for high-value PII vendor submissions', () => {
    const steps = resolveWorkflowSteps(
      vendorWorkflow,
      {
        department: 'Engineering',
        amount: 14500,
        vendorTier: 'critical',
        riskLevel: 'high',
        riskScore: 68,
        evidenceTypes: ['document', 'receipt'],
        hasWarnings: true,
        containsPii: true,
        isOverdue: false,
        submitterId: 'priya',
      },
      testUsers
    );

    assert.equal(steps.filter((s) => s.active).length, 3);
    assert.equal(steps[0].status, 'pending');
    assert.equal(steps[1].status, 'waiting');
    assert.equal(steps[2].status, 'waiting');
  });

  it('applies dynamic approver overrides based on department context', () => {
    const deptWorkflow: WorkflowStep[] = [
      {
        id: 'd1',
        order: 1,
        name: 'Dept Lead',
        description: 'Context override',
        approverIds: ['priya'],
        fallbackApproverId: 'elena',
        dynamicApproverRules: [
          {
            id: 'fin',
            label: 'Finance -> Arjun',
            condition: {
              match: 'all',
              rules: [{ field: 'department', operator: 'eq', value: 'Finance' }],
            },
            approverIds: ['arjun'],
          },
        ],
      },
    ];

    const steps = resolveWorkflowSteps(
      deptWorkflow,
      {
        department: 'Finance',
        riskLevel: 'low',
        riskScore: 10,
        evidenceTypes: ['audit_log'],
        hasWarnings: false,
        containsPii: false,
        isOverdue: false,
        submitterId: 'priya',
      },
      testUsers
    );

    assert.deepEqual(steps[0].approverIds, ['arjun']);
    assert.equal(steps[0].dynamicRuleMatched, 'Finance -> Arjun');
  });

  it('enforces Separation of Duties by rerouting self-reviews to fallback approver', () => {
    const steps = resolveWorkflowSteps(
      vendorWorkflow,
      {
        department: 'Operations',
        amount: 200,
        vendorTier: 'standard',
        riskLevel: 'low',
        riskScore: 10,
        evidenceTypes: ['receipt'],
        hasWarnings: false,
        containsPii: false,
        isOverdue: false,
        submitterId: 'elena', // Elena is default approver for step 1!
      },
      testUsers
    );

    assert.equal(steps[0].sodRerouted, true);
    assert.deepEqual(steps[0].approverIds, ['priya']);
    assert.match(steps[0].sodNote ?? '', /Separation of Duties/i);
  });
});

describe('Evidence Pre-Screening Engine', () => {
  const sampleCheck: OperationalCheck = {
    id: 'chk-test',
    code: 'CHK-99',
    title: 'Access Audit',
    description: 'Audit log check',
    category: 'Access & Security',
    cadence: 'Quarterly',
    ownerId: 'maya',
    evidenceTypes: ['audit_log', 'screenshot'],
    requiredFields: [{ key: 'systemName', label: 'System Name', type: 'text', required: true }],
    assignedSubmitterIds: ['priya'],
    dueDays: 7,
    status: 'active',
    cannedTemplates: [],
    workflowSteps: vendorWorkflow,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  it('recommends approve for complete, clean, on-time evidence', () => {
    const now = new Date();
    const due = new Date(now.getTime() + 86_400_000 * 3).toISOString();
    const res = runPreScreen({
      check: sampleCheck,
      context: { department: 'Engineering', systemName: 'AWS IAM' },
      evidenceFiles: [
        {
          id: 'e1',
          filename: 'iam.log',
          fileType: 'audit_log',
          mimeType: 'text/plain',
          sizeBytes: 120,
          url: '/uploads/iam.log',
          sha256: 'hash-clean-1',
          uploadedAt: now.toISOString(),
          textPreview: '2026-12-20T09:00:00Z [INFO] user=priya status=OK mfa=verified',
        },
        {
          id: 'e2',
          filename: 'roster.svg',
          fileType: 'screenshot',
          mimeType: 'image/svg+xml',
          sizeBytes: 400,
          url: '/uploads/roster.svg',
          sha256: 'hash-clean-2',
          uploadedAt: now.toISOString(),
        },
      ],
      dueDate: due,
      submittedAt: now.toISOString(),
      existingFileHashes: ['hash-other'],
    });

    assert.equal(res.riskLevel, 'low');
    assert.equal(res.completenessScore, 100);
    assert.equal(res.suggestedAction, 'approve');
  });

  it('flags critical risk when audit log contains MFA_BYPASS and duplicate hash', () => {
    const now = new Date();
    const res = runPreScreen({
      check: sampleCheck,
      context: { department: 'Engineering', systemName: 'AWS IAM' },
      evidenceFiles: [
        {
          id: 'e1',
          filename: 'iam-risky.log',
          fileType: 'audit_log',
          mimeType: 'text/plain',
          sizeBytes: 220,
          url: '/uploads/iam-risky.log',
          sha256: 'dup-hash-123',
          uploadedAt: now.toISOString(),
          textPreview: '2026-12-20T09:00:00Z [WARN] action=MFA_BYPASS admin role granted',
        },
      ],
      dueDate: new Date(now.getTime() + 86_400_000).toISOString(),
      submittedAt: now.toISOString(),
      existingFileHashes: ['dup-hash-123'],
    });

    assert.equal(res.suggestedAction, 'flag');
    assert.ok(res.riskScore >= 70);
    assert.ok(res.autoDetectedTags.includes('duplicate-evidence'));
    assert.ok(res.autoDetectedTags.includes('log-anomaly'));
  });
});
