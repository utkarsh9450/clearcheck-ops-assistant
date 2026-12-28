import type {
  Department,
  EvidenceType,
  FollowUp,
  FollowUpStatus,
  OperationalCheck,
  RiskLevel,
  SimulationResult,
  Submission,
  WorkflowStep,
  WorkspaceData,
} from '../types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getWorkspace(userId: string): Promise<WorkspaceData> {
    return request<WorkspaceData>(`/api/workspace?userId=${encodeURIComponent(userId)}`);
  },

  resetDemo(): Promise<{ ok: boolean; message: string }> {
    return request('/api/admin/reset', { method: 'POST' });
  },

  createCheck(
    payload: Omit<OperationalCheck, 'id' | 'code' | 'createdAt' | 'updatedAt'>
  ): Promise<OperationalCheck> {
    return request('/api/checks', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateCheck(
    checkId: string,
    payload: Omit<OperationalCheck, 'id' | 'code' | 'createdAt' | 'updatedAt'>
  ): Promise<OperationalCheck> {
    return request(`/api/checks/${encodeURIComponent(checkId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  simulateRouting(
    workflowSteps: WorkflowStep[],
    scenario: {
      department: Department;
      amount?: number;
      vendorTier?: 'standard' | 'preferred' | 'critical';
      riskLevel: RiskLevel;
      riskScore: number;
      evidenceTypes: EvidenceType[];
      hasWarnings: boolean;
      containsPii: boolean;
      isOverdue: boolean;
      submitterId: string;
    }
  ): Promise<SimulationResult> {
    return request('/api/checks/simulate-routing', {
      method: 'POST',
      body: JSON.stringify({ workflowSteps, scenario }),
    });
  },

  submitEvidence(payload: {
    checkId: string;
    submitterId: string;
    title: string;
    summary: string;
    cycleLabel: string;
    context: Record<string, string | number | boolean | undefined>;
    evidenceUploads: Array<{
      filename: string;
      fileType: EvidenceType;
      mimeType: string;
      contentBase64?: string;
      textContent?: string;
    }>;
    existingSubmissionId?: string;
  }): Promise<Submission> {
    return request('/api/submissions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  reviewSubmission(
    submissionId: string,
    payload: {
      actorId: string;
      action: 'approve' | 'flag' | 'request_changes';
      comment: string;
      createFollowUp?: boolean;
      followUpTitle?: string;
      followUpAssigneeId?: string;
      followUpSeverity?: RiskLevel;
    }
  ): Promise<Submission> {
    return request(`/api/submissions/${encodeURIComponent(submissionId)}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  batchApprove(
    actorId: string,
    submissionIds: string[]
  ): Promise<{ approved: number; results: Array<{ id: string; ok: boolean; reason?: string }> }> {
    return request('/api/submissions/batch-approve', {
      method: 'POST',
      body: JSON.stringify({ actorId, submissionIds }),
    });
  },

  createFollowUp(payload: {
    submissionId: string;
    title: string;
    description: string;
    severity: RiskLevel;
    assigneeId: string;
    createdById: string;
    dueDays?: number;
  }): Promise<FollowUp> {
    return request('/api/followups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateFollowUp(
    followUpId: string,
    payload: {
      status?: FollowUpStatus;
      assigneeId?: string;
      severity?: RiskLevel;
      note?: string;
      actorId?: string;
    }
  ): Promise<FollowUp> {
    return request(`/api/followups/${encodeURIComponent(followUpId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};
