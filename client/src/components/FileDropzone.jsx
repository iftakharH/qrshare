import React, { useRef, useState } from 'react';
import { X, AlertCircle, Plus, UploadCloud } from 'lucide-react';
import { MAX_FILE_SIZE, MAX_FILES } from '../lib/protocol.js';
import { formatBytes } from '../lib/format.js';

/**
 * Multi-file selector (drag & drop or click). Controlled: files / onFilesChange.
 */
export function FileDropzone({ files = [], onFilesChange, disabled = false }) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [sizeError, setSizeError] = useState(null);
  const inputRef = useRef(null);

  const addFiles = (incoming) => {
    const list = Array.from(incoming || []);
    if (!list.length) return;
    const tooBig = list.find((f) => f.size > MAX_FILE_SIZE);
    if (tooBig) {
      setSizeError(`"${tooBig.name}" exceeds the 2 GB limit.`);
      return;
    }
    const merged = [...files];
    for (const f of list) {
      if (merged.length >= MAX_FILES) {
        setSizeError(`Maximum ${MAX_FILES} files per transfer.`);
        break;
      }
      const duplicate = merged.find(
        (existing) =>
          existing.name === f.name &&
          existing.size === f.size &&
          existing.lastModified === f.lastModified
      );
      if (!duplicate) merged.push(f);
    }
    setSizeError(null);
    onFilesChange(merged);
  };

  const removeAt = (index) => {
    setSizeError(null);
    onFilesChange(files.filter((_, i) => i !== index));
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (disabled) return;
    addFiles(e.dataTransfer.files);
  };

  const totalSize = files.reduce((sum, f) => sum + (f.size || 0), 0);

  return (
    <div className="w-full space-y-3">
      {files.length === 0 ? (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          aria-label="Choose files to send"
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDrop={handleDrop}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onClick={() => !disabled && inputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed text-center px-6 py-8 flex flex-col items-center justify-center cursor-pointer transition-all duration-200 min-h-[200px] ${
            isDragOver
              ? 'border-accent bg-accent/5 -translate-y-0.5 shadow-hard-sm'
              : 'border-ink/25 bg-surface hover:border-ink hover:bg-surface/60'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <input
            type="file"
            multiple
            ref={inputRef}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
            disabled={disabled}
            className="hidden"
          />
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-paper border border-ink text-ink mb-3 shadow-hard-sm">
            <UploadCloud className="w-5 h-5" />
          </span>
          <h3 className="text-base font-bold text-ink">Drop files here to send</h3>
          <p className="mt-1 text-xs text-ink-soft max-w-xs leading-relaxed">
            Or click to choose files — multiple allowed, up to 2 GB each. Files go straight to
            the other device.
          </p>
          <span className="mt-4 btn-outline !py-2 !px-4 !text-xs pointer-events-none">
            Choose files
          </span>
        </div>
      ) : (
        <div className="surface-flat p-4 space-y-2">
          <div className="flex items-center justify-between px-1 gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-soft">
              {files.length} file{files.length > 1 ? 's' : ''} · {formatBytes(totalSize)}
            </span>
            <div className="flex items-center gap-2">
              {!disabled && (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-paper hover:bg-ink hover:text-paper text-ink text-[11px] font-semibold border border-ink/30 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              )}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onFilesChange([])}
                  className="px-2.5 py-1.5 rounded-md border border-ink/20 text-ink-soft hover:border-accent hover:text-accent-deep text-[11px] font-semibold transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
            <input
              type="file"
              multiple
              ref={inputRef}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
              disabled={disabled}
              className="hidden"
            />
          </div>
          <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${index}`}
                className="flex items-center justify-between gap-3 rounded-lg bg-paper/70 border border-ink/15 px-3 py-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[10px] text-muted w-5 flex-shrink-0">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">{file.name}</p>
                    <p className="font-mono text-[10px] text-muted">{formatBytes(file.size)}</p>
                  </div>
                </div>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => removeAt(index)}
                    className="p-1.5 rounded-md text-muted hover:text-accent-deep hover:bg-accent/10"
                    title="Remove file"
                    aria-label={`Remove ${file.name}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {sizeError && (
        <div className="p-3 rounded-lg bg-accent/10 border border-accent/40 text-accent-deep text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{sizeError}</span>
        </div>
      )}
    </div>
  );
}
