import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { z } from 'zod';
import {
  UPLOADS_DIR,
  addReviewHistoryEvent,
  getCheckById,
  getDb,
  getFollowUpById,
  getSubmissionById,
  getUserById,
  listChecks,
  listFollowUps,
  listSubmissions,
  listUsers,
  nextCode,
  resetDatabase,
  saveCheck,
  saveFollowUp,
  saveSubmission,
} from './db/database.js';
import { runPreScreen } from './engine/preScreenEngine.js';
import { getNextPendingStepOrder, resolveWorkflowSteps } from './engine/routingEngine.js';
import type {
  EvidenceFile,
  FollowUp,
  OperationalCheck,
  Submission,
  SubmissionContext,
} from './types.js';

const app = express();
const PORT = Number(process.env.PORT ?? 3001);

app.use(cors());
app.use(express.json({ limit: '12mb' }));

// Initialize DB & sample evidence files immediately on boot
getDb();

// Serve uploaded & sample evidence files safely
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    setHeaders(res, filePath) {
      if (filePath.endsWith('.svg')) {
        res.setHeader('Content-Type', 'image/svg+xml');
      } else if (filePath.endsWith('.log') || filePath.endsWith('.txt')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function getPreviousApprovedForCheck(checkId: string, excludeSubId?: string) {
  const approved = listSubmissions()
    .filter((s) => s.checkId === checkId && s.status === 'approved' && s.id !== excludeSubId)
    .sort((a, b) => (b.submittedAt ?? b.updatedAt).localeCompare(a.submittedAt ?? a.updatedAt))[0];

  if (!approved) return null;
  return {
    cycleLabel: approved.cycleLabel,
    amount: typeof approved.context.amount === 'number' ? approved.context.amount : undefined,
    fileCount: approved.evidenceFiles.length,
    riskScore: approved.preScreen.riskScore,
    summary: approved.summary,
  };
}

function getOtherFileHashes(excludeSubId?: string): string[] {
  const hashes: string[] = [];
  for (const s of listSubmissions()) {
    if (s.id === excludeSubId) continue;
    for (const f of s.evidenceFiles) {
      if (f.sha256) hashes.push(f.sha256);
    }
  }
  return hashes;
}

// --- Health & Meta ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'clearcheck-api', timestamp: new Date().toISOString() });
});

app.post('/api/admin/reset', (_req, res) => {
  resetDatabase();
  res.json({ ok: true, message: 'Demo database reset to initial state.' });
});

// --- Users ---
app.get('/api/users', (_req, res) => {
  res.json(listUsers());
});

// --- Bootstrap / Unified Workspace Summary ---
app.get('/api/workspace', (req, res) => {
  const userId = String(req.query.userId ?? 'priya');
  const users = listUsers();
  const checks = listChecks();
  const submissions = listSubmissions();
  const followUps = listFollowUps();

  const currentUser = users.find((u) => u.id === userId) ?? users[0];

  const myReviewQueue = submissions.filter((s) => {
    if (s.status !== 'in_review' || s.submitterId === currentUser.id) return false;
    const activeStep = s.resolvedSteps.find((st) => st.active && st.status === 'pending');
    return activeStep ? activeStep.approverIds.includes(currentUser.id) : false;
  });

  const mySubmitTasks = submissions.filter(
    (s) =>
      s.submitterId === currentUser.id &&
      ['pending_submission', 'overdue', 'changes_requested'].includes(s.status)
  );

  const myFollowUps = followUps.filter(
    (f) => f.assigneeId === currentUser.id && !['resolved', 'dismissed'].includes(f.status)
  );

  const openRisks = submissions.filter(
    (s) => s.status === 'flagged' || (s.status === 'in_review' && ['high', 'critical'].includes(s.preScreen.riskLevel))
  );

  const estimatedMinutesSaved = Math.round(
    submissions
      .filter((s) => s.submittedAt !== null)
      .reduce((acc, s) => acc + Math.max(0, s.preScreen.baselineReviewSeconds - s.preScreen.estimatedReviewSeconds), 0) /
      60
  );

  res.json({
    currentUser,
    stats: {
      reviewQueueCount: myReviewQueue.length,
      submitTasksCount: mySubmitTasks.length,
      myOpenFollowUpsCount: myFollowUps.length,
      totalOpenFollowUpsCount: followUps.filter((f) => !['resolved', 'dismissed'].includes(f.status)).length,
      flaggedAndRiskyCount: openRisks.length,
      overdueCount: submissions.filter((s) => s.status === 'overdue').length,
      estimatedMinutesSaved,
    },
    users,
    checks,
    submissions,
    followUps,
  });
});

// --- Checks & Multi-Step Workflow Builder ---
app.get('/api/checks', (_req, res) => {
  res.json(listChecks());
});

const RuleConditionSchema = z.object({
  field: z.enum([
    'riskLevel',
    'riskScore',
    'amount',
    'vendorTier',
    'department',
    'evidenceType',
    'hasWarnings',
    'containsPii',
    'isOverdue',
  ]),
  operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains']),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
});

const ConditionGroupSchema = z.object({
  match: z.enum(['all', 'any']),
  rules: z.array(RuleConditionSchema),
});

const WorkflowStepSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string().default(''),
  approverIds: z.array(z.string()).min(1),
  fallbackApproverId: z.string().optional(),
  condition: ConditionGroupSchema.optional(),
  dynamicApproverRules: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        condition: ConditionGroupSchema,
        approverIds: z.array(z.string()).min(1),
      })
    )
    .optional(),
  slaHours: z.number().positive().optional(),
});

const CheckInputSchema = z.object({
  title: z.string().min(2),
  description: z.string().default(''),
  category: z.enum([
    'Access & Security',
    'Vendor Management',
    'Policy & Acknowledgements',
    'Finance & Receipts',
    'Recurring Ops',
  ]),
  cadence: z.enum(['Weekly', 'Monthly', 'Quarterly', 'One-time', 'Event-driven']),
  ownerId: z.string().min(1),
  evidenceTypes: z.array(z.enum(['screenshot', 'audit_log', 'receipt', 'document', 'acknowledgement'])).min(1),
  requiredFields: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        type: z.enum(['text', 'number', 'date', 'select', 'boolean']),
        required: z.boolean(),
        options: z.array(z.string()).optional(),
        placeholder: z.string().optional(),
      })
    )
    .default([]),
  assignedSubmitterIds: z.array(z.string()).default([]),
  dueDays: z.number().int().positive().default(7),
  status: z.enum(['active', 'draft', 'paused']).default('active'),
  cannedTemplates: z.array(z.string()).default([]),
  workflowSteps: z.array(WorkflowStepSchema).min(1),
});

app.post('/api/checks', (req, res) => {
  const parsed = CheckInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid check payload', details: parsed.error.flatten() });
    return;
  }
  const now = new Date().toISOString();
  const check: OperationalCheck = {
    id: id('chk'),
    code: nextCode('checks', 'CHK', 1),
    ...parsed.data,
    createdAt: now,
    updatedAt: now,
  };
  saveCheck(check);
  res.status(201).json(check);
});

app.put('/api/checks/:checkId', (req, res) => {
  const existing = getCheckById(req.params.checkId);
  if (!existing) {
    res.status(404).json({ error: 'Check not found' });
    return;
  }
  const parsed = CheckInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid check payload', details: parsed.error.flatten() });
    return;
  }
  const updated: OperationalCheck = {
    ...existing,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  saveCheck(updated);

  // Re-resolve routing steps for in-review submissions so updated workflow rules take effect previewably
  const users = listUsers();
  for (const sub of listSubmissions()) {
    if (sub.checkId === updated.id && ['in_review', 'pending_submission'].includes(sub.status)) {
      const resolved = resolveWorkflowSteps(
        updated.workflowSteps,
        {
          department: sub.context.department,
          amount: typeof sub.context.amount === 'number' ? sub.context.amount : undefined,
          vendorTier: sub.context.vendorTier,
          riskLevel: sub.preScreen.riskLevel,
          riskScore: sub.preScreen.riskScore,
          evidenceTypes: sub.evidenceFiles.map((f) => f.fileType),
          hasWarnings: sub.preScreen.findings.some((f) => f.severity === 'warning' || f.severity === 'critical'),
          containsPii: Boolean(sub.context.containsPii),
          isOverdue: sub.status === 'overdue',
          submitterId: sub.submitterId,
        },
        users,
        sub.resolvedSteps
      );
      sub.resolvedSteps = resolved;
      sub.currentStepOrder = sub.status === 'in_review' ? getNextPendingStepOrder(resolved) : null;
      sub.updatedAt = new Date().toISOString();
      saveSubmission(sub);
    }
  }

  res.json(updated);
});

// Live Routing Rule Simulator for Check Owners!
app.post('/api/checks/simulate-routing', (req, res) => {
  const schema = z.object({
    workflowSteps: z.array(WorkflowStepSchema).min(1),
    scenario: z.object({
      department: z.enum(['Engineering', 'Finance', 'Security', 'Operations', 'People', 'Product']),
      amount: z.number().optional(),
      vendorTier: z.enum(['standard', 'preferred', 'critical']).optional(),
      riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
      riskScore: z.number().min(0).max(100),
      evidenceTypes: z.array(z.enum(['screenshot', 'audit_log', 'receipt', 'document', 'acknowledgement'])).default(['document']),
      hasWarnings: z.boolean().default(false),
      containsPii: z.boolean().default(false),
      isOverdue: z.boolean().default(false),
      submitterId: z.string(),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulation payload', details: parsed.error.flatten() });
    return;
  }
  const resolved = resolveWorkflowSteps(parsed.data.workflowSteps, parsed.data.scenario, listUsers());
  res.json({
    activeCount: resolved.filter((s) => s.active).length,
    skippedCount: resolved.filter((s) => !s.active).length,
    sodTriggered: resolved.some((s) => s.sodRerouted),
    steps: resolved,
  });
});

// --- Submissions & Evidence Upload ---
app.get('/api/submissions', (_req, res) => {
  res.json(listSubmissions());
});

app.get('/api/submissions/:submissionId', (req, res) => {
  const sub = getSubmissionById(req.params.submissionId);
  if (!sub) {
    res.status(404).json({ error: 'Submission not found' });
    return;
  }
  res.json(sub);
});

const EvidenceUploadSchema = z.object({
  filename: z.string().min(1),
  fileType: z.enum(['screenshot', 'audit_log', 'receipt', 'document', 'acknowledgement']),
  mimeType: z.string().default('text/plain'),
  contentBase64: z.string().optional(),
  textContent: z.string().optional(),
});

function persistUploadedEvidence(upload: z.infer<typeof EvidenceUploadSchema>): EvidenceFile {
  const safeName = upload.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueName = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}-${safeName}`;
  const fullPath = path.join(UPLOADS_DIR, uniqueName);
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  let buf: Buffer;
  let textPreview: string | undefined;

  if (upload.textContent !== undefined) {
    buf = Buffer.from(upload.textContent, 'utf8');
    textPreview = upload.textContent.slice(0, 3000);
  } else if (upload.contentBase64) {
    const cleaned = upload.contentBase64.replace(/^data:[^;]+;base64,/, '');
    buf = Buffer.from(cleaned, 'base64');
    if (upload.mimeType.startsWith('text/') || /\.(log|txt|csv|json)$/i.test(safeName)) {
      textPreview = buf.toString('utf8').slice(0, 3000);
    }
  } else {
    const fallback = `Evidence placeholder for ${upload.filename} uploaded at ${new Date().toISOString()}`;
    buf = Buffer.from(fallback, 'utf8');
    textPreview = fallback;
  }

  fs.writeFileSync(fullPath, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

  return {
    id: id('ev'),
    filename: upload.filename,
    fileType: upload.fileType,
    mimeType: upload.mimeType,
    sizeBytes: buf.byteLength,
    url: `/uploads/${uniqueName}`,
    sha256,
    uploadedAt: new Date().toISOString(),
    textPreview,
  };
}

const CreateSubmissionSchema = z.object({
  checkId: z.string().min(1),
  submitterId: z.string().min(1),
  title: z.string().min(2),
  summary: z.string().default(''),
  cycleLabel: z.string().default('Q4 2026'),
  context: z.record(z.union([z.string(), z.number(), z.boolean(), z.undefined()])),
  evidenceUploads: z.array(EvidenceUploadSchema).default([]),
  existingSubmissionId: z.string().optional(),
});

app.post('/api/submissions', (req, res) => {
  const parsed = CreateSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid submission payload', details: parsed.error.flatten() });
    return;
  }
  const check = getCheckById(parsed.data.checkId);
  const submitter = getUserById(parsed.data.submitterId);
  if (!check || !submitter) {
    res.status(404).json({ error: 'Check or submitter not found' });
    return;
  }

  const now = new Date().toISOString();
  const existing = parsed.data.existingSubmissionId
    ? getSubmissionById(parsed.data.existingSubmissionId)
    : null;

  const newFiles = parsed.data.evidenceUploads.map(persistUploadedEvidence);
  const evidenceFiles = existing ? [...existing.evidenceFiles, ...newFiles] : newFiles;

  const dueDate = existing
    ? existing.dueDate
    : new Date(Date.now() + check.dueDays * 86_400_000).toISOString();

  const context: SubmissionContext = {
    ...(existing?.context ?? {}),
    ...(parsed.data.context as Record<string, string | number | boolean | undefined>),
    department: submitter.department,
  };

  if (typeof context.amount === 'string' && context.amount !== '') {
    context.amount = Number(context.amount);
  }

  const preScreen = runPreScreen({
    check,
    context,
    evidenceFiles,
    dueDate,
    submittedAt: now,
    existingFileHashes: getOtherFileHashes(existing?.id),
    previousApprovedSubmission: getPreviousApprovedForCheck(check.id, existing?.id),
  });

  const isOverdue = new Date(now).getTime() > new Date(dueDate).getTime();

  const resolvedSteps = resolveWorkflowSteps(
    check.workflowSteps,
    {
      department: context.department,
      amount: typeof context.amount === 'number' ? context.amount : undefined,
      vendorTier: context.vendorTier,
      riskLevel: preScreen.riskLevel,
      riskScore: preScreen.riskScore,
      evidenceTypes: evidenceFiles.map((f) => f.fileType),
      hasWarnings: preScreen.findings.some((f) => f.severity === 'warning' || f.severity === 'critical'),
      containsPii: Boolean(context.containsPii),
      isOverdue,
      submitterId: submitter.id,
    },
    listUsers()
  );

  const sub: Submission = {
    id: existing?.id ?? id('sub'),
    code: existing?.code ?? nextCode('submissions', 'SUB', 101),
    checkId: check.id,
    submitterId: submitter.id,
    title: parsed.data.title,
    summary: parsed.data.summary,
    cycleLabel: parsed.data.cycleLabel,
    dueDate,
    submittedAt: now,
    status: 'in_review',
    currentStepOrder: getNextPendingStepOrder(resolvedSteps),
    context,
    evidenceFiles,
    resolvedSteps,
    preScreen,
    reviewHistory: existing?.reviewHistory ?? [],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  saveSubmission(sub);

  addReviewHistoryEvent({
    id: id('h'),
    submissionId: sub.id,
    stepOrder: null,
    stepName: 'Submission',
    actorId: submitter.id,
    action: existing ? 'resubmitted' : 'submitted',
    comment: parsed.data.summary || `Submitted ${evidenceFiles.length} evidence file(s).`,
    createdAt: now,
  });

  for (const st of resolvedSteps) {
    if (st.sodRerouted && st.sodNote) {
      addReviewHistoryEvent({
        id: id('h'),
        submissionId: sub.id,
        stepOrder: st.order,
        stepName: st.name,
        actorId: submitter.id,
        action: 'sod_rerouted',
        comment: st.sodNote,
        createdAt: now,
      });
    }
  }

  res.status(existing ? 200 : 201).json(getSubmissionById(sub.id));
});

// --- Multi-Step Review Actions ---
const ReviewActionSchema = z.object({
  actorId: z.string().min(1),
  action: z.enum(['approve', 'flag', 'request_changes']),
  comment: z.string().default(''),
  createFollowUp: z.boolean().optional(),
  followUpTitle: z.string().optional(),
  followUpAssigneeId: z.string().optional(),
  followUpSeverity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
});

app.post('/api/submissions/:submissionId/review', (req, res) => {
  const sub = getSubmissionById(req.params.submissionId);
  if (!sub) {
    res.status(404).json({ error: 'Submission not found' });
    return;
  }
  const parsed = ReviewActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review action', details: parsed.error.flatten() });
    return;
  }
  const { actorId, action, comment } = parsed.data;
  const actor = getUserById(actorId);
  if (!actor) {
    res.status(404).json({ error: 'Reviewer user not found' });
    return;
  }

  // Enforce Separation of Duties strictly server-side
  if (actorId === sub.submitterId) {
    res.status(403).json({
      error: 'Separation of Duties violation: you cannot review your own submission.',
    });
    return;
  }

  const activeIdx = sub.resolvedSteps.findIndex((st) => st.active && st.status === 'pending');
  if (activeIdx === -1) {
    res.status(400).json({ error: 'No pending review step available for this submission.' });
    return;
  }

  const activeStep = sub.resolvedSteps[activeIdx];
  const now = new Date().toISOString();

  if (action === 'approve') {
    sub.resolvedSteps[activeIdx] = {
      ...activeStep,
      status: 'approved',
      decidedById: actorId,
      decidedAt: now,
      comment: comment || 'Verified and approved.',
    };

    // Promote next active waiting step to pending
    const nextIdx = sub.resolvedSteps.findIndex((st, idx) => idx > activeIdx && st.active && st.status === 'waiting');
    if (nextIdx !== -1) {
      sub.resolvedSteps[nextIdx] = { ...sub.resolvedSteps[nextIdx], status: 'pending' };
      sub.currentStepOrder = sub.resolvedSteps[nextIdx].order;
      sub.status = 'in_review';
      addReviewHistoryEvent({
        id: id('h'),
        submissionId: sub.id,
        stepOrder: activeStep.order,
        stepName: activeStep.name,
        actorId,
        action: 'approved_step',
        comment: comment || `Approved step ${activeStep.order}. Advanced to ${sub.resolvedSteps[nextIdx].name}.`,
        createdAt: now,
      });
    } else {
      sub.currentStepOrder = null;
      sub.status = 'approved';
      addReviewHistoryEvent({
        id: id('h'),
        submissionId: sub.id,
        stepOrder: activeStep.order,
        stepName: activeStep.name,
        actorId,
        action: 'approved_final',
        comment: comment || 'Final step approved — check complete.',
        createdAt: now,
      });
    }
  } else if (action === 'flag') {
    sub.resolvedSteps[activeIdx] = {
      ...activeStep,
      status: 'flagged',
      decidedById: actorId,
      decidedAt: now,
      comment: comment || 'Flagged for risk review & follow-up.',
    };
    sub.status = 'flagged';
    sub.currentStepOrder = activeStep.order;

    addReviewHistoryEvent({
      id: id('h'),
      submissionId: sub.id,
      stepOrder: activeStep.order,
      stepName: activeStep.name,
      actorId,
      action: 'flagged',
      comment: comment || 'Submission flagged as risky / unresolved.',
      createdAt: now,
    });

    if (parsed.data.createFollowUp !== false) {
      const fu: FollowUp = {
        id: id('fu'),
        code: nextCode('followups', 'FU', 1),
        submissionId: sub.id,
        checkId: sub.checkId,
        title: parsed.data.followUpTitle?.trim() || `Follow-up: ${sub.title}`,
        description: comment || sub.preScreen.summary,
        severity: parsed.data.followUpSeverity ?? sub.preScreen.riskLevel,
        status: 'open',
        assigneeId: parsed.data.followUpAssigneeId ?? sub.submitterId,
        createdById: actorId,
        dueDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        notes: comment
          ? [{ id: id('n'), authorId: actorId, body: comment, createdAt: now }]
          : [],
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
      };
      saveFollowUp(fu);
      addReviewHistoryEvent({
        id: id('h'),
        submissionId: sub.id,
        stepOrder: activeStep.order,
        stepName: activeStep.name,
        actorId,
        action: 'followup_created',
        comment: `Created follow-up ${fu.code}: ${fu.title}`,
        createdAt: now,
      });
    }
  } else {
    sub.resolvedSteps[activeIdx] = {
      ...activeStep,
      status: 'changes_requested',
      decidedById: actorId,
      decidedAt: now,
      comment: comment || 'Please revise evidence and resubmit.',
    };
    sub.status = 'changes_requested';
    sub.currentStepOrder = null;

    addReviewHistoryEvent({
      id: id('h'),
      submissionId: sub.id,
      stepOrder: activeStep.order,
      stepName: activeStep.name,
      actorId,
      action: 'changes_requested',
      comment: comment || 'Requested updated evidence from submitter.',
      createdAt: now,
    });
  }

  sub.updatedAt = now;
  saveSubmission(sub);

  res.json(getSubmissionById(sub.id));
});

// Batch approve low-risk items for fast triage!
app.post('/api/submissions/batch-approve', (req, res) => {
  const schema = z.object({
    actorId: z.string().min(1),
    submissionIds: z.array(z.string()).min(1),
    comment: z.string().default('Batch approved after automated pre-screen verification.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid batch approve payload' });
    return;
  }

  const results: Array<{ id: string; ok: boolean; reason?: string }> = [];
  const now = new Date().toISOString();

  for (const subId of parsed.data.submissionIds) {
    const sub = getSubmissionById(subId);
    if (!sub) {
      results.push({ id: subId, ok: false, reason: 'Not found' });
      continue;
    }
    if (sub.submitterId === parsed.data.actorId) {
      results.push({ id: subId, ok: false, reason: 'Separation of duties' });
      continue;
    }
    if (sub.status !== 'in_review') {
      results.push({ id: subId, ok: false, reason: `Status is ${sub.status}` });
      continue;
    }
    const activeIdx = sub.resolvedSteps.findIndex((st) => st.active && st.status === 'pending');
    if (activeIdx === -1) {
      results.push({ id: subId, ok: false, reason: 'No pending step' });
      continue;
    }
    const activeStep = sub.resolvedSteps[activeIdx];
    sub.resolvedSteps[activeIdx] = {
      ...activeStep,
      status: 'approved',
      decidedById: parsed.data.actorId,
      decidedAt: now,
      comment: parsed.data.comment,
    };

    const nextIdx = sub.resolvedSteps.findIndex((st, idx) => idx > activeIdx && st.active && st.status === 'waiting');
    if (nextIdx !== -1) {
      sub.resolvedSteps[nextIdx] = { ...sub.resolvedSteps[nextIdx], status: 'pending' };
      sub.currentStepOrder = sub.resolvedSteps[nextIdx].order;
    } else {
      sub.currentStepOrder = null;
      sub.status = 'approved';
    }
    sub.updatedAt = now;
    saveSubmission(sub);
    addReviewHistoryEvent({
      id: id('h'),
      submissionId: sub.id,
      stepOrder: activeStep.order,
      stepName: activeStep.name,
      actorId: parsed.data.actorId,
      action: nextIdx !== -1 ? 'approved_step' : 'approved_final',
      comment: parsed.data.comment,
      createdAt: now,
    });
    results.push({ id: subId, ok: true });
  }

  res.json({ approved: results.filter((r) => r.ok).length, results });
});

// --- Follow-ups ---
app.get('/api/followups', (_req, res) => {
  res.json(listFollowUps());
});

app.post('/api/followups', (req, res) => {
  const schema = z.object({
    submissionId: z.string().min(1),
    title: z.string().min(2),
    description: z.string().default(''),
    severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
    assigneeId: z.string().min(1),
    createdById: z.string().min(1),
    dueDays: z.number().int().positive().default(5),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid follow-up payload', details: parsed.error.flatten() });
    return;
  }
  const sub = getSubmissionById(parsed.data.submissionId);
  if (!sub) {
    res.status(404).json({ error: 'Submission not found' });
    return;
  }
  const now = new Date().toISOString();
  const fu: FollowUp = {
    id: id('fu'),
    code: nextCode('followups', 'FU', 1),
    submissionId: sub.id,
    checkId: sub.checkId,
    title: parsed.data.title,
    description: parsed.data.description,
    severity: parsed.data.severity,
    status: 'open',
    assigneeId: parsed.data.assigneeId,
    createdById: parsed.data.createdById,
    dueDate: new Date(Date.now() + parsed.data.dueDays * 86_400_000).toISOString(),
    notes: [],
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
  };
  saveFollowUp(fu);
  addReviewHistoryEvent({
    id: id('h'),
    submissionId: sub.id,
    stepOrder: sub.currentStepOrder,
    stepName: 'Follow-up',
    actorId: parsed.data.createdById,
    action: 'followup_created',
    comment: `Created ${fu.code}: ${fu.title}`,
    createdAt: now,
  });
  res.status(201).json(fu);
});

app.patch('/api/followups/:followUpId', (req, res) => {
  const fu = getFollowUpById(req.params.followUpId);
  if (!fu) {
    res.status(404).json({ error: 'Follow-up not found' });
    return;
  }
  const schema = z.object({
    status: z.enum(['open', 'in_progress', 'awaiting_verification', 'resolved', 'dismissed']).optional(),
    assigneeId: z.string().optional(),
    severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    note: z.string().optional(),
    actorId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid follow-up update' });
    return;
  }
  const now = new Date().toISOString();
  if (parsed.data.status) {
    fu.status = parsed.data.status;
    fu.resolvedAt = ['resolved', 'dismissed'].includes(parsed.data.status) ? now : null;
  }
  if (parsed.data.assigneeId) fu.assigneeId = parsed.data.assigneeId;
  if (parsed.data.severity) fu.severity = parsed.data.severity;
  if (parsed.data.note?.trim()) {
    fu.notes.push({
      id: id('n'),
      authorId: parsed.data.actorId ?? fu.assigneeId,
      body: parsed.data.note.trim(),
      createdAt: now,
    });
  }
  fu.updatedAt = now;
  saveFollowUp(fu);

  if (parsed.data.status === 'resolved' && parsed.data.actorId) {
    addReviewHistoryEvent({
      id: id('h'),
      submissionId: fu.submissionId,
      stepOrder: null,
      stepName: 'Follow-up',
      actorId: parsed.data.actorId,
      action: 'followup_resolved',
      comment: `Resolved ${fu.code}: ${fu.title}`,
      createdAt: now,
    });
  }

  res.json(fu);
});

// Serve production frontend build if present
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`ClearCheck API running at http://localhost:${PORT}`);
});
