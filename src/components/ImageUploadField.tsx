import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatByteSize,
  isDataImageUrl,
  processLocalImageFile,
  type ImageCompressOptions,
} from '../utils/imageUpload';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  onChange: (newValue: string) => void;
  placeholder?: string;
  helperText?: string;
  compressOptions?: ImageCompressOptions;
  previewShape?: 'square' | 'circle' | 'banner';
  compact?: boolean;
  localHintText?: string;
}

export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
  label,
  value,
  onChange,
  placeholder = 'https://example.com/image.png or upload a local file',
  helperText,
  compressOptions,
  previewShape = 'square',
  compact = false,
  localHintText = 'Embedded directly for HTML Mail & uploaded as native file attachment on Discord',
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [fileMeta, setFileMeta] = useState<{
    fileName: string;
    width: number;
    height: number;
    approxBytes: number;
  } | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  const isLocalDataUrl = isDataImageUrl(value);

  const handleFileSelected = async (file: File | undefined | null) => {
    if (!file) return;
    setErrorText(null);
    setProcessing(true);
    try {
      const processed = await processLocalImageFile(file, compressOptions);
      setFileMeta({
        fileName: processed.fileName,
        width: processed.width,
        height: processed.height,
        approxBytes: processed.approxBytes,
      });
      onChange(processed.dataUrl);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Unable to load local image file.');
    } finally {
      setProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const droppedFile = e.dataTransfer?.files?.[0];
    if (droppedFile) {
      void handleFileSelected(droppedFile);
    }
  };

  const handleClear = () => {
    setErrorText(null);
    setFileMeta(null);
    setPreviewFailed(false);
    onChange('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          {value.trim() && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${
                isLocalDataUrl
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border-emerald-600/40'
                  : 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 border-sky-600/40'
              }`}
            >
              {isLocalDataUrl ? (
                <>
                  <CheckCircle2 className="w-3 h-3" />
                  Local File Ready
                </>
              ) : (
                <>
                  <Link2 className="w-3 h-3" />
                  Image URL
                </>
              )}
            </span>
          )}
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(false);
        }}
        onDrop={handleDrop}
        className={`site-btn-radius border-2 transition-colors ${
          dragActive
            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
            : 'site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F]'
        } ${compact ? 'p-2.5' : 'p-3'} space-y-2.5`}
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          {/* Hidden local file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            className="hidden"
          />

          {/* URL input or local file status */}
          <input
            type="text"
            value={isLocalDataUrl ? `[Local Image Uploaded] ${fileMeta?.fileName || 'custom-image'}` : value}
            readOnly={isLocalDataUrl}
            onChange={(e) => {
              setErrorText(null);
              setFileMeta(null);
              setPreviewFailed(false);
              onChange(e.target.value);
            }}
            placeholder={placeholder}
            className={`flex-1 min-w-[160px] site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs ${
              isLocalDataUrl
                ? 'font-mono font-bold text-emerald-700 dark:text-emerald-300'
                : 'text-zinc-900 dark:text-zinc-100'
            } focus:outline-none focus:ring-2 focus:ring-emerald-600`}
          />

          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase shadow-[0_2px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform whitespace-nowrap shrink-0"
          >
            {processing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5" />
            )}
            {value.trim() ? 'Replace File' : 'Upload File'}
          </button>

          {value.trim() && (
            <button
              type="button"
              onClick={handleClear}
              title="Remove image"
              className="p-1.5 site-btn-radius border-2 border-rose-600 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Live Preview & Drag-and-Drop Hint */}
        {value.trim() ? (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              {previewFailed ? (
                <div
                  className={`${
                    previewShape === 'banner'
                      ? 'h-12 w-24 rounded'
                      : `w-10 h-10 ${previewShape === 'circle' ? 'rounded-full' : 'rounded-lg'}`
                  } border-2 site-ink-border bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0`}
                >
                  <ImageIcon className="w-4 h-4 text-zinc-400" />
                </div>
              ) : previewShape === 'banner' ? (
                <img
                  src={value}
                  alt={label}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="h-12 w-24 rounded border-2 site-ink-border object-cover bg-zinc-900 shrink-0"
                />
              ) : (
                <img
                  src={value}
                  alt={label}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className={`w-10 h-10 ${
                    previewShape === 'circle' ? 'rounded-full' : 'rounded-lg'
                  } border-2 border-zinc-300/60 dark:border-zinc-600/60 object-contain bg-transparent shrink-0`}
                />
              )}
              <div className="min-w-0 text-[11px]">
                <p className="font-bold text-zinc-800 dark:text-zinc-200 truncate">
                  {isLocalDataUrl
                    ? fileMeta
                      ? `${fileMeta.fileName} (${fileMeta.width}×${fileMeta.height} · ${formatByteSize(
                          fileMeta.approxBytes
                        )})`
                      : `Local Embedded Image (${formatByteSize(Math.round((value.length * 3) / 4))})`
                    : value}
                </p>
                <p className="text-zinc-500 dark:text-zinc-400 text-[10px]">
                  {isLocalDataUrl
                    ? localHintText
                    : previewFailed
                      ? 'Preview could not load this URL — check the link or upload a local file'
                      : 'Loaded from image URL'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 site-accent-text shrink-0" />
              Drag &amp; drop a local PNG, JPG, WEBP, or GIF here, click{' '}
              <strong>Upload File</strong>, or paste an image URL.
            </span>
            <ImageIcon className="w-3.5 h-3.5 opacity-60 shrink-0" />
          </div>
        )}

        {errorText && (
          <p className="text-[11px] font-bold text-rose-700 dark:text-rose-400">{errorText}</p>
        )}
      </div>

      {helperText && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{helperText}</p>
      )}
    </div>
  );
};
