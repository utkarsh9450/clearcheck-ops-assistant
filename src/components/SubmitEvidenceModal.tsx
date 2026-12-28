import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileUp,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { EvidenceType, OperationalCheck, Submission, User } from '../types';

interface PendingUpload {
  id: string;
  filename: string;
  fileType: EvidenceType;
  mimeType: string;
  contentBase64?: string;
  textContent?: string;
  sizeBytes: number;
}

const SAMPLE_CLEAN_LOG = [
  '2026-12-21T09:00:01Z [INFO] audit-export status=OK mfa=verified users=14',
  '2026-12-21T09:00:03Z [INFO] admin-check role=owner mfa=active last_review=Q4-2026',
  '2026-12-21T09:00:05Z [INFO] export-complete checksum=verified',
].join('\n');

const SAMPLE_RISKY_LOG = [
  '2026-12-21T10:12:44Z [INFO] iam user=ops-lead action=LOGIN_SUCCESS mfa=verified',
  '2026-12-21T10:15:19Z [WARN] iam user=temp-vendor action=MFA_BYPASS source=203.0.113.44',
  '2026-12-21T10:16:02Z [ALERT] iam user=temp-vendor admin role granted on prod-billing',
].join('\n');

export function SubmitEvidenceModal({
  checks,
  initialCheck,
  existingSubmission,
  currentUser,
  onClose,
  onSubmitted,
}: {
  checks: OperationalCheck[];
  initialCheck: OperationalCheck;
  existingSubmission?: Submission;
  currentUser: User;
  onClose: () => void;
  onSubmitted: (sub: Submission) => void;
}) {
  const [selectedCheckId, setSelectedCheckId] = useState(initialCheck.id);
  const check = useMemo(
    () => checks.find((c) => c.id === selectedCheckId) ?? initialCheck,
    [checks, selectedCheckId, initialCheck]
  );

  const [title, setTitle] = useState(
    existingSubmission?.title ?? `${check.title} — Dec 2026`
  );
  const [summary, setSummary] = useState(existingSubmission?.summary ?? '');
  const [cycleLabel, setCycleLabel] = useState(existingSubmission?.cycleLabel ?? 'Q4 2026');
  const [fieldValues, setFieldValues] = useState<Record<string, string | number | boolean>>(() => {
    const init: Record<string, string | number | boolean> = {};
    if (existingSubmission) {
      for (const [k, v] of Object.entries(existingSubmission.context)) {
        if (v !== undefined) init[k] = v;
      }
    }
    return init;
  });
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const parsed: PendingUpload[] = [];
    for (const file of files) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const defaultType: EvidenceType = /\.(log|txt|csv|json)$/i.test(file.name)
        ? 'audit_log'
        : /\.(png|jpe?g|webp|svg)$/i.test(file.name)
          ? 'screenshot'
          : check.evidenceTypes[0] ?? 'document';

      parsed.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        filename: file.name,
        fileType: defaultType,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: dataUrl,
        sizeBytes: file.size,
      });
    }
    setUploads((prev) => [...prev, ...parsed]);
    e.target.value = '';
  };

  const addSampleLog = (risky: boolean) => {
    const content = risky ? SAMPLE_RISKY_LOG : SAMPLE_CLEAN_LOG;
    setUploads((prev) => [
      ...prev,
      {
        id: `sample-${Date.now()}`,
        filename: risky ? 'sample-anomalous-access.log' : 'sample-clean-audit.log',
        fileType: check.evidenceTypes.includes('audit_log') ? 'audit_log' : check.evidenceTypes[0],
        mimeType: 'text/plain',
        textContent: content,
        sizeBytes: content.length,
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const sub = await api.submitEvidence({
        checkId: check.id,
        submitterId: currentUser.id,
        title: title.trim() || `${check.title} Submission`,
        summary: summary.trim(),
        cycleLabel: cycleLabel.trim() || 'Q4 2026',
        context: {
          ...fieldValues,
          department: currentUser.department,
        },
        evidenceUploads: uploads.map((u) => ({
          filename: u.filename,
          fileType: u.fileType,
          mimeType: u.mimeType,
          contentBase64: u.contentBase64,
          textContent: u.textContent,
        })),
        existingSubmissionId: existingSubmission?.id,
      });
      onSubmitted(sub);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D1622]/45 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#DFD8E6] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#EFEAF3] bg-[#FBF9FC] px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-[#1D1622]">
              {existingSubmission ? `Resubmit ${existingSubmission.code}` : 'Submit Operational Evidence'}
            </h2>
            <p className="text-xs text-[#6B5D77]">
              Submitting as <strong>{currentUser.name}</strong> ({currentUser.department}) ·
              Pre-screening & conditional routing run automatically on submit.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6F617C] hover:bg-[#EFEAF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#473B52]">
                Operational Check
              </label>
              <select
                value={selectedCheckId}
                disabled={Boolean(existingSubmission)}
                onChange={(e) => {
                  setSelectedCheckId(e.target.value);
                  const next = checks.find((c) => c.id === e.target.value);
                  if (next) setTitle(`${next.title} — Dec 2026`);
                }}
                className="w-full rounded-xl border border-[#DDD6E3] bg-white px-3 py-2 text-sm text-[#1D1622] outline-none focus:border-plum-500 disabled:bg-[#F5F2F8]"
              >
                {checks.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#473B52]">Cycle</label>
              <input
                value={cycleLabel}
                onChange={(e) => setCycleLabel(e.target.value)}
                className="w-full rounded-xl border border-[#DDD6E3] px-3 py-2 text-sm outline-none focus:border-plum-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#473B52]">Submission Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-[#DDD6E3] px-3 py-2 text-sm outline-none focus:border-plum-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#473B52]">Context / Notes for Reviewer</label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Briefly explain anything unusual (e.g., vendor tier upgrade, temporary access)..."
              className="w-full rounded-xl border border-[#DDD6E3] px-3 py-2 text-sm outline-none focus:border-plum-500"
            />
          </div>

          {/* Dynamic Required Metadata Fields */}
          {check.requiredFields.length > 0 ? (
            <div className="rounded-xl border border-[#EAE4F0] bg-[#FCFBFE] p-3.5">
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#6D5E79]">
                Check Context Fields (drives multi-step routing)
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {check.requiredFields.map((field) => {
                  const val = fieldValues[field.key];
                  return (
                    <div key={field.key}>
                      {field.type === 'boolean' ? (
                        <label className="mt-5 flex cursor-pointer items-center gap-2 text-xs font-medium text-[#2F2438]">
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) =>
                              setFieldValues((p) => ({ ...p, [field.key]: e.target.checked }))
                            }
                            className="h-4 w-4 rounded border-[#CBC1D4] accent-plum-700"
                          />
                          {field.label}
                          {field.required ? <span className="text-rose-600">*</span> : null}
                        </label>
                      ) : field.type === 'select' ? (
                        <>
                          <label className="mb-1 block text-xs font-medium text-[#4A3D55]">
                            {field.label}
                            {field.required ? <span className="text-rose-600"> *</span> : null}
                          </label>
                          <select
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setFieldValues((p) => ({ ...p, [field.key]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-plum-500"
                          >
                            <option value="">Select…</option>
                            {(field.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </>
                      ) : (
                        <>
                          <label className="mb-1 block text-xs font-medium text-[#4A3D55]">
                            {field.label}
                            {field.required ? <span className="text-rose-600"> *</span> : null}
                          </label>
                          <input
                            type={field.type}
                            value={String(val ?? '')}
                            placeholder={field.placeholder}
                            onChange={(e) =>
                              setFieldValues((p) => ({
                                ...p,
                                [field.key]:
                                  field.type === 'number'
                                    ? e.target.value === ''
                                      ? ''
                                      : Number(e.target.value)
                                    : e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-[#DDD6E3] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-plum-500"
                          />
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Evidence File Uploader + Demo Log Generators */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#473B52]">
                Evidence Files ({check.evidenceTypes.join(', ')})
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addSampleLog(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <Sparkles className="h-3 w-3" />
                  + Clean sample log
                </button>
                <button
                  type="button"
                  onClick={() => addSampleLog(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
                >
                  <AlertTriangle className="h-3 w-3" />
                  + Risky sample log
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D6CDDF] bg-[#FBF9FC] p-5 text-center transition hover:border-plum-400 hover:bg-plum-50/40">
              <FileUp className="h-6 w-6 text-plum-600" />
              <span className="mt-1.5 text-xs font-semibold text-[#2C2135]">
                Click to upload screenshots, receipts, PDFs, or audit logs
              </span>
              <span className="mt-0.5 text-[11px] text-[#7A6C86]">
                Stored locally in SQLite + uploads directory · SHA-256 deduplication enabled
              </span>
              <input type="file" multiple onChange={handleFileChange} className="hidden" />
            </label>

            {uploads.length > 0 ? (
              <div className="space-y-1.5">
                {uploads.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E0EC] bg-white px-3 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium text-[#2A2031]">{u.filename}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <select
                        value={u.fileType}
                        onChange={(e) =>
                          setUploads((prev) =>
                            prev.map((x) =>
                              x.id === u.id ? { ...x, fileType: e.target.value as EvidenceType } : x
                            )
                          )
                        }
                        className="rounded border border-[#DDD6E3] px-1.5 py-0.5 text-[11px]"
                      >
                        <option value="screenshot">screenshot</option>
                        <option value="audit_log">audit_log</option>
                        <option value="receipt">receipt</option>
                        <option value="document">document</option>
                        <option value="acknowledgement">acknowledgement</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setUploads((prev) => prev.filter((x) => x.id !== u.id))}
                        className="text-[#8E809B] hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#EFEAF3] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#DDD6E3] px-4 py-2 text-xs font-semibold text-[#51445C] hover:bg-[#F5F2F8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-plum-700 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-plum-800 disabled:opacity-60"
            >
              {submitting ? 'Running pre-screen & routing…' : 'Submit & Run Pre-Screen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
