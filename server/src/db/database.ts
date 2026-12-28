import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  FollowUp,
  OperationalCheck,
  ReviewHistoryEvent,
  Submission,
  User,
} from '../types.js';
import { runPreScreen } from '../engine/preScreenEngine.js';
import { getNextPendingStepOrder, resolveWorkflowSteps } from '../engine/routingEngine.js';
import {
  buildDocumentSvg,
  buildReceiptSvg,
  buildScreenshotSvg,
  ensureSampleAsset,
} from './sampleAssets.js';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'clearcheck.sqlite');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  dbInstance = db;
  return db;
}

export function resetDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  if (fs.existsSync(`${DB_PATH}-wal`)) fs.unlinkSync(`${DB_PATH}-wal`);
  if (fs.existsSync(`${DB_PATH}-shm`)) fs.unlinkSync(`${DB_PATH}-shm`);
  getDb();
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      avatar_initials TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      is_check_owner INTEGER NOT NULL DEFAULT 0,
      backup_reviewer_id TEXT
    );

    CREATE TABLE IF NOT EXISTS checks (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      cadence TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      evidence_types_json TEXT NOT NULL,
      required_fields_json TEXT NOT NULL,
      assigned_submitter_ids_json TEXT NOT NULL,
      due_days INTEGER NOT NULL DEFAULT 7,
      status TEXT NOT NULL DEFAULT 'active',
      canned_templates_json TEXT NOT NULL,
      workflow_steps_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      check_id TEXT NOT NULL,
      submitter_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      cycle_label TEXT NOT NULL,
      due_date TEXT NOT NULL,
      submitted_at TEXT,
      status TEXT NOT NULL,
      current_step_order INTEGER,
      context_json TEXT NOT NULL,
      evidence_files_json TEXT NOT NULL,
      resolved_steps_json TEXT NOT NULL,
      pre_screen_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (check_id) REFERENCES checks(id),
      FOREIGN KEY (submitter_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS review_history (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      step_order INTEGER,
      step_name TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS followups (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      submission_id TEXT NOT NULL,
      check_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      assignee_id TEXT NOT NULL,
      created_by_id TEXT NOT NULL,
      due_date TEXT NOT NULL,
      notes_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE,
      FOREIGN KEY (check_id) REFERENCES checks(id),
      FOREIGN KEY (assignee_id) REFERENCES users(id),
      FOREIGN KEY (created_by_id) REFERENCES users(id)
    );
  `);
}

// --- Row mappers ---
function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    title: String(row.title),
    department: row.department as User['department'],
    avatarInitials: String(row.avatar_initials),
    avatarColor: String(row.avatar_color),
    isCheckOwner: Boolean(row.is_check_owner),
    backupReviewerId: row.backup_reviewer_id ? String(row.backup_reviewer_id) : undefined,
  };
}

function mapCheck(row: Record<string, unknown>): OperationalCheck {
  return {
    id: String(row.id),
    code: String(row.code),
    title: String(row.title),
    description: String(row.description),
    category: row.category as OperationalCheck['category'],
    cadence: row.cadence as OperationalCheck['cadence'],
    ownerId: String(row.owner_id),
    evidenceTypes: JSON.parse(String(row.evidence_types_json)),
    requiredFields: JSON.parse(String(row.required_fields_json)),
    assignedSubmitterIds: JSON.parse(String(row.assigned_submitter_ids_json)),
    dueDays: Number(row.due_days),
    status: row.status as OperationalCheck['status'],
    cannedTemplates: JSON.parse(String(row.canned_templates_json)),
    workflowSteps: JSON.parse(String(row.workflow_steps_json)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapHistory(row: Record<string, unknown>): ReviewHistoryEvent {
  return {
    id: String(row.id),
    submissionId: String(row.submission_id),
    stepOrder: row.step_order === null || row.step_order === undefined ? null : Number(row.step_order),
    stepName: String(row.step_name),
    actorId: String(row.actor_id),
    action: row.action as ReviewHistoryEvent['action'],
    comment: String(row.comment),
    createdAt: String(row.created_at),
  };
}

function mapFollowUp(row: Record<string, unknown>): FollowUp {
  return {
    id: String(row.id),
    code: String(row.code),
    submissionId: String(row.submission_id),
    checkId: String(row.check_id),
    title: String(row.title),
    description: String(row.description),
    severity: row.severity as FollowUp['severity'],
    status: row.status as FollowUp['status'],
    assigneeId: String(row.assignee_id),
    createdById: String(row.created_by_id),
    dueDate: String(row.due_date),
    notes: JSON.parse(String(row.notes_json)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

// --- Queries ---
export function listUsers(): User[] {
  const rows = getDb().prepare('SELECT * FROM users ORDER BY name ASC').all() as Record<string, unknown>[];
  return rows.map(mapUser);
}

export function getUserById(id: string): User | null {
  const row = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export function listChecks(): OperationalCheck[] {
  const rows = getDb().prepare('SELECT * FROM checks ORDER BY code ASC').all() as Record<string, unknown>[];
  return rows.map(mapCheck);
}

export function getCheckById(id: string): OperationalCheck | null {
  const row = getDb().prepare('SELECT * FROM checks WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapCheck(row) : null;
}

export function saveCheck(check: OperationalCheck): void {
  getDb()
    .prepare(
      `INSERT INTO checks (
        id, code, title, description, category, cadence, owner_id,
        evidence_types_json, required_fields_json, assigned_submitter_ids_json,
        due_days, status, canned_templates_json, workflow_steps_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        category = excluded.category,
        cadence = excluded.cadence,
        owner_id = excluded.owner_id,
        evidence_types_json = excluded.evidence_types_json,
        required_fields_json = excluded.required_fields_json,
        assigned_submitter_ids_json = excluded.assigned_submitter_ids_json,
        due_days = excluded.due_days,
        status = excluded.status,
        canned_templates_json = excluded.canned_templates_json,
        workflow_steps_json = excluded.workflow_steps_json,
        updated_at = excluded.updated_at`
    )
    .run(
      check.id,
      check.code,
      check.title,
      check.description,
      check.category,
      check.cadence,
      check.ownerId,
      JSON.stringify(check.evidenceTypes),
      JSON.stringify(check.requiredFields),
      JSON.stringify(check.assignedSubmitterIds),
      check.dueDays,
      check.status,
      JSON.stringify(check.cannedTemplates),
      JSON.stringify(check.workflowSteps),
      check.createdAt,
      check.updatedAt
    );
}

export function listSubmissions(): Submission[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM submissions ORDER BY updated_at DESC').all() as Record<string, unknown>[];
  const historyRows = db
    .prepare('SELECT * FROM review_history ORDER BY created_at ASC')
    .all() as Record<string, unknown>[];

  const historyBySub = new Map<string, ReviewHistoryEvent[]>();
  for (const hr of historyRows) {
    const ev = mapHistory(hr);
    const list = historyBySub.get(ev.submissionId) ?? [];
    list.push(ev);
    historyBySub.set(ev.submissionId, list);
  }

  return rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    checkId: String(row.check_id),
    submitterId: String(row.submitter_id),
    title: String(row.title),
    summary: String(row.summary),
    cycleLabel: String(row.cycle_label),
    dueDate: String(row.due_date),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    status: row.status as Submission['status'],
    currentStepOrder:
      row.current_step_order === null || row.current_step_order === undefined
        ? null
        : Number(row.current_step_order),
    context: JSON.parse(String(row.context_json)),
    evidenceFiles: JSON.parse(String(row.evidence_files_json)),
    resolvedSteps: JSON.parse(String(row.resolved_steps_json)),
    preScreen: JSON.parse(String(row.pre_screen_json)),
    reviewHistory: historyBySub.get(String(row.id)) ?? [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function getSubmissionById(id: string): Submission | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const historyRows = db
    .prepare('SELECT * FROM review_history WHERE submission_id = ? ORDER BY created_at ASC')
    .all(id) as Record<string, unknown>[];
  return {
    id: String(row.id),
    code: String(row.code),
    checkId: String(row.check_id),
    submitterId: String(row.submitter_id),
    title: String(row.title),
    summary: String(row.summary),
    cycleLabel: String(row.cycle_label),
    dueDate: String(row.due_date),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    status: row.status as Submission['status'],
    currentStepOrder:
      row.current_step_order === null || row.current_step_order === undefined
        ? null
        : Number(row.current_step_order),
    context: JSON.parse(String(row.context_json)),
    evidenceFiles: JSON.parse(String(row.evidence_files_json)),
    resolvedSteps: JSON.parse(String(row.resolved_steps_json)),
    preScreen: JSON.parse(String(row.pre_screen_json)),
    reviewHistory: historyRows.map(mapHistory),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function saveSubmission(sub: Submission): void {
  getDb()
    .prepare(
      `INSERT INTO submissions (
        id, code, check_id, submitter_id, title, summary, cycle_label,
        due_date, submitted_at, status, current_step_order,
        context_json, evidence_files_json, resolved_steps_json, pre_screen_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        summary = excluded.summary,
        cycle_label = excluded.cycle_label,
        due_date = excluded.due_date,
        submitted_at = excluded.submitted_at,
        status = excluded.status,
        current_step_order = excluded.current_step_order,
        context_json = excluded.context_json,
        evidence_files_json = excluded.evidence_files_json,
        resolved_steps_json = excluded.resolved_steps_json,
        pre_screen_json = excluded.pre_screen_json,
        updated_at = excluded.updated_at`
    )
    .run(
      sub.id,
      sub.code,
      sub.checkId,
      sub.submitterId,
      sub.title,
      sub.summary,
      sub.cycleLabel,
      sub.dueDate,
      sub.submittedAt,
      sub.status,
      sub.currentStepOrder,
      JSON.stringify(sub.context),
      JSON.stringify(sub.evidenceFiles),
      JSON.stringify(sub.resolvedSteps),
      JSON.stringify(sub.preScreen),
      sub.createdAt,
      sub.updatedAt
    );
}

export function addReviewHistoryEvent(ev: ReviewHistoryEvent): void {
  getDb()
    .prepare(
      `INSERT INTO review_history (id, submission_id, step_order, step_name, actor_id, action, comment, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      ev.id,
      ev.submissionId,
      ev.stepOrder,
      ev.stepName,
      ev.actorId,
      ev.action,
      ev.comment,
      ev.createdAt
    );
}

export function listFollowUps(): FollowUp[] {
  const rows = getDb().prepare('SELECT * FROM followups ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map(mapFollowUp);
}

export function getFollowUpById(id: string): FollowUp | null {
  const row = getDb().prepare('SELECT * FROM followups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapFollowUp(row) : null;
}

export function saveFollowUp(fu: FollowUp): void {
  getDb()
    .prepare(
      `INSERT INTO followups (
        id, code, submission_id, check_id, title, description, severity, status,
        assignee_id, created_by_id, due_date, notes_json, created_at, updated_at, resolved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        severity = excluded.severity,
        status = excluded.status,
        assignee_id = excluded.assignee_id,
        due_date = excluded.due_date,
        notes_json = excluded.notes_json,
        updated_at = excluded.updated_at,
        resolved_at = excluded.resolved_at`
    )
    .run(
      fu.id,
      fu.code,
      fu.submissionId,
      fu.checkId,
      fu.title,
      fu.description,
      fu.severity,
      fu.status,
      fu.assigneeId,
      fu.createdById,
      fu.dueDate,
      JSON.stringify(fu.notes),
      fu.createdAt,
      fu.updatedAt,
      fu.resolvedAt
    );
}

export function nextCode(table: 'checks' | 'submissions' | 'followups', prefix: string, start: number): string {
  const row = getDb().prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number };
  return `${prefix}-${String(start + Number(row.cnt)).padStart(table === 'submissions' ? 3 : 2, '0')}`;
}

// --- Seed Data ---
function seedIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (Number(countRow.cnt) > 0) return;

  const isoDaysOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  const users: User[] = [
    {
      id: 'priya',
      name: 'Priya Nair',
      email: 'priya.nair@clearcheck.internal',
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
      email: 'arjun.mehta@clearcheck.internal',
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
      email: 'maya.lin@clearcheck.internal',
      title: 'Security Ops Lead',
      department: 'Security',
      avatarInitials: 'ML',
      avatarColor: '#3B3486',
      isCheckOwner: true,
      backupReviewerId: 'elena',
    },
    {
      id: 'elena',
      name: 'Elena Ortiz',
      email: 'elena.ortiz@clearcheck.internal',
      title: 'Operations Manager',
      department: 'Operations',
      avatarInitials: 'EO',
      avatarColor: '#8B4513',
      isCheckOwner: true,
      backupReviewerId: 'priya',
    },
    {
      id: 'sam',
      name: 'Sam Rivera',
      email: 'sam.rivera@clearcheck.internal',
      title: 'Product Designer',
      department: 'Product',
      avatarInitials: 'SR',
      avatarColor: '#0F6E56',
      isCheckOwner: false,
      backupReviewerId: 'priya',
    },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (id, name, email, title, department, avatar_initials, avatar_color, is_check_owner, backup_reviewer_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const u of users) {
    insertUser.run(
      u.id,
      u.name,
      u.email,
      u.title,
      u.department,
      u.avatarInitials,
      u.avatarColor,
      u.isCheckOwner ? 1 : 0,
      u.backupReviewerId ?? null
    );
  }

  const checks: OperationalCheck[] = [
    {
      id: 'chk-vendor',
      code: 'CHK-01',
      title: 'Vendor Renewal & Onboarding Docs',
      description:
        'Collect vendor invoice, DPA/security addendum, and confirm data exposure tier before approving spend or renewal.',
      category: 'Vendor Management',
      cadence: 'Quarterly',
      ownerId: 'elena',
      evidenceTypes: ['document', 'receipt'],
      requiredFields: [
        { key: 'vendorName', label: 'Vendor Name', type: 'text', required: true },
        {
          key: 'vendorTier',
          label: 'Vendor Tier',
          type: 'select',
          required: true,
          options: ['standard', 'preferred', 'critical'],
        },
        { key: 'amount', label: 'Contract Amount (USD)', type: 'number', required: true },
        { key: 'containsPii', label: 'Processes Sensitive / PII Data', type: 'boolean', required: false },
      ],
      assignedSubmitterIds: ['priya', 'sam', 'arjun'],
      dueDays: 10,
      status: 'active',
      cannedTemplates: [
        'Invoice, vendor tier, and addendum verified — approved.',
        'Please attach the signed Data Processing Addendum (DPA) before final sign-off.',
        'Amount exceeds budget threshold — escalating to Finance & Security.',
        'Vendor contact details do not match contract header; please confirm.',
      ],
      workflowSteps: [
        {
          id: 'st-vendor-1',
          order: 1,
          name: 'Ops Triage',
          description: 'Initial completeness check on vendor packet and invoice header.',
          approverIds: ['elena'],
          fallbackApproverId: 'priya',
          slaHours: 12,
        },
        {
          id: 'st-vendor-2',
          order: 2,
          name: 'Finance Approval',
          description: 'Budget & PO check required when contract value exceeds $1,000 or tier is critical.',
          approverIds: ['arjun'],
          fallbackApproverId: 'maya',
          slaHours: 24,
          condition: {
            match: 'any',
            rules: [
              { field: 'amount', operator: 'gt', value: 1000 },
              { field: 'vendorTier', operator: 'eq', value: 'critical' },
            ],
          },
        },
        {
          id: 'st-vendor-3',
          order: 3,
          name: 'Security Escalation',
          description: 'Triggered for high/critical risk scores, PII processing, or critical-tier vendors.',
          approverIds: ['maya'],
          fallbackApproverId: 'elena',
          slaHours: 24,
          condition: {
            match: 'any',
            rules: [
              { field: 'riskLevel', operator: 'in', value: ['high', 'critical'] },
              { field: 'containsPii', operator: 'eq', value: true },
              { field: 'vendorTier', operator: 'eq', value: 'critical' },
            ],
          },
        },
      ],
      createdAt: isoDaysOffset(-90),
      updatedAt: isoDaysOffset(-3),
    },
    {
      id: 'chk-access',
      code: 'CHK-02',
      title: 'Quarterly Privileged Access Audit',
      description:
        'Export admin role assignments and auth logs for review. Department leads verify roster; Security completes final sign-off.',
      category: 'Access & Security',
      cadence: 'Quarterly',
      ownerId: 'maya',
      evidenceTypes: ['audit_log', 'screenshot'],
      requiredFields: [
        { key: 'periodStart', label: 'Audit Period Start', type: 'date', required: true },
        { key: 'periodEnd', label: 'Audit Period End', type: 'date', required: true },
        { key: 'systemName', label: 'Target System', type: 'text', required: true },
      ],
      assignedSubmitterIds: ['priya', 'arjun', 'sam'],
      dueDays: 7,
      status: 'active',
      cannedTemplates: [
        'Admin roster reconciled and MFA enforced on all accounts.',
        'Detected anomalous auth event — explain or revoke temporary privilege.',
        'Export is missing UTC timestamps; please re-export with full metadata.',
      ],
      workflowSteps: [
        {
          id: 'st-access-1',
          order: 1,
          name: 'Department Lead Verification',
          description: 'Context-aware lead reviewer selected by submitter department (with SoD fallback).',
          approverIds: ['priya'],
          fallbackApproverId: 'elena',
          slaHours: 16,
          dynamicApproverRules: [
            {
              id: 'dyn-fin',
              label: 'Finance department → Arjun',
              condition: { match: 'all', rules: [{ field: 'department', operator: 'eq', value: 'Finance' }] },
              approverIds: ['arjun'],
            },
            {
              id: 'dyn-prod',
              label: 'Product department → Sam',
              condition: { match: 'all', rules: [{ field: 'department', operator: 'eq', value: 'Product' }] },
              approverIds: ['sam'],
            },
          ],
        },
        {
          id: 'st-access-2',
          order: 2,
          name: 'Security Ops Sign-off',
          description: 'Mandatory independent security check after department verification.',
          approverIds: ['maya'],
          fallbackApproverId: 'elena',
          slaHours: 24,
        },
      ],
      createdAt: isoDaysOffset(-120),
      updatedAt: isoDaysOffset(-5),
    },
    {
      id: 'chk-policy',
      code: 'CHK-03',
      title: 'Employee Policy Acknowledgement',
      description:
        'Annual employee confirmation of updated Acceptable Use, AI Usage, and Incident Reporting guidelines.',
      category: 'Policy & Acknowledgements',
      cadence: 'One-time',
      ownerId: 'priya',
      evidenceTypes: ['acknowledgement'],
      requiredFields: [
        { key: 'acknowledged', label: 'I have read and accepted the policy', type: 'boolean', required: true },
        { key: 'policyVersion', label: 'Policy Version', type: 'text', required: true },
      ],
      assignedSubmitterIds: ['sam', 'arjun', 'maya'],
      dueDays: 14,
      status: 'active',
      cannedTemplates: [
        'Policy acknowledgement confirmed for current cycle.',
        'Wrong policy version cited — please confirm version v2026.2.',
      ],
      workflowSteps: [
        {
          id: 'st-policy-1',
          order: 1,
          name: 'Manager Confirmation',
          description: 'Fast single-click confirmation of completed employee acknowledgement.',
          approverIds: ['priya'],
          fallbackApproverId: 'elena',
          slaHours: 24,
        },
        {
          id: 'st-policy-2',
          order: 2,
          name: 'Overdue Escalation Review',
          description: 'Only runs when acknowledgement was submitted after the due date.',
          approverIds: ['elena'],
          fallbackApproverId: 'maya',
          slaHours: 12,
          condition: {
            match: 'all',
            rules: [{ field: 'isOverdue', operator: 'eq', value: true }],
          },
        },
      ],
      createdAt: isoDaysOffset(-60),
      updatedAt: isoDaysOffset(-2),
    },
    {
      id: 'chk-expense',
      code: 'CHK-04',
      title: 'Monthly Ops & SaaS Expense Receipts',
      description:
        'Upload itemized receipts for recurring team tooling and cloud runner spend to keep ledgers audit-ready.',
      category: 'Finance & Receipts',
      cadence: 'Monthly',
      ownerId: 'arjun',
      evidenceTypes: ['receipt'],
      requiredFields: [
        { key: 'vendorName', label: 'Merchant / Tool', type: 'text', required: true },
        { key: 'amount', label: 'Total Amount (USD)', type: 'number', required: true },
        { key: 'costCenter', label: 'Cost Center', type: 'text', required: true },
      ],
      assignedSubmitterIds: ['arjun', 'elena', 'priya'],
      dueDays: 5,
      status: 'active',
      cannedTemplates: [
        'Receipt total and cost center match ledger — approved.',
        'Please attach itemized PDF/receipt showing vendor tax ID.',
        'Spend is >25% higher than prior month — add variance note.',
      ],
      workflowSteps: [
        {
          id: 'st-exp-1',
          order: 1,
          name: 'Budget Owner Review',
          description: 'Arjun reviews Ops/Finance expenses; Priya reviews Engineering expenses.',
          approverIds: ['arjun'],
          fallbackApproverId: 'elena',
          slaHours: 18,
          dynamicApproverRules: [
            {
              id: 'dyn-eng-exp',
              label: 'Engineering spend → Priya',
              condition: { match: 'all', rules: [{ field: 'department', operator: 'eq', value: 'Engineering' }] },
              approverIds: ['priya'],
            },
          ],
        },
        {
          id: 'st-exp-2',
          order: 2,
          name: 'High-Value / Warning Check',
          description: 'Escalated automatically when amount ≥ $10,000 or pre-screen raises warnings.',
          approverIds: ['maya'],
          fallbackApproverId: 'elena',
          slaHours: 24,
          condition: {
            match: 'any',
            rules: [
              { field: 'amount', operator: 'gte', value: 10000 },
              { field: 'hasWarnings', operator: 'eq', value: true },
            ],
          },
        },
      ],
      createdAt: isoDaysOffset(-100),
      updatedAt: isoDaysOffset(-4),
    },
    {
      id: 'chk-deploy',
      code: 'CHK-05',
      title: 'Weekly Deployment Rollback Verification',
      description:
        'Attach screenshot proof of rollback health check and staging log snippet after each weekly release window.',
      category: 'Recurring Ops',
      cadence: 'Weekly',
      ownerId: 'priya',
      evidenceTypes: ['screenshot', 'audit_log'],
      requiredFields: [
        { key: 'releaseVersion', label: 'Release Version', type: 'text', required: true },
        { key: 'rollbackTested', label: 'Rollback Dry-Run Executed', type: 'boolean', required: true },
      ],
      assignedSubmitterIds: ['elena', 'priya'],
      dueDays: 3,
      status: 'active',
      cannedTemplates: [
        'Rollback verification passed and error budget is healthy.',
        'Log excerpt shows elevated errors during canary — please confirm mitigation.',
      ],
      workflowSteps: [
        {
          id: 'st-dep-1',
          order: 1,
          name: 'Peer Ops Verification',
          description: 'Lightweight cross-functional verification by Product/Ops peer.',
          approverIds: ['sam'],
          fallbackApproverId: 'elena',
          slaHours: 8,
        },
        {
          id: 'st-dep-2',
          order: 2,
          name: 'Engineering Escalation',
          description: 'Only triggered if risk score ≥ 30 or pre-screen flags warnings.',
          approverIds: ['priya'],
          fallbackApproverId: 'maya',
          slaHours: 12,
          condition: {
            match: 'any',
            rules: [
              { field: 'riskScore', operator: 'gte', value: 30 },
              { field: 'hasWarnings', operator: 'eq', value: true },
            ],
          },
        },
      ],
      createdAt: isoDaysOffset(-45),
      updatedAt: isoDaysOffset(-1),
    },
  ];

  const insertCheck = db.prepare(`
    INSERT INTO checks (
      id, code, title, description, category, cadence, owner_id,
      evidence_types_json, required_fields_json, assigned_submitter_ids_json,
      due_days, status, canned_templates_json, workflow_steps_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of checks) {
    insertCheck.run(
      c.id,
      c.code,
      c.title,
      c.description,
      c.category,
      c.cadence,
      c.ownerId,
      JSON.stringify(c.evidenceTypes),
      JSON.stringify(c.requiredFields),
      JSON.stringify(c.assignedSubmitterIds),
      c.dueDays,
      c.status,
      JSON.stringify(c.cannedTemplates),
      JSON.stringify(c.workflowSteps),
      c.createdAt,
      c.updatedAt
    );
  }

  // Generate sample visual & text evidence assets
  const cloudtraceInvoice = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'cloudtrace-invoice-2026.svg',
    mimeType: 'image/svg+xml',
    content: buildReceiptSvg({
      vendor: 'CloudTrace Analytics',
      invoiceNo: 'CT-2026-8841',
      date: 'Dec 18, 2026',
      amount: '$14,500.00',
      badge: 'ANNUAL RENEWAL',
      items: [
        { label: 'Enterprise Telemetry Plan (250M events)', price: '$11,500.00' },
        { label: 'Dedicated SSO + Audit Export Module', price: '$2,200.00' },
        { label: 'Regional Data Residency Add-on', price: '$800.00' },
      ],
    }),
  });

  const cloudtracePack = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'cloudtrace-dpa-summary.svg',
    mimeType: 'image/svg+xml',
    content: buildDocumentSvg({
      title: 'Annual Vendor Security & Renewal Summary',
      vendor: 'CloudTrace Analytics Inc. (Critical Tier)',
      sections: [
        { heading: 'Data Processing Scope', note: 'Receives hashed user IDs, request traces, and IP metadata (PII flagged).' },
        { heading: 'SLA & Incident Notification', note: '99.95% uptime commitment · 24h breach notice window verified.' },
        { heading: 'Price Variance Alert', note: 'Annual renewal increased +38% vs FY25 ($10,500 → $14,500).', flagged: true },
      ],
    }),
  });

  const awsAuditLogText = [
    '2026-12-19T08:14:02Z [INFO]  iam-audit  user=priya.nair action=LIST_ROLES status=OK mfa=verified',
    '2026-12-19T08:21:44Z [INFO]  iam-audit  user=k.patel action=LOGIN_SUCCESS region=ap-south-1 mfa=verified',
    '2026-12-19T09:03:11Z [WARN]  iam-audit  user=deploy-bot action=MFA_BYPASS source=10.24.18.9 env=staging',
    '2026-12-19T09:04:55Z [ALERT] iam-audit  user=temp-contractor admin role granted on prod-readonly',
    '2026-12-19T11:40:19Z [INFO]  iam-audit  user=maya.lin action=POLICY_CHECK status=OK',
    '2026-12-19T12:12:08Z [ERROR] iam-audit  user=svc-sync action=ACCESS_DENIED bucket=audit-archive',
  ].join('\n');

  const awsAuditLog = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'q4-eng-aws-admin-audit.log',
    mimeType: 'text/plain',
    content: awsAuditLogText,
  });

  const awsRosterScreenshot = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'q4-eng-iam-roster.svg',
    mimeType: 'image/svg+xml',
    content: buildScreenshotSvg({
      title: 'IAM Admin Roster',
      subtitle: 'Production & Staging privileged accounts export (Q4 2026)',
      statusText: '1 REVIEW ITEM',
      statusColor: '#B42318',
      rows: [
        { label: 'priya.nair (Engineering Manager)', value: 'MFA Active · Admin', ok: true },
        { label: 'maya.lin (Security Ops Lead)', value: 'MFA Active · Auditor', ok: true },
        { label: 'temp-contractor (Vendor Support)', value: 'Temporary Admin', ok: false },
        { label: 'deploy-bot (CI Automation)', value: 'Scoped Role · Staging', ok: true },
      ],
    }),
  });

  const policyAckDoc = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'sam-policy-ack-v2026.2.txt',
    mimeType: 'text/plain',
    content:
      'SIGNED ACKNOWLEDGEMENT\nEmployee: Sam Rivera (sam.rivera@clearcheck.internal)\nDepartment: Product\nPolicy: Acceptable Use & AI Tooling Guidelines v2026.2\nTimestamp: 2026-12-19T14:22:18Z\nStatus: Accepted without exceptions.',
  });

  const slackReceipt = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'dec-ops-tooling-receipt.svg',
    mimeType: 'image/svg+xml',
    content: buildReceiptSvg({
      vendor: 'Slack + Notion Ops Bundle',
      invoiceNo: 'OPS-2026-1204',
      date: 'Dec 17, 2026',
      amount: '$620.00',
      badge: 'MONTHLY',
      items: [
        { label: 'Slack Business+ (28 active seats)', price: '$420.00' },
        { label: 'Notion Plus Workspace (25 seats)', price: '$200.00' },
      ],
    }),
  });

  const deployScreenshot = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'release-v4-18-rollback.svg',
    mimeType: 'image/svg+xml',
    content: buildScreenshotSvg({
      title: 'Release v4.18 Rollback Drill',
      subtitle: 'Staging blue/green failover verification completed',
      statusText: 'ALL CHECKS PASS',
      statusColor: '#067647',
      rows: [
        { label: 'Previous image revert time', value: '38 seconds', ok: true },
        { label: 'HTTP 5xx rate during switchover', value: '0.00%', ok: true },
        { label: 'Database migration backwards-safe', value: 'Verified', ok: true },
        { label: 'On-call alert routing test', value: 'Ack in 19s', ok: true },
      ],
    }),
  });

  const deployLogText = [
    '2026-12-20T16:00:01Z [INFO] deploy  release=v4.18 step=canary_start traffic=10%',
    '2026-12-20T16:02:14Z [INFO] deploy  release=v4.18 step=rollback_dry_run status=OK duration=38s',
    '2026-12-20T16:04:00Z [INFO] deploy  release=v4.18 step=health_check p95=142ms errors=0',
    '2026-12-20T16:05:10Z [INFO] deploy  release=v4.18 step=promote_100 status=OK',
  ].join('\n');

  const deployLog = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'release-v4-18-canary.log',
    mimeType: 'text/plain',
    content: deployLogText,
  });

  const figmaDoc = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'figma-addon-quote.svg',
    mimeType: 'image/svg+xml',
    content: buildDocumentSvg({
      title: 'Figma Enterprise Add-on Quote',
      vendor: 'Figma Inc. (Preferred Tier)',
      sections: [
        { heading: 'Seat Expansion', note: 'Adding 12 Dev Mode seats for Q1 product launch ($3,200/yr).' },
        { heading: 'Missing Security Addendum', note: 'Signed DPA addendum was not included in uploaded bundle.', flagged: true },
      ],
    }),
  });

  const erpExportLog = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'q4-erp-user-list.txt',
    mimeType: 'text/plain',
    content:
      'ERP USER EXPORT (PARTIAL)\nrole=controller user=arjun.mehta\nrole=ap_clerk user=l.chen\nNOTE: Export timestamp header truncated from CSV screenshot.',
  });

  const linearBaseline = ensureSampleAsset(UPLOADS_DIR, {
    filename: 'linear-q3-invoice.svg',
    mimeType: 'image/svg+xml',
    content: buildReceiptSvg({
      vendor: 'Linear Inc.',
      invoiceNo: 'LIN-2026-0911',
      date: 'Sep 15, 2026',
      amount: '$1,800.00',
      items: [{ label: 'Linear Standard Annual (18 seats)', price: '$1,800.00' }],
    }),
  });

  const checkMap = new Map(checks.map((c) => [c.id, c]));

  type SeedSubSpec = Omit<Submission, 'preScreen' | 'resolvedSteps' | 'reviewHistory' | 'currentStepOrder'> & {
    previousApproved?: { cycleLabel: string; amount?: number; fileCount: number; riskScore: number; summary: string } | null;
    history: ReviewHistoryEvent[];
    stepOverrides?: Partial<Record<number, { status: 'approved' | 'flagged' | 'changes_requested'; decidedById: string; decidedAt: string; comment: string }>>;
  };

  const seedSpecs: SeedSubSpec[] = [
    {
      id: 'sub-101',
      code: 'SUB-101',
      checkId: 'chk-vendor',
      submitterId: 'priya',
      title: 'CloudTrace Analytics — Annual Renewal',
      summary: 'Annual telemetry vendor renewal with regional residency add-on. Price increased 38% over FY25.',
      cycleLabel: 'Q4 2026',
      dueDate: isoDaysOffset(3),
      submittedAt: isoDaysOffset(-2),
      status: 'in_review',
      context: {
        department: 'Engineering',
        vendorName: 'CloudTrace Analytics',
        vendorTier: 'critical',
        amount: 14500,
        containsPii: true,
      },
      evidenceFiles: [
        { id: 'ev-101a', fileType: 'receipt', uploadedAt: isoDaysOffset(-2), ...cloudtraceInvoice },
        { id: 'ev-101b', fileType: 'document', uploadedAt: isoDaysOffset(-2), ...cloudtracePack },
      ],
      previousApproved: {
        cycleLabel: 'Q3 2026',
        amount: 10500,
        fileCount: 2,
        riskScore: 34,
        summary: 'Previous telemetry renewal baseline',
      },
      createdAt: isoDaysOffset(-4),
      updatedAt: isoDaysOffset(-2),
      history: [
        {
          id: 'h-101-1',
          submissionId: 'sub-101',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'priya',
          action: 'submitted',
          comment: 'Uploaded FY26 renewal invoice and security pack. Heads-up: 250M event tier drove price up.',
          createdAt: isoDaysOffset(-2),
        },
      ],
    },
    {
      id: 'sub-102',
      code: 'SUB-102',
      checkId: 'chk-access',
      submitterId: 'priya',
      title: 'Q4 Engineering AWS Admin Access Log',
      summary: 'Quarterly IAM export across staging and production accounts with attached admin roster screenshot.',
      cycleLabel: 'Q4 2026',
      dueDate: isoDaysOffset(2),
      submittedAt: isoDaysOffset(-1),
      status: 'in_review',
      context: {
        department: 'Engineering',
        periodStart: '2026-10-01',
        periodEnd: '2026-12-19',
        systemName: 'AWS Production & Staging IAM',
      },
      evidenceFiles: [
        { id: 'ev-102a', fileType: 'audit_log', uploadedAt: isoDaysOffset(-1), textPreview: awsAuditLogText, ...awsAuditLog },
        { id: 'ev-102b', fileType: 'screenshot', uploadedAt: isoDaysOffset(-1), ...awsRosterScreenshot },
      ],
      previousApproved: {
        cycleLabel: 'Q3 2026',
        fileCount: 2,
        riskScore: 14,
        summary: 'Clean Q3 IAM audit',
      },
      createdAt: isoDaysOffset(-3),
      updatedAt: isoDaysOffset(-1),
      history: [
        {
          id: 'h-102-1',
          submissionId: 'sub-102',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'priya',
          action: 'submitted',
          comment: 'Attached full Q4 IAM audit log and roster screenshot.',
          createdAt: isoDaysOffset(-1),
        },
        {
          id: 'h-102-2',
          submissionId: 'sub-102',
          stepOrder: 1,
          stepName: 'Department Lead Verification',
          actorId: 'priya',
          action: 'sod_rerouted',
          comment: 'Separation of Duties triggered: Priya Nair cannot review own submission. Auto-rerouted to Elena Ortiz.',
          createdAt: isoDaysOffset(-1),
        },
      ],
    },
    {
      id: 'sub-103',
      code: 'SUB-103',
      checkId: 'chk-policy',
      submitterId: 'sam',
      title: 'Acceptable Use & AI Policy Ack — Sam Rivera',
      summary: 'Signed annual confirmation for policy version v2026.2.',
      cycleLabel: 'FY 2026',
      dueDate: isoDaysOffset(5),
      submittedAt: isoDaysOffset(-1),
      status: 'in_review',
      context: {
        department: 'Product',
        acknowledged: true,
        policyVersion: 'v2026.2',
      },
      evidenceFiles: [
        {
          id: 'ev-103a',
          fileType: 'acknowledgement',
          uploadedAt: isoDaysOffset(-1),
          textPreview: policyAckDoc ? 'SIGNED ACKNOWLEDGEMENT — Sam Rivera — Policy v2026.2' : undefined,
          ...policyAckDoc,
        },
      ],
      createdAt: isoDaysOffset(-2),
      updatedAt: isoDaysOffset(-1),
      history: [
        {
          id: 'h-103-1',
          submissionId: 'sub-103',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'sam',
          action: 'submitted',
          comment: 'Read and accepted updated AI tooling policy.',
          createdAt: isoDaysOffset(-1),
        },
      ],
    },
    {
      id: 'sub-104',
      code: 'SUB-104',
      checkId: 'chk-expense',
      submitterId: 'elena',
      title: 'December Slack & Notion Ops Receipts',
      summary: 'Routine monthly ops workspace billing — total well under escalation threshold.',
      cycleLabel: 'Dec 2026',
      dueDate: isoDaysOffset(4),
      submittedAt: isoDaysOffset(-1),
      status: 'in_review',
      context: {
        department: 'Operations',
        vendorName: 'Slack + Notion',
        amount: 620,
        costCenter: 'OPS-CORE-101',
      },
      evidenceFiles: [
        { id: 'ev-104a', fileType: 'receipt', uploadedAt: isoDaysOffset(-1), ...slackReceipt },
      ],
      previousApproved: {
        cycleLabel: 'Nov 2026',
        amount: 580,
        fileCount: 1,
        riskScore: 10,
        summary: 'Routine monthly billing',
      },
      createdAt: isoDaysOffset(-2),
      updatedAt: isoDaysOffset(-1),
      history: [
        {
          id: 'h-104-1',
          submissionId: 'sub-104',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'elena',
          action: 'submitted',
          comment: 'December receipts attached (+3 seats on Slack).',
          createdAt: isoDaysOffset(-1),
        },
      ],
    },
    {
      id: 'sub-105',
      code: 'SUB-105',
      checkId: 'chk-deploy',
      submitterId: 'elena',
      title: 'Release v4.18 Rollback Drill Evidence',
      summary: 'Staging canary revert completed in 38s with zero HTTP 5xx errors.',
      cycleLabel: 'Week 51',
      dueDate: isoDaysOffset(2),
      submittedAt: isoDaysOffset(0),
      status: 'in_review',
      context: {
        department: 'Operations',
        releaseVersion: 'v4.18.0',
        rollbackTested: true,
      },
      evidenceFiles: [
        { id: 'ev-105a', fileType: 'screenshot', uploadedAt: isoDaysOffset(0), ...deployScreenshot },
        { id: 'ev-105b', fileType: 'audit_log', uploadedAt: isoDaysOffset(0), textPreview: deployLogText, ...deployLog },
      ],
      createdAt: isoDaysOffset(-1),
      updatedAt: isoDaysOffset(0),
      history: [
        {
          id: 'h-105-1',
          submissionId: 'sub-105',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'elena',
          action: 'submitted',
          comment: 'Ready for quick peer check.',
          createdAt: isoDaysOffset(0),
        },
      ],
    },
    {
      id: 'sub-106',
      code: 'SUB-106',
      checkId: 'chk-vendor',
      submitterId: 'sam',
      title: 'Figma Enterprise Add-on Vendor Pack',
      summary: '12 additional Dev Mode seats ($3,200/yr) — missing signed DPA addendum.',
      cycleLabel: 'Q4 2026',
      dueDate: isoDaysOffset(1),
      submittedAt: isoDaysOffset(-3),
      status: 'flagged',
      context: {
        department: 'Product',
        vendorName: 'Figma Inc.',
        vendorTier: 'preferred',
        amount: 3200,
        containsPii: false,
      },
      evidenceFiles: [
        { id: 'ev-106a', fileType: 'document', uploadedAt: isoDaysOffset(-3), ...figmaDoc },
      ],
      stepOverrides: {
        1: {
          status: 'flagged',
          decidedById: 'elena',
          decidedAt: isoDaysOffset(-2),
          comment: 'Flagged: quote is present, but signed DPA addendum and invoice receipt are missing.',
        },
      },
      createdAt: isoDaysOffset(-5),
      updatedAt: isoDaysOffset(-2),
      history: [
        {
          id: 'h-106-1',
          submissionId: 'sub-106',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'sam',
          action: 'submitted',
          comment: 'Uploaded vendor quote for Q1 seat expansion.',
          createdAt: isoDaysOffset(-3),
        },
        {
          id: 'h-106-2',
          submissionId: 'sub-106',
          stepOrder: 1,
          stepName: 'Ops Triage',
          actorId: 'elena',
          action: 'flagged',
          comment: 'Flagged: missing signed DPA addendum. Opened follow-up FU-01.',
          createdAt: isoDaysOffset(-2),
        },
      ],
    },
    {
      id: 'sub-107',
      code: 'SUB-107',
      checkId: 'chk-access',
      submitterId: 'arjun',
      title: 'Q4 Finance ERP User Export',
      summary: 'Returned for missing UTC timestamp metadata and missing screenshot.',
      cycleLabel: 'Q4 2026',
      dueDate: isoDaysOffset(3),
      submittedAt: isoDaysOffset(-3),
      status: 'changes_requested',
      context: {
        department: 'Finance',
        periodStart: '2026-10-01',
        periodEnd: '',
        systemName: 'NetSuite ERP',
      },
      evidenceFiles: [
        {
          id: 'ev-107a',
          fileType: 'audit_log',
          uploadedAt: isoDaysOffset(-3),
          textPreview: 'ERP USER EXPORT (PARTIAL) — Export timestamp header truncated from CSV screenshot.',
          ...erpExportLog,
        },
      ],
      stepOverrides: {
        1: {
          status: 'changes_requested',
          decidedById: 'elena',
          decidedAt: isoDaysOffset(-2),
          comment: 'Please include Audit Period End and re-export with full UTC timestamp header.',
        },
      },
      createdAt: isoDaysOffset(-6),
      updatedAt: isoDaysOffset(-2),
      history: [
        {
          id: 'h-107-1',
          submissionId: 'sub-107',
          stepOrder: null,
          stepName: 'Submission',
          actorId: 'arjun',
          action: 'submitted',
          comment: 'Initial ERP roster export.',
          createdAt: isoDaysOffset(-3),
        },
        {
          id: 'h-107-2',
          submissionId: 'sub-107',
          stepOrder: 1,
          stepName: 'Department Lead Verification',
          actorId: 'elena',
          action: 'changes_requested',
          comment: 'Please include Audit Period End and re-export with full UTC timestamp header.',
          createdAt: isoDaysOffset(-2),
        },
      ],
    },
    {
      id: 'sub-108',
      code: 'SUB-108',
      checkId: 'chk-expense',
      submitterId: 'priya',
      title: 'December Buildkite & CI Runner Receipt',
      summary: 'Awaiting receipt upload from Engineering Manager (past due date).',
      cycleLabel: 'Dec 2026',
      dueDate: isoDaysOffset(-2),
      submittedAt: null,
      status: 'overdue',
      context: {
        department: 'Engineering',
        vendorName: 'Buildkite',
        amount: 940,
        costCenter: 'ENG-INFRA-204',
      },
      evidenceFiles: [],
      createdAt: isoDaysOffset(-9),
      updatedAt: isoDaysOffset(-2),
      history: [],
    },
    {
      id: 'sub-109',
      code: 'SUB-109',
      checkId: 'chk-policy',
      submitterId: 'maya',
      title: 'Annual Data Handling Refresher Ack — Maya Lin',
      summary: 'Awaiting acknowledgement submission.',
      cycleLabel: 'FY 2026',
      dueDate: isoDaysOffset(6),
      submittedAt: null,
      status: 'pending_submission',
      context: {
        department: 'Security',
        policyVersion: 'v2026.2',
        acknowledged: false,
      },
      evidenceFiles: [],
      createdAt: isoDaysOffset(-1),
      updatedAt: isoDaysOffset(-1),
      history: [],
    },
    {
      id: 'sub-110',
      code: 'SUB-110',
      checkId: 'chk-vendor',
      submitterId: 'priya',
      title: 'Linear Annual Subscription Renewal',
      summary: 'Verified baseline renewal for Engineering issue tracking.',
      cycleLabel: 'Q3 2026',
      dueDate: isoDaysOffset(-60),
      submittedAt: isoDaysOffset(-62),
      status: 'approved',
      context: {
        department: 'Engineering',
        vendorName: 'Linear Inc.',
        vendorTier: 'standard',
        amount: 1800,
        containsPii: false,
      },
      evidenceFiles: [
        { id: 'ev-110a', fileType: 'receipt', uploadedAt: isoDaysOffset(-62), ...linearBaseline },
      ],
      stepOverrides: {
        1: { status: 'approved', decidedById: 'elena', decidedAt: isoDaysOffset(-61), comment: 'Header and invoice verified.' },
        2: { status: 'approved', decidedById: 'arjun', decidedAt: isoDaysOffset(-60), comment: 'Within Q3 Eng budget.' },
      },
      createdAt: isoDaysOffset(-68),
      updatedAt: isoDaysOffset(-60),
      history: [
        {
          id: 'h-110-1',
          submissionId: 'sub-110',
          stepOrder: 1,
          stepName: 'Ops Triage',
          actorId: 'elena',
          action: 'approved_step',
          comment: 'Invoice and vendor header verified.',
          createdAt: isoDaysOffset(-61),
        },
        {
          id: 'h-110-2',
          submissionId: 'sub-110',
          stepOrder: 2,
          stepName: 'Finance Approval',
          actorId: 'arjun',
          action: 'approved_final',
          comment: 'Approved within Q3 Eng budget.',
          createdAt: isoDaysOffset(-60),
        },
      ],
    },
    {
      id: 'sub-111',
      code: 'SUB-111',
      checkId: 'chk-expense',
      submitterId: 'arjun',
      title: 'November Ops Tooling Receipts',
      summary: 'Clean baseline monthly billing for Slack & Notion.',
      cycleLabel: 'Nov 2026',
      dueDate: isoDaysOffset(-25),
      submittedAt: isoDaysOffset(-27),
      status: 'approved',
      context: {
        department: 'Operations',
        vendorName: 'Slack + Notion',
        amount: 580,
        costCenter: 'OPS-CORE-101',
      },
      evidenceFiles: [
        { id: 'ev-111a', fileType: 'receipt', uploadedAt: isoDaysOffset(-27), ...slackReceipt },
      ],
      stepOverrides: {
        1: { status: 'approved', decidedById: 'elena', decidedAt: isoDaysOffset(-26), comment: 'Matched bank feed.' },
      },
      createdAt: isoDaysOffset(-30),
      updatedAt: isoDaysOffset(-26),
      history: [
        {
          id: 'h-111-1',
          submissionId: 'sub-111',
          stepOrder: 1,
          stepName: 'Budget Owner Review',
          actorId: 'elena',
          action: 'approved_final',
          comment: 'Matched monthly card statement.',
          createdAt: isoDaysOffset(-26),
        },
      ],
    },
  ];

  const insertSub = db.prepare(`
    INSERT INTO submissions (
      id, code, check_id, submitter_id, title, summary, cycle_label,
      due_date, submitted_at, status, current_step_order,
      context_json, evidence_files_json, resolved_steps_json, pre_screen_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHist = db.prepare(`
    INSERT INTO review_history (id, submission_id, step_order, step_name, actor_id, action, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const spec of seedSpecs) {
    const check = checkMap.get(spec.checkId)!;
    const preScreen = runPreScreen({
      check,
      context: spec.context,
      evidenceFiles: spec.evidenceFiles,
      dueDate: spec.dueDate,
      submittedAt: spec.submittedAt,
      previousApprovedSubmission: spec.previousApproved ?? null,
    });

    const isOverdue =
      spec.status === 'overdue' ||
      (spec.submittedAt !== null && new Date(spec.submittedAt).getTime() > new Date(spec.dueDate).getTime());

    let resolvedSteps = resolveWorkflowSteps(
      check.workflowSteps,
      {
        department: spec.context.department,
        amount: typeof spec.context.amount === 'number' ? spec.context.amount : undefined,
        vendorTier: spec.context.vendorTier,
        riskLevel: preScreen.riskLevel,
        riskScore: preScreen.riskScore,
        evidenceTypes: spec.evidenceFiles.map((f) => f.fileType),
        hasWarnings: preScreen.findings.some((f) => f.severity === 'warning' || f.severity === 'critical'),
        containsPii: Boolean(spec.context.containsPii),
        isOverdue,
        submitterId: spec.submitterId,
      },
      users
    );

    if (spec.stepOverrides) {
      resolvedSteps = resolvedSteps.map((st) => {
        const ov = spec.stepOverrides?.[st.order];
        if (!ov || !st.active) return st;
        return { ...st, ...ov };
      });
    }

    const currentStepOrder =
      spec.status === 'in_review' ? getNextPendingStepOrder(resolvedSteps) : null;

    insertSub.run(
      spec.id,
      spec.code,
      spec.checkId,
      spec.submitterId,
      spec.title,
      spec.summary,
      spec.cycleLabel,
      spec.dueDate,
      spec.submittedAt,
      spec.status,
      currentStepOrder,
      JSON.stringify(spec.context),
      JSON.stringify(spec.evidenceFiles),
      JSON.stringify(resolvedSteps),
      JSON.stringify(preScreen),
      spec.createdAt,
      spec.updatedAt
    );

    for (const h of spec.history) {
      insertHist.run(h.id, h.submissionId, h.stepOrder, h.stepName, h.actorId, h.action, h.comment, h.createdAt);
    }
  }

  const followUps: FollowUp[] = [
    {
      id: 'fu-01',
      code: 'FU-01',
      submissionId: 'sub-106',
      checkId: 'chk-vendor',
      title: 'Collect signed DPA addendum for Figma add-on',
      description:
        'Ops triage flagged missing Data Processing Addendum and final invoice receipt on the Q4 Figma Enterprise expansion.',
      severity: 'high',
      status: 'open',
      assigneeId: 'sam',
      createdById: 'elena',
      dueDate: isoDaysOffset(2),
      notes: [
        {
          id: 'n-1',
          authorId: 'elena',
          body: 'Requested signed DPA PDF from Figma account rep; upload once received.',
          createdAt: isoDaysOffset(-2),
        },
      ],
      createdAt: isoDaysOffset(-2),
      updatedAt: isoDaysOffset(-2),
      resolvedAt: null,
    },
    {
      id: 'fu-02',
      code: 'FU-02',
      submissionId: 'sub-102',
      checkId: 'chk-access',
      title: 'Verify MFA_BYPASS event & revoke temp contractor admin role',
      description:
        'Pre-screen flagged MFA_BYPASS on deploy-bot and elevated admin grant on temp-contractor in Q4 AWS audit log.',
      severity: 'critical',
      status: 'in_progress',
      assigneeId: 'priya',
      createdById: 'maya',
      dueDate: isoDaysOffset(1),
      notes: [
        {
          id: 'n-2',
          authorId: 'maya',
          body: 'Please confirm contractor role expiration ticket and explain staging deploy-bot bypass window.',
          createdAt: isoDaysOffset(-1),
        },
        {
          id: 'n-3',
          authorId: 'priya',
          body: 'Revoking temp-contractor today; CI bot uses short-lived OIDC token starting Friday.',
          createdAt: isoDaysOffset(0),
        },
      ],
      createdAt: isoDaysOffset(-1),
      updatedAt: isoDaysOffset(0),
      resolvedAt: null,
    },
    {
      id: 'fu-03',
      code: 'FU-03',
      submissionId: 'sub-107',
      checkId: 'chk-access',
      title: 'Re-upload Q4 ERP user list with full UTC timestamp',
      description: 'Export CSV screenshot omitted period end date and generation timestamp header.',
      severity: 'medium',
      status: 'awaiting_verification',
      assigneeId: 'arjun',
      createdById: 'elena',
      dueDate: isoDaysOffset(3),
      notes: [
        {
          id: 'n-4',
          authorId: 'arjun',
          body: 'NetSuite report scheduled for tonight with full header columns.',
          createdAt: isoDaysOffset(-1),
        },
      ],
      createdAt: isoDaysOffset(-2),
      updatedAt: isoDaysOffset(-1),
      resolvedAt: null,
    },
    {
      id: 'fu-04',
      code: 'FU-04',
      submissionId: 'sub-108',
      checkId: 'chk-expense',
      title: 'Overdue: upload December Buildkite CI receipt',
      description: 'Monthly expense check is 2 days past due date; upload invoice to close Dec ledger.',
      severity: 'medium',
      status: 'open',
      assigneeId: 'priya',
      createdById: 'arjun',
      dueDate: isoDaysOffset(1),
      notes: [],
      createdAt: isoDaysOffset(-2),
      updatedAt: isoDaysOffset(-2),
      resolvedAt: null,
    },
  ];

  const insertFu = db.prepare(`
    INSERT INTO followups (
      id, code, submission_id, check_id, title, description, severity, status,
      assignee_id, created_by_id, due_date, notes_json, created_at, updated_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const fu of followUps) {
    insertFu.run(
      fu.id,
      fu.code,
      fu.submissionId,
      fu.checkId,
      fu.title,
      fu.description,
      fu.severity,
      fu.status,
      fu.assigneeId,
      fu.createdById,
      fu.dueDate,
      JSON.stringify(fu.notes),
      fu.createdAt,
      fu.updatedAt,
      fu.resolvedAt
    );
  }
}
