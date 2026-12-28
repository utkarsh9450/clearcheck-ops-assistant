import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Receipt,
  ShieldAlert,
} from 'lucide-react';
import type { EvidenceFile } from '../types';
import { formatBytes } from './Badge';

const CRITICAL_LINE_RE = /\b(CRITICAL|FATAL|UNAUTHORIZED|BREACH|MFA_BYPASS|DISABLED_MFA|admin role granted|PRIVILEGE_ESCALATION)\b/i;
const WARN_LINE_RE = /\b(WARN|WARNING|ERROR|ACCESS_DENIED|FAILED_LOGIN|EXCEPTION|TIMEOUT|ALERT)\b/i;

function FileIcon({ type }: { type: EvidenceFile['fileType'] }) {
  switch (type) {
    case 'screenshot':
      return <ImageIcon className="h-4 w-4 text-plum-700" />;
    case 'audit_log':
      return <FileCode2 className="h-4 w-4 text-indigo-700" />;
    case 'receipt':
      return <Receipt className="h-4 w-4 text-emerald-700" />;
    case 'acknowledgement':
      return <CheckSquare className="h-4 w-4 text-teal-700" />;
    default:
      return <FileText className="h-4 w-4 text-slate-600" />;
  }
}

export function EvidencePreview({ files }: { files: EvidenceFile[] }) {
  const [selectedId, setSelectedId] = useState<string>(files[0]?.id ?? '');
  const [loadedText, setLoadedText] = useState<string | null>(null);

  useEffect(() => {
    if (!files.some((f) => f.id === selectedId)) {
      setSelectedId(files[0]?.id ?? '');
    }
  }, [files, selectedId]);

  const activeFile = files.find((f) => f.id === selectedId) ?? files[0];

  useEffect(() => {
    let cancelled = false;
    setLoadedText(null);
    if (!activeFile) return;

    const isText =
      activeFile.mimeType.startsWith('text/') ||
      /\.(log|txt|csv|json)$/i.test(activeFile.filename);

    if (isText) {
      fetch(activeFile.url)
        .then((r) => (r.ok ? r.text() : Promise.reject()))
        .then((txt) => {
          if (!cancelled) setLoadedText(txt);
        })
        .catch(() => {
          if (!cancelled && activeFile.textPreview) setLoadedText(activeFile.textPreview);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [activeFile]);

  if (files.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#D4CBD9] bg-[#FBF9FC] p-6 text-center text-sm text-[#6B5D77]">
        No evidence files attached yet.
      </div>
    );
  }

  const isImage =
    activeFile.mimeType.startsWith('image/') || /\.(svg|png|jpe?g|webp|gif)$/i.test(activeFile.filename);
  const isText =
    activeFile.mimeType.startsWith('text/') || /\.(log|txt|csv|json)$/i.test(activeFile.filename);

  const lines = (loadedText ?? activeFile.textPreview ?? '').split('\n');
  const anomalyCount = lines.filter((l) => CRITICAL_LINE_RE.test(l) || WARN_LINE_RE.test(l)).length;

  return (
    <div className="space-y-3">
      {/* File selector tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {files.map((f) => {
          const active = f.id === activeFile.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedId(f.id)}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                active
                  ? 'border-plum-300 bg-plum-50 text-plum-900 shadow-xs'
                  : 'border-[#E6E0EC] bg-white text-[#52455D] hover:bg-[#F8F5FA]'
              }`}
            >
              <FileIcon type={f.fileType} />
              <span className="max-w-[180px] truncate font-medium">{f.filename}</span>
              <span className="font-mono text-[10px] text-[#7E708A]">{formatBytes(f.sizeBytes)}</span>
            </button>
          );
        })}
      </div>

      {/* Viewer container */}
      <div className="overflow-hidden rounded-xl border border-[#E6E0EC] bg-white">
        <div className="flex items-center justify-between border-b border-[#EFEAF3] bg-[#FBF9FC] px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <FileIcon type={activeFile.fileType} />
            <span className="truncate font-semibold text-[#2A2031]">{activeFile.filename}</span>
            <span className="rounded bg-[#EFEAF3] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#5E4F6A]">
              {activeFile.fileType.replace('_', ' ')}
            </span>
            {isText && anomalyCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                <ShieldAlert className="h-3 w-3" />
                {anomalyCount} highlighted line{anomalyCount === 1 ? '' : 's'}
              </span>
            ) : null}
          </div>
          <a
            href={activeFile.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-plum-700 hover:bg-plum-50"
          >
            Open raw
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {isImage ? (
          <div className="flex items-center justify-center bg-[#F4F2F7] p-4">
            <img
              src={activeFile.url}
              alt={activeFile.filename}
              className="max-h-[340px] w-auto rounded-lg border border-[#DDD6E3] bg-white shadow-sm"
            />
          </div>
        ) : isText ? (
          <div className="max-h-[280px] overflow-auto bg-[#1B1621] p-3 font-mono text-[11.5px] leading-relaxed text-[#E7DFEE]">
            {lines.map((line, i) => {
              const isCritical = CRITICAL_LINE_RE.test(line);
              const isWarn = !isCritical && WARN_LINE_RE.test(line);
              return (
                <div
                  key={i}
                  className={`flex gap-3 rounded px-1.5 py-0.5 ${
                    isCritical
                      ? 'bg-rose-500/25 text-rose-100 ring-1 ring-rose-400/40'
                      : isWarn
                        ? 'bg-amber-500/20 text-amber-100'
                        : ''
                  }`}
                >
                  <span className="w-5 shrink-0 select-none text-right text-[#7E6E8B]">{i + 1}</span>
                  <span className="whitespace-pre-wrap break-all">{line}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-6 text-center text-xs text-[#6B5D77]">
            Preview not embedded for <span className="font-mono">{activeFile.mimeType}</span>. Use{' '}
            <strong>Open raw</strong> to inspect the file.
          </div>
        )}

        <div className="flex items-center justify-between border-t border-[#EFEAF3] bg-[#FBF9FC] px-3 py-1.5 font-mono text-[10px] text-[#7D6E89]">
          <span>SHA-256: {activeFile.sha256.slice(0, 18)}…</span>
          <span>{formatBytes(activeFile.sizeBytes)}</span>
        </div>
      </div>
    </div>
  );
}
