import { useEffect, useState } from 'react';

export function usePresentationUrl(path: string | null, kind: 'logo' | 'animation' | 'titleBackground' | 'openingAudio', revision = 0) {
  const [asset, setAsset] = useState<{ path: string; url?: string; motion?: boolean; missing?: boolean }>();
  useEffect(() => {
    if (!path) return;
    let current = true;
    const registered = kind === 'titleBackground' ? window.studio.registerTitleBackdrop(path)
      : (kind === 'openingAudio' ? window.studio.registerMedia(path) : window.studio.registerPresentationMedia(path, kind)).then(url => ({ url }));
    void registered.then(
      media => { if (current) setAsset({ path, ...media }); },
      () => { if (current) setAsset({ path, missing: true }); },
    );
    return () => { current = false; };
  }, [path, kind, revision]);
  return asset?.path === path ? asset : undefined;
}

export function animationDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const finish = (duration?: number) => {
      window.clearTimeout(timeout);
      video.onloadedmetadata = null; video.onerror = null;
      video.removeAttribute('src'); video.load();
      if (!duration || !Number.isFinite(duration) || duration > 300) reject(new Error('Choose a readable MP4 or WebM animation up to five minutes long.'));
      else resolve(duration);
    };
    const timeout = window.setTimeout(() => finish(), 15000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => finish(video.videoWidth ? video.duration : undefined);
    video.onerror = () => finish();
    video.src = url;
  });
}
