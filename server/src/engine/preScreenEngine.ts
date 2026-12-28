import type {
  EvidenceFile,
  OperationalCheck,
  PreScreenFinding,
  PreScreenResult,
  RiskLevel,
  SubmissionContext,
} from '../types.js';

export interface PreScreenInput {
  check: OperationalCheck;
  context: SubmissionContext;
  evidenceFiles: EvidenceFile[];
  dueDate: string;
  submittedAt: string | null;
  existingFileHashes?: string[];
  previousApprovedSubmission?: {
    cycleLabel: string;
    amount?: number;
    fileCount: number;
    riskScore: number;
    summary: string;
  } | null;
}

const LOG_ANOMALY_PATTERNS: Array<{ pattern: RegExp; weight: number; label: string }> = [
  { pattern: /\b(CRITICAL|FATAL|UNAUTHORIZED|BREACH|PRIVILEGE_ESCALATION)\b/i, weight: 28, label: 'critical security keyword' },
  { pattern: /\b(FAILED_LOGIN|ACCESS_DENIED|MFA_BYPASS|DISABLED_MFA)\b/i, weight: 20, label: 'authentication anomaly' },
  { pattern: /\b(ERROR|DENIED|TIMEOUT|EXCEPTION)\b/i, weight: 8, label: 'error entry' },
  { pattern: /\b(admin|root)\b.*\b(granted|elevated|added)\b/i, weight: 18, label: 'privileged access grant' },
];

export function scoreToRiskLevel(score: number): RiskLevel {
  if (score >= 70) return 'critical';
  if (score >= 45) return 'high';
  if (score >= 22) return 'medium';
  return 'low';
}

/**
 * Deterministic, rule-based pre-screening assistant that reduces reviewer time
 * by checking completeness, validating evidence files, scanning audit logs,
 * detecting duplicates, comparing to prior cycle baselines, and suggesting an action.
 */
export function runPreScreen(input: PreScreenInput): PreScreenResult {
  const {
    check,
    context,
    evidenceFiles,
    dueDate,
    submittedAt,
    existingFileHashes = [],
    previousApprovedSubmission,
  } = input;

  const findings: PreScreenFinding[] = [];
  const diffHighlights: string[] = [];
  const autoDetectedTags: string[] = [];

  let riskScore = 8; // low baseline noise
  let completedChecks = 0;
  let totalChecks = 0;

  // 1. Evidence presence & type coverage
  totalChecks += 1;
  if (evidenceFiles.length === 0) {
    riskScore += 32;
    findings.push({
      id: 'ev-missing',
      severity: 'critical',
      category: 'completeness',
      title: 'No evidence files attached',
      detail: `Expected at least one file (${check.evidenceTypes.join(', ')}).`,
    });
  } else {
    completedChecks += 1;
    const matchedTypes = check.evidenceTypes.filter((t) =>
      evidenceFiles.some((f) => f.fileType === t)
    );
    const missingTypes = check.evidenceTypes.filter((t) => !matchedTypes.includes(t));

    if (missingTypes.length === 0) {
      findings.push({
        id: 'ev-types-ok',
        severity: 'pass',
        category: 'completeness',
        title: `All required evidence types present (${evidenceFiles.length} file${evidenceFiles.length > 1 ? 's' : ''})`,
        detail: `Covered: ${matchedTypes.join(', ')}.`,
      });
    } else {
      riskScore += 12;
      findings.push({
        id: 'ev-types-partial',
        severity: 'warning',
        category: 'completeness',
        title: 'Missing recommended evidence type',
        detail: `Still missing: ${missingTypes.join(', ')}. Received: ${evidenceFiles.map((f) => f.fileType).join(', ')}.`,
      });
    }
  }

  // 2. Required metadata fields
  for (const field of check.requiredFields) {
    if (!field.required) continue;
    totalChecks += 1;
    const value = context[field.key];
    const present =
      value !== undefined &&
      value !== null &&
      String(value).trim() !== '' &&
      (field.type !== 'boolean' || value === true);

    if (present) {
      completedChecks += 1;
    } else {
      riskScore += 14;
      findings.push({
        id: `field-missing-${field.key}`,
        severity: 'warning',
        category: 'completeness',
        title: `Missing required field: ${field.label}`,
        detail: `Submitter did not complete "${field.label}" before submitting.`,
      });
    }
  }

  if (totalChecks > 1 && completedChecks === totalChecks) {
    findings.push({
      id: 'fields-complete',
      severity: 'pass',
      category: 'completeness',
      title: 'All required checklist fields completed',
      detail: `${completedChecks}/${totalChecks} required items verified automatically.`,
    });
  }

  // 3. Duplicate file detection via SHA-256 hash
  const duplicateFiles = evidenceFiles.filter(
    (f) => f.sha256 && existingFileHashes.includes(f.sha256)
  );
  if (duplicateFiles.length > 0) {
    riskScore += 28;
    autoDetectedTags.push('duplicate-evidence');
    findings.push({
      id: 'dup-hash',
      severity: 'critical',
      category: 'duplicate',
      title: 'Duplicate evidence file detected',
      detail: `${duplicateFiles.map((f) => f.filename).join(', ')} matches a file hash from another submission. Verify freshness.`,
    });
  }

  // 4. Freshness & SLA check
  const referenceTime = submittedAt ? new Date(submittedAt).getTime() : Date.now();
  const dueTime = new Date(dueDate).getTime();
  if (referenceTime > dueTime) {
    const daysLate = Math.max(1, Math.round((referenceTime - dueTime) / 86_400_000));
    riskScore += Math.min(20, 6 + daysLate * 2);
    autoDetectedTags.push('overdue');
    findings.push({
      id: 'freshness-late',
      severity: 'warning',
      category: 'freshness',
      title: `Submitted ${daysLate} day${daysLate > 1 ? 's' : ''} past due date`,
      detail: `Due date was ${new Date(dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`,
    });
  } else if (submittedAt) {
    findings.push({
      id: 'freshness-ok',
      severity: 'pass',
      category: 'freshness',
      title: 'Submitted on time',
      detail: 'Evidence was received before the cycle deadline.',
    });
  }

  // 5. Financial & vendor context checks
  if (typeof context.amount === 'number' && context.amount > 0) {
    if (context.amount >= 10000) {
      riskScore += 26;
      autoDetectedTags.push('high-value');
      findings.push({
        id: 'amt-high',
        severity: 'warning',
        category: 'policy',
        title: `High-value amount: $${context.amount.toLocaleString()}`,
        detail: 'Exceeds $10,000 executive threshold — verify budget approval and invoice match.',
      });
    } else if (context.amount >= 1000) {
      riskScore += 12;
      autoDetectedTags.push('finance-review');
      findings.push({
        id: 'amt-mid',
        severity: 'pass',
        category: 'policy',
        title: `Finance review threshold reached ($${context.amount.toLocaleString()})`,
        detail: 'Multi-step Finance approval is automatically included in this workflow.',
      });
    }
  }

  if (context.vendorTier === 'critical') {
    riskScore += 18;
    autoDetectedTags.push('critical-vendor');
    findings.push({
      id: 'vendor-critical',
      severity: 'warning',
      category: 'policy',
      title: 'Critical-tier vendor',
      detail: `${context.vendorName ?? 'Vendor'} is classified as critical tier. Extra security validation recommended.`,
    });
  }

  if (context.containsPii) {
    riskScore += 18;
    autoDetectedTags.push('contains-pii');
    findings.push({
      id: 'pii-flag',
      severity: 'warning',
      category: 'policy',
      title: 'Submission touches sensitive / PII data',
      detail: 'Confirm data minimization and redaction on attached screenshots or exports.',
    });
  }

  // 6. Audit log & text evidence scanning
  let logAnomalyHits = 0;
  for (const file of evidenceFiles) {
    if (!file.textPreview) continue;
    for (const rule of LOG_ANOMALY_PATTERNS) {
      const matches = file.textPreview.match(new RegExp(rule.pattern.source, 'gi'));
      if (matches && matches.length > 0) {
        logAnomalyHits += 1;
        riskScore += Math.min(rule.weight, 30);
        autoDetectedTags.push('log-anomaly');
        findings.push({
          id: `log-${file.id}-${logAnomalyHits}`,
          severity: rule.weight >= 20 ? 'critical' : 'warning',
          category: 'anomaly',
          title: `Detected ${matches.length} ${rule.label} match${matches.length > 1 ? 'es' : ''} in ${file.filename}`,
          detail: `Sample match: "${matches[0]}" — inspect highlighted lines in the Evidence Viewer.`,
        });
      }
    }
  }

  if (
    evidenceFiles.some((f) => f.fileType === 'audit_log') &&
    logAnomalyHits === 0
  ) {
    findings.push({
      id: 'log-clean',
      severity: 'pass',
      category: 'anomaly',
      title: 'Audit log scan found no anomalous events',
      detail: 'Scanned for MFA bypass, failed logins, critical errors, and unexpected role grants.',
    });
  }

  // 7. Prior cycle comparison (cuts reviewer time massively!)
  if (previousApprovedSubmission) {
    const fileDelta = evidenceFiles.length - previousApprovedSubmission.fileCount;
    if (fileDelta === 0) {
      diffHighlights.push(`Same attachment count (${evidenceFiles.length}) as ${previousApprovedSubmission.cycleLabel}`);
    } else if (fileDelta > 0) {
      diffHighlights.push(`+${fileDelta} attachment(s) compared to ${previousApprovedSubmission.cycleLabel}`);
    } else {
      diffHighlights.push(`${fileDelta} fewer attachment(s) than ${previousApprovedSubmission.cycleLabel}`);
      riskScore += 10;
      findings.push({
        id: 'diff-fewer-files',
        severity: 'warning',
        category: 'comparison',
        title: `Fewer files than prior cycle (${previousApprovedSubmission.cycleLabel})`,
        detail: `Received ${evidenceFiles.length} file(s) vs ${previousApprovedSubmission.fileCount} last cycle.`,
      });
    }

    if (
      typeof context.amount === 'number' &&
      typeof previousApprovedSubmission.amount === 'number' &&
      previousApprovedSubmission.amount > 0
    ) {
      const pct = Math.round(
        ((context.amount - previousApprovedSubmission.amount) / previousApprovedSubmission.amount) * 100
      );
      if (Math.abs(pct) >= 25) {
        riskScore += pct > 0 ? 14 : 4;
        diffHighlights.push(
          `Amount ${pct > 0 ? '+' : ''}${pct}% vs ${previousApprovedSubmission.cycleLabel} ($${previousApprovedSubmission.amount.toLocaleString()} → $${context.amount.toLocaleString()})`
        );
      } else {
        diffHighlights.push(
          `Amount consistent with ${previousApprovedSubmission.cycleLabel} (${pct > 0 ? '+' : ''}${pct}%)`
        );
      }
    }
  } else {
    diffHighlights.push('First recorded cycle for this check (no prior baseline yet)');
  }

  // Clamp scores
  const clampedRisk = Math.min(100, Math.max(0, Math.round(riskScore)));
  const riskLevel = scoreToRiskLevel(clampedRisk);
  const completenessScore = totalChecks > 0 ? Math.round((completedChecks / totalChecks) * 100) : 100;

  // Determine suggested reviewer action
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  let suggestedAction: PreScreenResult['suggestedAction'] = 'approve';
  if (evidenceFiles.length === 0 || (completenessScore < 75 && criticalCount === 0)) {
    suggestedAction = 'request_changes';
  } else if (criticalCount > 0 || riskLevel === 'high' || riskLevel === 'critical') {
    suggestedAction = 'flag';
  } else if (warningCount >= 2) {
    suggestedAction = 'request_changes';
  }

  // Estimated review time savings
  const baselineReviewSeconds = 180 + evidenceFiles.length * 75;
  const estimatedReviewSeconds =
    suggestedAction === 'approve' ? 35 : suggestedAction === 'request_changes' ? 65 : 110;

  const summary =
    suggestedAction === 'approve'
      ? `Low risk (${clampedRisk}/100) and ${completenessScore}% complete. No anomalies detected — ready for quick verification.`
      : suggestedAction === 'request_changes'
        ? `Incomplete evidence (${completenessScore}% complete, ${warningCount + criticalCount} issue${warningCount + criticalCount === 1 ? '' : 's'}). Recommend requesting missing details.`
        : `Elevated risk (${clampedRisk}/100) with ${criticalCount} critical finding${criticalCount === 1 ? '' : 's'}. Review flagged highlights and consider opening a follow-up.`;

  return {
    riskScore: clampedRisk,
    riskLevel,
    completenessScore,
    estimatedReviewSeconds,
    baselineReviewSeconds,
    suggestedAction,
    summary,
    findings,
    diffHighlights,
    autoDetectedTags: [...new Set(autoDetectedTags)],
  };
}
