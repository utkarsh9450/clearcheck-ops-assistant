import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  GitBranch,
  Inbox,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  UploadCloud,
} from 'lucide-react';
import { api } from './api/client';
import type { OperationalCheck, Submission, WorkspaceData } from './types';
import { Avatar } from './components/Badge';
import { ChecksBuilderView } from './components/ChecksBuilderView';
import { FollowUpsView } from './components/FollowUpsView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { SubmitEvidenceModal } from './components/SubmitEvidenceModal';
import { UnifiedInboxView } from './components/UnifiedInboxView';

type Tab = 'inbox' | 'review' | 'checks' | 'followups';

interface ToastState {
  message: string;
  tone: 'success' | 'warn' | 'error';
}

export function App() {
  const [activeUserId, setActiveUserId] = useState<string>('priya');
  const [activeTab, setActiveTab] = useState<Tab>('inbox');
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [focusedSubmissionId, setFocusedSubmissionId] = useState<string | null>(null);
  const [submitModal, setSubmitModal] = useState<{
    check: OperationalCheck;
    existing?: Submission;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadWorkspace = useCallback(async (userId: string) => {
    try {
      setError(null);
      const data = await api.getWorkspace(userId);
      setWorkspace(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach ClearCheck API');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(activeUserId);
  }, [activeUserId, loadWorkspace]);

  const handleOpenReview = (submissionId: string) => {
    setFocusedSubmissionId(submissionId);
    setActiveTab('review');
  };

  const handleResetDemo = async () => {
    try {
      await api.resetDemo();
      await loadWorkspace(activeUserId);
      showToast('Demo data reset to initial seed state.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed', 'error');
    }
  };

  if (loading && !workspace) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F7F6F9]">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-plum-200 border-t-plum-700" />
          <p className="mt-3 text-sm font-medium text-[#5A4B66]">Loading ClearCheck workspace…</p>
        </div>
      </div>
    );
  }

  if (error && !workspace) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F7F6F9] p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-600" />
          <h2 className="mt-2 text-base font-bold text-[#1D1622]">Backend Unavailable</h2>
          <p className="mt-1 text-xs text-[#6B5D77]">{error}</p>
          <p className="mt-2 text-xs text-[#6B5D77]">
            Make sure the server is running via <code className="font-mono">npm run dev</code>.
          </p>
          <button
            type="button"
            onClick={() => void loadWorkspace(activeUserId)}
            className="mt-4 rounded-xl bg-plum-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!workspace) return null;

  const { currentUser, stats, users, checks } = workspace;

  const navItems: Array<{ id: Tab; label: string; icon: React.ReactNode; badge?: number }> = [
    {
      id: 'inbox',
      label: 'My Inbox',
      icon: <Inbox className="h-4 w-4" />,
      badge: stats.reviewQueueCount + stats.submitTasksCount + stats.myOpenFollowUpsCount,
    },
    {
      id: 'review',
      label: 'Review Queue',
      icon: <ClipboardCheck className="h-4 w-4" />,
      badge: stats.reviewQueueCount,
    },
    {
      id: 'checks',
      label: 'Checks & Workflows',
      icon: <GitBranch className="h-4 w-4" />,
    },
    {
      id: 'followups',
      label: 'Risks & Follow-ups',
      icon: <Flag className="h-4 w-4" />,
      badge: stats.totalOpenFollowUpsCount,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F9]">
      {/* Top Application Header */}
      <header className="sticky top-0 z-30 border-b border-[#E6E0EC] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand + Nav */}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className="flex items-center gap-2.5 text-left"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-plum-700 text-white shadow-xs">
                <ShieldCheck className="h-4.5 w-4.5" />
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight text-[#1D1622]">
                  ClearCheck
                </span>
                <span className="block text-[10px] font-medium text-[#7B6D87]">
                  Evidence & Risk Assistant
                </span>
              </div>
            </button>

            <nav className="flex flex-wrap items-center gap-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'review') setFocusedSubmissionId(null);
                      setActiveTab(item.id);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-plum-100 text-plum-900'
                        : 'text-[#5C4E69] hover:bg-[#F4F0F8] hover:text-[#1D1622]'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active ? 'bg-plum-700 text-white' : 'bg-[#EAE4F0] text-[#4E4059]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Controls: Persona Switcher + Reset */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleResetDemo}
              title="Reset demo SQLite database"
              className="hidden items-center gap-1 rounded-lg border border-[#E4DCEB] px-2.5 py-1.5 text-[11px] font-medium text-[#665872] hover:bg-[#F5F2F8] sm:inline-flex"
            >
              <RefreshCw className="h-3 w-3" />
              Reset Demo
            </button>

            <div className="flex items-center gap-2 rounded-xl border border-[#DFD6E8] bg-[#FBF9FC] px-2.5 py-1">
              <Avatar user={currentUser} size="sm" />
              <div className="flex flex-col leading-tight">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#7E6F8B]">
                  Acting As (Dual-Role Demo)
                </span>
                <select
                  value={activeUserId}
                  onChange={(e) => setActiveUserId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[#1D1622] outline-none"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {u.department}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Compact Metrics Ribbon */}
      <div className="border-b border-[#EAE4F0] bg-white">
        <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-3 px-4 py-2.5 sm:grid-cols-5 sm:px-6">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-plum-700" />
            <div className="leading-tight">
              <span className="text-xs font-bold text-[#1D1622]">{stats.reviewQueueCount}</span>
              <span className="ml-1 text-[11px] text-[#6B5D77]">awaiting my review</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-teal-700" />
            <div className="leading-tight">
              <span className="text-xs font-bold text-[#1D1622]">{stats.submitTasksCount}</span>
              <span className="ml-1 text-[11px] text-[#6B5D77]">my submit tasks</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            <div className="leading-tight">
              <span className="text-xs font-bold text-[#1D1622]">{stats.flaggedAndRiskyCount}</span>
              <span className="ml-1 text-[11px] text-[#6B5D77]">flagged / high-risk</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <div className="leading-tight">
              <span className="text-xs font-bold text-[#1D1622]">{stats.overdueCount}</span>
              <span className="ml-1 text-[11px] text-[#6B5D77]">overdue checks</span>
            </div>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <TrendingDown className="h-4 w-4 text-emerald-600" />
            <div className="leading-tight">
              <span className="text-xs font-bold text-emerald-700">
                ~{stats.estimatedMinutesSaved} min
              </span>
              <span className="ml-1 text-[11px] text-[#6B5D77]">est. review time saved</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {activeTab === 'inbox' ? (
          <UnifiedInboxView
            workspace={workspace}
            onOpenReview={handleOpenReview}
            onOpenSubmit={(check, existing) => setSubmitModal({ check, existing })}
            onOpenFollowUps={() => setActiveTab('followups')}
          />
        ) : activeTab === 'review' ? (
          <ReviewQueueView
            workspace={workspace}
            initialSelectedId={focusedSubmissionId}
            onMutated={() => loadWorkspace(activeUserId)}
            onToast={showToast}
          />
        ) : activeTab === 'checks' ? (
          <ChecksBuilderView
            workspace={workspace}
            onMutated={() => loadWorkspace(activeUserId)}
            onOpenSubmit={(check) => setSubmitModal({ check })}
            onToast={showToast}
          />
        ) : (
          <FollowUpsView
            workspace={workspace}
            onMutated={() => loadWorkspace(activeUserId)}
            onOpenSubmission={handleOpenReview}
            onToast={showToast}
          />
        )}
      </main>

      {/* Submit Evidence Modal */}
      {submitModal ? (
        <SubmitEvidenceModal
          checks={checks}
          initialCheck={submitModal.check}
          existingSubmission={submitModal.existing}
          currentUser={currentUser}
          onClose={() => setSubmitModal(null)}
          onSubmitted={async (sub) => {
            setSubmitModal(null);
            await loadWorkspace(activeUserId);
            showToast(
              `Submitted ${sub.code} — Pre-screen risk: ${sub.preScreen.riskLevel.toUpperCase()} (${sub.preScreen.riskScore})`,
              'success'
            );
            setFocusedSubmissionId(sub.id);
            setActiveTab('review');
          }}
        />
      ) : null}

      {/* Floating Toast */}
      {toast ? (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.tone === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-800'
              : toast.tone === 'warn'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      ) : null}
    </div>
  );
}

export default App;
