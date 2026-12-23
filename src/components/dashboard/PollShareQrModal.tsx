import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, QrCode, Share2, X } from 'lucide-react';
import type { CommunityPoll } from '../../types';
import { buildPollShareMessage } from '../../utils/pollVoting';

interface PollShareQrModalProps {
  poll: CommunityPoll | null;
  onClose: () => void;
}

export const PollShareQrModal: React.FC<PollShareQrModalProps> = ({ poll, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'link' | 'message' | null>(null);

  const shareKey = poll ? poll.customSlug?.trim() || poll.id : '';
  const shareUrl =
    poll && typeof window !== 'undefined'
      ? `${window.location.origin}/polls/${encodeURIComponent(shareKey)}`
      : '';
  const shareMessage = poll ? buildPollShareMessage(poll, shareUrl) : '';

  useEffect(() => {
    if (!poll || !shareUrl) {
      setQrDataUrl('');
      setQrError(null);
      return;
    }
    let cancelled = false;
    setQrError(null);
    QRCode.toDataURL(shareUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#052E16',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError('Could not generate QR code for this link.');
      });
    return () => {
      cancelled = true;
    };
  }, [poll, shareUrl]);

  if (!poll) return null;

  const copyText = (text: string, kind: 'link' | 'message') => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType((prev) => (prev === kind ? null : prev)), 1800);
    });
  };

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `poll-${shareKey.replace(/[^a-zA-Z0-9_-]/g, '_')}-qr.png`;
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Share poll QR code"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-500 site-card-radius p-5 sm:p-6 shadow-[0_8px_0_var(--ink-color)] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              Share Poll &amp; QR Code
            </p>
            <h3 className="font-poster text-xl sm:text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-tight mt-0.5 line-clamp-2">
              {poll.question}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="p-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-zinc-600 dark:text-zinc-300 hover:opacity-80 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center justify-center site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 gap-3">
          {qrError ? (
            <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{qrError}</p>
          ) : qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for ${poll.question}`}
              className="w-48 h-48 rounded-lg border-2 border-zinc-900/15 bg-white p-1"
            />
          ) : (
            <div className="w-48 h-48 flex items-center justify-center text-xs font-bold text-zinc-500">
              Generating QR...
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={downloadQr}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Save QR PNG
            </button>
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 hover:opacity-85"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Poll
            </a>
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Direct Poll Link
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 site-btn-radius border border-zinc-300 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 text-xs font-mono font-bold text-zinc-800 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="inline-flex items-center gap-1 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 cursor-pointer shrink-0"
            >
              {copiedType === 'link' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 inline-flex items-center gap-1">
              <Share2 className="w-3 h-3" />
              Discord / WhatsApp Share Text
            </label>
            <button
              type="button"
              onClick={() => copyText(shareMessage, 'message')}
              className="text-[11px] font-extrabold uppercase site-accent-text hover:underline cursor-pointer inline-flex items-center gap-1"
            >
              {copiedType === 'message' ? (
                <>
                  <Check className="w-3 h-3" />
                  Copied Message
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  Copy Message
                </>
              )}
            </button>
          </div>
          <pre className="site-surface-bg dark:bg-[#241A1F] border border-zinc-300 dark:border-zinc-600 site-btn-radius p-3 text-[11px] font-mono whitespace-pre-wrap break-words text-zinc-800 dark:text-zinc-200 max-h-32 overflow-y-auto">
            {shareMessage}
          </pre>
        </div>
      </div>
    </div>
  );
};
