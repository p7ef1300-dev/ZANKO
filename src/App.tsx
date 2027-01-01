import { useEffect, useRef, useState } from 'react';
import { Check, Copy, AlertCircle, PackageCheck, Download } from 'lucide-react';

type CopyTarget = 'main' | 'github';
type CopyState = 'idle' | 'copied' | 'error';
type DownloadState = 'idle' | 'downloading' | 'done' | 'error';

const ZANKO_SHELL_VERSION = '2027.01.01.088';
const ZANKO_SHELL_VERSION_CODE = 88;

export default function App() {
  const htmlCacheRef = useRef<Record<CopyTarget, string>>({ main: '', github: '' });
  const resetTimersRef = useRef<Record<CopyTarget, number | null>>({ main: null, github: null });
  const androidResetTimerRef = useRef<number | null>(null);
  const pendingUpdatePayloadRef = useRef<{ version: string; versionCode: number } | null>(null);
  const [statusMap, setStatusMap] = useState<Record<CopyTarget, CopyState>>({
    main: 'idle',
    github: 'idle',
  });
  const [copyingTarget, setCopyingTarget] = useState<CopyTarget | null>(null);
  const [androidStatus, setAndroidStatus] = useState<DownloadState>('idle');

  const showExportToolbar = (() => {
    if (typeof window === 'undefined') return false;
    const isStandalonePwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isStandalonePwa) return false;
    const host = window.location.hostname.toLowerCase();
    let inIframe = false;
    try {
      inIframe = window.self !== window.top;
    } catch {
      inIframe = true;
    }
    return inIframe && host.startsWith('ais-dev-');
  })();
  const showExportToolbarRef = useRef<boolean>(showExportToolbar);
  showExportToolbarRef.current = showExportToolbar;

  useEffect(() => {
    let active = true;

    const preload = (target: CopyTarget, url: string) => {
      fetch(url, { cache: 'no-store' })
        .then((res) => (res.ok ? res.text() : ''))
        .then((text) => {
          if (active && text) {
            htmlCacheRef.current[target] = text;
          }
        })
        .catch(() => {});
    };

    if (showExportToolbarRef.current) {
      preload('main', './zanko-app.html');
      preload('github', './zanko-github-ready.html');
    }

    const notifyIframeMandatoryUpdate = (payload: { version: string; versionCode: number }) => {
      pendingUpdatePayloadRef.current = payload;
      const iframe = document.getElementById('zankoAppFrame') as HTMLIFrameElement | null;
      if (iframe?.contentWindow) {
        try {
          iframe.contentWindow.postMessage(
            { type: 'ZANKO_MANDATORY_UPDATE', ...payload },
            window.location.origin
          );
        } catch {}
      }
    };

    const checkShellForUpdate = async () => {
      if (!active || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      try {
        const res = await fetch(`./version.json?ts=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { version?: string; versionCode?: number } | null;
        if (!data) return;
        const remoteCode = Number(data.versionCode) || 0;
        const remoteVer = String(data.version || '').trim();
        if (remoteCode > ZANKO_SHELL_VERSION_CODE) {
          notifyIframeMandatoryUpdate({
            version: remoteVer || `v${remoteCode}`,
            versionCode: remoteCode,
          });
        }
      } catch {}
    };

    // Register service worker when served over HTTPS or localhost (for full PWA installability & update detection)
    const canRegisterSw =
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1');
    const hadSwControllerAtBoot = Boolean(canRegisterSw && navigator.serviceWorker.controller);
    if (canRegisterSw) {
      fetch('./sw.js', { method: 'HEAD', cache: 'no-store' })
        .then((res) => {
          if (res.ok) {
            navigator.serviceWorker
              .register('./sw.js', { scope: './', updateViaCache: 'none' })
              .then((reg) => {
                if (reg.waiting && hadSwControllerAtBoot) {
                  notifyIframeMandatoryUpdate({
                    version: 'جدید',
                    versionCode: ZANKO_SHELL_VERSION_CODE + 1,
                  });
                }
                reg.addEventListener('updatefound', () => {
                  const nw = reg.installing;
                  if (!nw) return;
                  nw.addEventListener('statechange', () => {
                    if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                      notifyIframeMandatoryUpdate({
                        version: 'جدید',
                        versionCode: ZANKO_SHELL_VERSION_CODE + 1,
                      });
                    }
                  });
                });
                reg.update().catch(() => {});
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
      if (hadSwControllerAtBoot) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!active) return;
          notifyIframeMandatoryUpdate({
            version: 'جدید',
            versionCode: ZANKO_SHELL_VERSION_CODE + 1,
          });
        });
      }
    }

    const updateIntervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkShellForUpdate();
      }
    }, 60000);
    const onShellVisibleOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void checkShellForUpdate();
      }
    };
    window.addEventListener('online', onShellVisibleOrOnline);
    window.addEventListener('focus', onShellVisibleOrOnline);
    document.addEventListener('visibilitychange', onShellVisibleOrOnline);
    window.setTimeout(() => {
      void checkShellForUpdate();
    }, 1500);

    // Outer navigation/back guard so phone navigation button can only exit via the exit confirm button
    let exitConfirmed = false;
    let lastGestureArmAt = 0;
    const pushGuard = () => {
      if (exitConfirmed) return;
      try {
        window.history.pushState({ zankoOuterGuard: true, ts: Date.now() }, '', window.location.href);
      } catch {}
    };
    try {
      window.history.replaceState({ zankoOuterGuard: true, ts: Date.now() }, '', window.location.href);
      pushGuard();
      pushGuard();
      pushGuard();
    } catch {}
    const onPopState = () => {
      if (exitConfirmed) return;
      pushGuard();
      pushGuard();
      const iframe = document.getElementById('zankoAppFrame') as HTMLIFrameElement | null;
      try {
        const innerBack = (iframe?.contentWindow as (Window & { __onNativeBackPressed?: () => boolean }) | null)
          ?.__onNativeBackPressed;
        if (typeof innerBack === 'function') {
          innerBack();
        }
      } catch {}
    };
    const onGesture = () => {
      if (exitConfirmed) return;
      const now = Date.now();
      if (now - lastGestureArmAt < 650) return;
      lastGestureArmAt = now;
      window.setTimeout(() => {
        if (!active || exitConfirmed) return;
        pushGuard();
      }, 90);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (exitConfirmed) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onIframeMessage = async (event: MessageEvent) => {
      const iframe = document.getElementById('zankoAppFrame') as HTMLIFrameElement | null;
      if (!iframe || !iframe.contentWindow || event.source !== iframe.contentWindow) return;
      if (event.origin !== window.location.origin) return;
      if (!event.data || !event.data.type) return;

      if (event.data.type === 'ZANKO_EXIT_CONFIRMED') {
        exitConfirmed = true;
        window.setTimeout(() => {
          if (!window.closed) {
            exitConfirmed = false;
            pushGuard();
          }
        }, 400);
        return;
      }

      if (event.data.type === 'ZANKO_EXECUTE_FORCE_REFRESH') {
        exitConfirmed = true;
        pendingUpdatePayloadRef.current = null;
        try {
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
            reg?.active?.postMessage({ type: 'CLEAR_CACHES' });
            await reg?.update().catch(() => {});
          }
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
        } catch {}
        try {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.set('v', String(event.data.versionCode || Date.now()));
          window.location.replace(nextUrl.toString());
        } catch {
          window.location.reload();
        }
        return;
      }

      if (event.data.type !== 'ZANKO_ADMIN_COPY_CODE') return;

      let copied = false;
      try {
        let htmlText = htmlCacheRef.current.main;
        if (!htmlText) {
          const res = await fetch('./zanko-app.html', { cache: 'no-store' });
          if (res.ok) {
            htmlText = await res.text();
            htmlCacheRef.current.main = htmlText;
          }
        }
        if (htmlText) {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
              await navigator.clipboard.writeText(htmlText);
              copied = true;
            } catch {
              copied = fallbackCopyText(htmlText);
            }
          } else {
            copied = fallbackCopyText(htmlText);
          }
        }
      } catch {
        copied = false;
      }

      try {
        iframe.contentWindow.postMessage(
          { type: 'ZANKO_ADMIN_COPY_RESULT', ok: copied },
          window.location.origin
        );
      } catch {}
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('message', onIframeMessage);
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });

    const timers = resetTimersRef.current;
    return () => {
      active = false;
      window.clearInterval(updateIntervalId);
      window.removeEventListener('online', onShellVisibleOrOnline);
      window.removeEventListener('focus', onShellVisibleOrOnline);
      document.removeEventListener('visibilitychange', onShellVisibleOrOnline);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('message', onIframeMessage);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      if (timers.main !== null) window.clearTimeout(timers.main);
      if (timers.github !== null) window.clearTimeout(timers.github);
      if (androidResetTimerRef.current !== null) window.clearTimeout(androidResetTimerRef.current);
    };
  }, []);

  const fallbackCopyText = (text: string): boolean => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'fixed -top-[9999px] -left-[9999px] opacity-0 pointer-events-none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  };

  const handleCopy = async (target: CopyTarget, url: string) => {
    if (copyingTarget !== null) return;
    setCopyingTarget(target);

    if (resetTimersRef.current[target] !== null) {
      window.clearTimeout(resetTimersRef.current[target]!);
      resetTimersRef.current[target] = null;
    }

    try {
      let htmlText = htmlCacheRef.current[target];
      if (!htmlText) {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed to load HTML');
        htmlText = await res.text();
        htmlCacheRef.current[target] = htmlText;
      }

      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(htmlText);
          copied = true;
        } catch {
          copied = fallbackCopyText(htmlText);
        }
      } else {
        copied = fallbackCopyText(htmlText);
      }

      setStatusMap((prev) => ({ ...prev, [target]: copied ? 'copied' : 'error' }));
    } catch {
      setStatusMap((prev) => ({ ...prev, [target]: 'error' }));
    } finally {
      setCopyingTarget(null);
      resetTimersRef.current[target] = window.setTimeout(() => {
        setStatusMap((prev) => ({ ...prev, [target]: 'idle' }));
      }, 2600);
    }
  };

  const handleDownloadAndroidStudio = async () => {
    if (androidStatus === 'downloading') return;
    setAndroidStatus('downloading');
    if (androidResetTimerRef.current !== null) {
      window.clearTimeout(androidResetTimerRef.current);
      androidResetTimerRef.current = null;
    }

    try {
      const res = await fetch('./zanko-android-studio-project.zip', { cache: 'no-store' });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zanko-android-studio-project.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setAndroidStatus('done');
    } catch {
      setAndroidStatus('error');
    } finally {
      androidResetTimerRef.current = window.setTimeout(() => {
        setAndroidStatus('idle');
      }, 2800);
    }
  };

  const mainStatus = statusMap.main;
  const githubStatus = statusMap.github;

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#050811] text-slate-100 overflow-hidden" dir="rtl">
      {showExportToolbar && (
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0a0f1c] border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="./icons/icon-192.png"
            alt="آیکون ZANKO"
            className="w-6 h-6 shrink-0 object-contain"
          />
          <span className="text-xs font-semibold text-slate-300 select-none truncate">
            ابزار بیرونی کپی کد
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleCopy('main', './zanko-app.html')}
            disabled={copyingTarget !== null}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
              mainStatus === 'copied'
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : mainStatus === 'error'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                  : 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/45 text-sky-200'
            }`}
          >
            {mainStatus === 'copied' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>کپی HTML انجام شد</span>
              </>
            ) : mainStatus === 'error' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>خطا در کپی</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>{copyingTarget === 'main' ? 'در حال کپی...' : 'کپی کامل HTML'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleCopy('github', './zanko-github-ready.html')}
            disabled={copyingTarget !== null}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
              githubStatus === 'copied'
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : githubStatus === 'error'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                  : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200'
            }`}
          >
            {githubStatus === 'copied' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>کپی کد گیت‌هاب انجام شد</span>
              </>
            ) : githubStatus === 'error' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>خطا در کپی</span>
              </>
            ) : (
              <>
                <PackageCheck className="w-3.5 h-3.5" />
                <span>{copyingTarget === 'github' ? 'در حال کپی...' : 'کپی کد آماده گیت‌هاب'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadAndroidStudio}
            disabled={androidStatus === 'downloading'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
              androidStatus === 'done'
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : androidStatus === 'error'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                  : 'bg-indigo-500/20 hover:bg-indigo-500/30 border-indigo-400/50 text-indigo-200'
            }`}
          >
            {androidStatus === 'done' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>دانلود پروژه آغاز شد</span>
              </>
            ) : androidStatus === 'error' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>خطا در دانلود</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>{androidStatus === 'downloading' ? 'در حال آماده‌سازی...' : 'دانلود پروژه اندروید استودیو'}</span>
              </>
            )}
          </button>
        </div>
      </div>
      )}

      <iframe
        id="zankoAppFrame"
        src="./zanko-app.html?v=88"
        title="ZANKO - سامانه مدیریت فروش و انبار"
        className="w-full flex-1 border-0 block bg-[#0f141c]"
        allow="clipboard-read; clipboard-write"
        onLoad={() => {
          const pending = pendingUpdatePayloadRef.current;
          if (!pending) return;
          if (pending.versionCode <= ZANKO_SHELL_VERSION_CODE) {
            pendingUpdatePayloadRef.current = null;
            return;
          }
          const iframe = document.getElementById('zankoAppFrame') as HTMLIFrameElement | null;
          try {
            iframe?.contentWindow?.postMessage(
              { type: 'ZANKO_MANDATORY_UPDATE', ...pending },
              window.location.origin
            );
          } catch {}
        }}
      />
    </div>
  );
}
