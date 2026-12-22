import React, { useEffect, useRef, useState } from 'react';
import { X, Camera, AlertCircle, ImageUp } from 'lucide-react';

const MAX_CAMERA_DIMENSION = 640;
const MAX_IMAGE_DIMENSION = 1024;
const SCAN_INTERVAL_MS = 120;

// jsQR is loaded on demand so the initial app bundle stays small.
let jsQrPromise = null;
function loadJsQr() {
  if (!jsQrPromise) {
    jsQrPromise = import('jsqr').then((mod) => mod.default || mod);
  }
  return jsQrPromise;
}

function decodePixels(jsQR, data, width, height) {
  if (typeof jsQR !== 'function') return null;
  try {
    const code = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
    return code && code.data ? code.data : null;
  } catch {
    return null;
  }
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() };
    } catch {
      // fall through to <img> loading
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      close: () => URL.revokeObjectURL(url)
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Cross-browser QR scanner.
 *  - Live camera preview decoded with jsQR (works on Chrome, Edge, Firefox, Safari,
 *    Android and iOS — and uses the webcam on desktop/PC)
 *  - "Upload QR image" fallback for devices with no camera or blocked permissions
 *
 * Note: camera access requires a secure context (HTTPS or localhost).
 */
export function QrScanner({ open, onClose, onResult }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const decoderRef = useRef(null);
  const [cameraError, setCameraError] = useState(null);
  const [imageError, setImageError] = useState(null);
  const [cameraLive, setCameraLive] = useState(false);
  const [slowHint, setSlowHint] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let stream = null;
    let raf = null;
    let stopped = false;
    let lastScan = 0;
    let startTimer = null;
    setCameraError(null);
    setImageError(null);
    setCameraLive(false);
    setSlowHint(false);
    // If the browser is silently waiting on a permission prompt, say so instead
    // of leaving "Starting camera…" spinning forever.
    startTimer = setTimeout(() => {
      if (!stopped && !stream) setSlowHint(true);
    }, 4000);

    const stop = () => {
      stopped = true;
      if (startTimer) clearTimeout(startTimer);
      if (raf) cancelAnimationFrame(raf);
      if (stream) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
      }
    };

    const scanFrame = (now) => {
      if (stopped) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (
        video &&
        canvas &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        now - lastScan >= SCAN_INTERVAL_MS
      ) {
        lastScan = now;
        try {
          const scale = Math.min(
            1,
            MAX_CAMERA_DIMENSION / Math.max(video.videoWidth, video.videoHeight)
          );
          const width = Math.max(1, Math.round(video.videoWidth * scale));
          const height = Math.max(1, Math.round(video.videoHeight * scale));
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          const value = decodePixels(decoderRef.current, imageData.data, width, height);
          if (value) {
            stop();
            resultRef.current?.(value);
            return;
          }
        } catch {
          // keep scanning
        }
      }
      raf = requestAnimationFrame(scanFrame);
    };

    const startCamera = async () => {
      if (stopped) return;
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Camera access needs HTTPS (or localhost). You can still upload a QR image below.'
        );
        return;
      }
      let mediaStream;
      try {
        if (!decoderRef.current) {
          decoderRef.current = await loadJsQr();
        }
        try {
          // facingMode is a hint: phones prefer the rear camera, PCs use the webcam.
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 }
            },
            audio: false
          });
        } catch (firstErr) {
          if (
            firstErr &&
            (firstErr.name === 'NotAllowedError' || firstErr.name === 'SecurityError')
          ) {
            throw firstErr;
          }
          // Retry with default camera (e.g. a PC webcam that rejects the ideal constraints).
          mediaStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (stopped) {
          for (const track of mediaStream.getTracks()) track.stop();
          return;
        }
        stream = mediaStream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (startTimer) clearTimeout(startTimer);
        setSlowHint(false);
        setCameraLive(true);
        raf = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (startTimer) clearTimeout(startTimer);
        setSlowHint(false);
        if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
          setCameraError(
            'Camera permission was blocked. Allow camera access in your browser or upload a QR image below.'
          );
        } else if (err && err.name === 'NotFoundError') {
          setCameraError('No camera found on this device. Upload a QR image below instead.');
        } else {
          setCameraError('Could not start the camera. Upload a QR image below instead.');
        }
      }
    };

    startCamera();
    return stop;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleImageUpload = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setImageError(null);
    let loaded = null;
    try {
      loaded = await loadImageSource(file);
      const scale = Math.min(
        1,
        MAX_IMAGE_DIMENSION / Math.max(loaded.width, loaded.height, 1)
      );
      const width = Math.max(1, Math.round(loaded.width * scale));
      const height = Math.max(1, Math.round(loaded.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(loaded.source, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      const jsQR = decoderRef.current || (await loadJsQr());
      decoderRef.current = jsQR;
      const value = decodePixels(jsQR, imageData.data, width, height);
      if (!value) {
        setImageError('No QR code found in that image. Try a clearer screenshot.');
        return;
      }
      resultRef.current?.(value);
    } catch {
      setImageError('Could not read that image. Try a PNG or JPG screenshot of the QR code.');
    } finally {
      if (loaded) loaded.close();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan QR code"
    >
      <div className="bg-surface border border-ink rounded-xl shadow-hard-lg p-5 w-full max-w-sm max-h-[92vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Camera className="w-4 h-4 text-accent" /> Scan a QR code
          </h3>
          <button
            type="button"
            onClick={() => {
              setCameraError(null);
              setImageError(null);
              onClose();
            }}
            className="p-1.5 rounded-md hover:bg-paper text-ink-soft"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {cameraError ? (
          <div className="p-3 rounded-lg bg-sun/40 border border-ink/25 text-ink text-xs flex items-start gap-2 leading-relaxed">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-accent-deep" />
            <span>{cameraError}</span>
          </div>
        ) : (
          <div className="relative rounded-lg overflow-hidden bg-ink aspect-square border border-ink">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover ${cameraLive ? 'opacity-100' : 'opacity-0'}`}
            />
            {!cameraLive && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-paper/70 font-mono uppercase tracking-[0.14em]">
                Starting camera…
              </div>
            )}
            {cameraLive && (
              <div className="pointer-events-none absolute inset-6 rounded-md border-2 border-accent">
                <span className="absolute -top-1 -left-1 w-3 h-3 border-t-2 border-l-2 border-paper" />
                <span className="absolute -top-1 -right-1 w-3 h-3 border-t-2 border-r-2 border-paper" />
                <span className="absolute -bottom-1 -left-1 w-3 h-3 border-b-2 border-l-2 border-paper" />
                <span className="absolute -bottom-1 -right-1 w-3 h-3 border-b-2 border-r-2 border-paper" />
              </div>
            )}
          </div>
        )}

        <canvas ref={canvasRef} className="hidden" />

        {slowHint && !cameraError && (
          <p className="text-[11px] text-accent-deep leading-relaxed">
            Camera is waiting for permission — allow it in your browser prompt, or upload a QR
            image instead.
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageUpload}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full btn-outline !py-2.5 !text-xs"
        >
          <ImageUp className="w-4 h-4" /> Upload a QR image instead
        </button>

        {imageError && (
          <p className="text-[11px] text-accent-deep flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>{imageError}</span>
          </p>
        )}

        <p className="text-[11px] text-ink-soft text-center leading-relaxed">
          Point your camera at the QR code another device is showing. On a PC, this uses your
          webcam — or upload a screenshot of the QR code.
        </p>
      </div>
    </div>
  );
}
