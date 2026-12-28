export type Department =
  | 'Engineering'
  | 'Finance'
  | 'Security'
  | 'Operations'
  | 'People'
  | 'Product';

export type CheckCategory =
  | 'Access & Security'
  | 'Vendor Management'
  | 'Policy & Acknowledgements'
  | 'Finance & Receipts'
  | 'Recurring Ops';

export type EvidenceType =
  | 'screenshot'
  | 'audit_log'
  | 'receipt'
  | 'document'
  | 'acknowledgement';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type SubmissionStatus =
  | 'pending_submission'
  | 'overdue'
  | 'in_review'
  | 'changes_requested'
  | 'flagged'
  | 'approved';

export type StepStatus =
  | 'waiting'
  | 'pending'
  | 'approved'
  | 'flagged'
  | 'changes_requested'
  | 'skipped';

export type FollowUpStatus =
  | 'open'
  | 'in_progress'
  | 'awaiting_verification'
  | 'resolved'
  | 'dismissed';

export type RuleOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains';

export interface RuleCondition {
  field:
    | 'riskLevel'
    | 'riskScore'
    | 'amount'
    | 'vendorTier'
    | 'department'
    | 'evidenceType'
    | 'hasWarnings'
    | 'containsPii'
    | 'isOverdue';
  operator: RuleOperator;
  value: string | number | boolean | string[];
}

export interface ConditionGroup {
  match: 'all' | 'any';
  rules: RuleCondition[];
}

export interface DynamicApproverRule {
  id: string;
  label: string;
  condition: ConditionGroup;
  approverIds: string[];
}

export interface WorkflowStep {
  id: string;
  order: number;
  name: string;
  description: string;
  approverIds: string[];
  fallbackApproverId?: string;
  condition?: ConditionGroup;
  dynamicApproverRules?: DynamicApproverRule[];
  slaHours?: number;
}

export interface RequiredFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'boolean';
  required: boolean;
  options?: string[];
  placeholder?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  title: string;
  department: Department;
  avatarInitials: string;
  avatarColor: string;
  isCheckOwner: boolean;
  backupReviewerId?: string;
}

export interface OperationalCheck {
  id: string;
  code: string;
  title: string;
  description: string;
  category: CheckCategory;
  cadence: 'Weekly' | 'Monthly' | 'Quarterly' | 'One-time' | 'Event-driven';
  ownerId: string;
  evidenceTypes: EvidenceType[];
  requiredFields: RequiredFieldDef[];
  assignedSubmitterIds: string[];
  dueDays: number;
  status: 'active' | 'draft' | 'paused';
  cannedTemplates: string[];
  workflowSteps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceFile {
  id: string;
  filename: string;
  fileType: EvidenceType;
  mimeType: string;
  sizeBytes: number;
  url: string;
  sha256: string;
  uploadedAt: string;
  textPreview?: string;
}

export interface SubmissionContext {
  department: Department;
  amount?: number;
  vendorName?: string;
  vendorTier?: 'standard' | 'preferred' | 'critical';
  containsPii?: boolean;
  periodStart?: string;
  periodEnd?: string;
  acknowledged?: boolean;
  [key: string]: string | number | boolean | undefined;
}

export interface ResolvedStep {
  stepId: string;
  order: number;
  name: string;
  description: string;
  active: boolean;
  reason: string;
  approverIds: string[];
  originalApproverIds: string[];
  sodRerouted: boolean;
  sodNote?: string;
  dynamicRuleMatched?: string;
  status: StepStatus;
  slaHours?: number;
  decidedById?: string;
  decidedAt?: string;
  comment?: string;
}

export interface PreScreenFinding {
  id: string;
  severity: 'pass' | 'warning' | 'critical';
  category: 'completeness' | 'anomaly' | 'policy' | 'duplicate' | 'freshness' | 'comparison';
  title: string;
  detail: string;
}

export interface PreScreenResult {
  riskScore: number;
  riskLevel: RiskLevel;
  completenessScore: number;
  estimatedReviewSeconds: number;
  baselineReviewSeconds: number;
  suggestedAction: 'approve' | 'flag' | 'request_changes';
  summary: string;
  findings: PreScreenFinding[];
  diffHighlights: string[];
  autoDetectedTags: string[];
}

export interface ReviewHistoryEvent {
  id: string;
  submissionId: string;
  stepOrder: number | null;
  stepName: string;
  actorId: string;
  action:
    | 'submitted'
    | 'resubmitted'
    | 'approved_step'
    | 'approved_final'
    | 'flagged'
    | 'changes_requested'
    | 'comment'
    | 'followup_created'
    | 'followup_resolved'
    | 'sod_rerouted';
  comment: string;
  createdAt: string;
}

export interface Submission {
  id: string;
  code: string;
  checkId: string;
  submitterId: string;
  title: string;
  summary: string;
  cycleLabel: string;
  dueDate: string;
  submittedAt: string | null;
  status: SubmissionStatus;
  currentStepOrder: number | null;
  context: SubmissionContext;
  evidenceFiles: EvidenceFile[];
  resolvedSteps: ResolvedStep[];
  preScreen: PreScreenResult;
  reviewHistory: ReviewHistoryEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface FollowUpNote {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface FollowUp {
  id: string;
  code: string;
  submissionId: string;
  checkId: string;
  title: string;
  description: string;
  severity: RiskLevel;
  status: FollowUpStatus;
  assigneeId: string;
  createdById: string;
  dueDate: string;
  notes: FollowUpNote[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface WorkspaceStats {
  reviewQueueCount: number;
  submitTasksCount: number;
  myOpenFollowUpsCount: number;
  totalOpenFollowUpsCount: number;
  flaggedAndRiskyCount: number;
  overdueCount: number;
  estimatedMinutesSaved: number;
}

export interface WorkspaceData {
  currentUser: User;
  stats: WorkspaceStats;
  users: User[];
  checks: OperationalCheck[];
  submissions: Submission[];
  followUps: FollowUp[];
}

export interface SimulationResult {
  activeCount: number;
  skippedCount: number;
  sodTriggered: boolean;
  steps: ResolvedStep[];
}
