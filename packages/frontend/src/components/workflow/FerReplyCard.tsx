'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, Trash2, Upload } from 'lucide-react';
import { DetailCard } from '../disclosures/SubmissionDetails';

interface FerReplyInfo {
  fileName: string;
  mimeType: string;
  uploadedAt: string;
}

interface Props {
  patentId: string;
  csrfToken: string;
  canEdit?: boolean;
  onChanged?: () => void;
}

export function FerReplyCard({ patentId, csrfToken, canEdit = true, onChanged }: Props) {
  const [ferReply, setFerReply] = useState<FerReplyInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/fer-reply`, { credentials: 'include' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setFerReply(body.ferReply ?? null);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [patentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpload = async (file: File) => {
    const lower = file.name.toLowerCase();
    const valid = lower.endsWith('.pdf') || lower.endsWith('.doc') || lower.endsWith('.docx');
    if (!valid) {
      setError('Please upload a PDF or Word (.doc, .docx) file.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const bytes = await file.arrayBuffer();
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/fer-reply`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-File-Name': file.name,
          'X-CSRF-Token': csrfToken
        },
        credentials: 'include',
        body: bytes
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || body.message || 'Could not upload FER Reply.');
        return;
      }
      await load();
      onChanged?.();
    } catch {
      setError('Network error uploading FER Reply.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    setError('');
    try {
      const res = await fetch(`/api/bff/patents/${encodeURIComponent(patentId)}/fer-reply/delete`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        credentials: 'include'
      });
      if (res.ok) {
        await load();
        onChanged?.();
      }
    } catch {
      setError('Network error removing FER Reply.');
    }
  };

  return (
    <DetailCard title="FER Reply (First Examination Report Response)" icon={<FileText className="w-4 h-4" />}>
      <div className="space-y-3 text-xs">
        <p className="text-gray-600">
          Upload the FER response (PDF or Word) addressing the Controller&apos;s queries. Once FER is resolved, move the case to <strong>Hearing</strong> to schedule a hearing date.
        </p>

        {error && (
          <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <p className="text-gray-500">Loading FER Reply...</p>
        ) : ferReply ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="min-w-0">
              <p className="font-semibold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">{ferReply.fileName}</span>
              </p>
              <p className="text-[11px] text-emerald-700 mt-0.5">
                Uploaded {new Date(ferReply.uploadedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={`/api/bff/patents/${encodeURIComponent(patentId)}/fer-reply/download`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand hover:bg-brand-hover text-white font-semibold rounded-lg transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 font-semibold rounded-lg transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>
        ) : canEdit ? (
          <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-gray-300 rounded-xl bg-gray-50/60 hover:border-brand cursor-pointer transition">
            <Upload className="w-4 h-4 text-gray-500" />
            <span className="font-semibold text-gray-700">{uploading ? 'Uploading...' : 'Upload FER Reply (PDF / Word)'}</span>
            <input
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUpload(f);
              }}
            />
          </label>
        ) : (
          <p className="text-gray-500">No FER Reply uploaded yet.</p>
        )}
      </div>
    </DetailCard>
  );
}
