import { useEffect, useState } from 'react';
import { assetUrl } from '../data/assets';

export type VideoAspectVariant = '16x9' | '9x16';

export interface AssetLoadState {
  ready: boolean;
  percent: number;
  isIndeterminate: boolean;
  statusText: string;
  videoVariant: VideoAspectVariant;
  videoSrc: string | null;
}

const CRITICAL_IMAGES = [
  'images/zoonexus.png',
  'images/zoonexus_logo_vertical.png',
  'images/splicefall_crystal.png',
] as const;

export function selectVideoVariant(width: number, height: number): VideoAspectVariant {
  return height > width ? '9x16' : '16x9';
}

export function getVideoAssetPath(variant: VideoAspectVariant, baseUrl?: string): string {
  return assetUrl(
    variant === '9x16' ? 'videos/zoonexus_promo_9x16.webm' : 'videos/zoonexus_promo_16x9.webm',
    baseUrl
  );
}

/**
 * Computes weighted 0-100 progress combining video byte stream (80%) and critical images (20%).
 */
export function computeOverallProgress(
  videoRatio: number | null,
  loadedImages: number,
  totalImages: number
): number {
  const imageFraction = totalImages > 0 ? Math.min(1, loadedImages / totalImages) : 1;
  const videoFraction = videoRatio !== null ? Math.max(0, Math.min(1, videoRatio)) : 0;
  return Math.min(100, Math.round(videoFraction * 80 + imageFraction * 20));
}

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

async function fetchVideoWithProgress(
  url: string,
  signal: AbortSignal,
  onProgress: (ratio: number | null) => void
): Promise<string> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) {
    throw new Error(`Video fetch failed (${response.status})`);
  }

  const contentLengthHeader = response.headers.get('Content-Length');
  const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
  const hasKnownTotal = Number.isFinite(totalBytes) && totalBytes > 0;

  if (!hasKnownTotal) {
    onProgress(null);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(new Uint8Array(value));
      loadedBytes += value.byteLength;
      if (hasKnownTotal) {
        onProgress(Math.min(1, loadedBytes / totalBytes));
      }
    }
  }

  onProgress(1);
  const blob = new Blob(chunks, { type: 'video/webm' });
  return URL.createObjectURL(blob);
}

export function useAssetPreloader(): AssetLoadState {
  const [initialVariant] = useState<VideoAspectVariant>(() =>
    typeof window !== 'undefined'
      ? selectVideoVariant(window.innerWidth, window.innerHeight)
      : '16x9'
  );
  const directVideoUrl = getVideoAssetPath(initialVariant);

  const [state, setState] = useState<AssetLoadState>({
    ready: false,
    percent: 0,
    isIndeterminate: false,
    statusText: 'Loading Zoonexus Arena...',
    videoVariant: initialVariant,
    videoSrc: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    let objectUrlToRevoke: string | null = null;
    let cancelled = false;
    let loadedImages = 0;
    let latestVideoRatio: number | null = 0;
    let indeterminate = false;

    const updateProgress = (statusText?: string) => {
      if (cancelled) return;
      const percent = computeOverallProgress(latestVideoRatio, loadedImages, CRITICAL_IMAGES.length);
      setState((prev) => ({
        ...prev,
        percent,
        isIndeterminate: indeterminate,
        statusText: statusText ?? prev.statusText,
      }));
    };

    const runPreload = async () => {
      const imagePromises = CRITICAL_IMAGES.map((imgPath) =>
        preloadImage(assetUrl(imgPath)).then(() => {
          loadedImages += 1;
          updateProgress();
        })
      );

      let resolvedVideoSrc = directVideoUrl;
      const videoPromise = fetchVideoWithProgress(directVideoUrl, controller.signal, (ratio) => {
        if (ratio === null) {
          indeterminate = true;
          latestVideoRatio = 0.5;
        } else {
          indeterminate = false;
          latestVideoRatio = ratio;
        }
        updateProgress('Streaming Arena Gameplay...');
      })
        .then((blobUrl) => {
          objectUrlToRevoke = blobUrl;
          resolvedVideoSrc = blobUrl;
        })
        .catch(() => {
          // If streaming fails or is aborted, fall back to direct URL playback
          latestVideoRatio = 1;
          indeterminate = false;
        });

      await Promise.all([...imagePromises, videoPromise]);
      if (cancelled) {
        if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
        return;
      }

      setState({
        ready: true,
        percent: 100,
        isIndeterminate: false,
        statusText: 'Ready',
        videoVariant: initialVariant,
        videoSrc: resolvedVideoSrc,
      });
    };

    void runPreload();

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [directVideoUrl, initialVariant]);

  return state;
}
