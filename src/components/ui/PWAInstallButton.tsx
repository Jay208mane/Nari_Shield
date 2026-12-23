import { useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, Monitor, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { Modal } from './Modal';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header-icon' | 'card' | 'button';
}

export function PWAInstallButton({ variant = 'button' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="flex items-center gap-3 rounded-2xl border border-safe/25 bg-safe-soft p-5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-safe" />
          <div>
            <p className="text-sm font-semibold text-safe">NariShield is installed on this device</p>
            <p className="text-xs text-ink/75">Launch it directly from your home screen or app menu.</p>
          </div>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="mb-2 flex min-h-[40px] w-full items-center gap-2.5 rounded-xl border border-plum/25 bg-plum-soft px-3 text-sm font-semibold text-plum transition-colors hover:bg-plum hover:text-white"
        >
          <Download className="h-4 w-4 shrink-0" />
          Install App
        </button>
      )}

      {variant === 'header-icon' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label="Install NariShield app"
          title="Install NariShield app"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-plum transition-colors hover:bg-plum-soft"
        >
          <Download className="h-5 w-5" />
        </button>
      )}

      {variant === 'button' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-plum/30 bg-plum-soft px-4 py-2 text-sm font-semibold text-plum transition-colors hover:bg-plum hover:text-white whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" />
          {isInstallable ? 'Install App' : isIOS ? 'Add to Home Screen' : 'Install App'}
        </button>
      )}

      {variant === 'card' && (
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">Install NariShield on any device</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                Add NariShield to your phone, tablet, or desktop home screen for one-tap SOS access, full-screen launch, and offline readiness.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-plum px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {isInstallable ? 'Install Now' : isIOS ? 'How to Install' : 'Install App'}
          </button>
        </div>
      )}

      <Modal
        open={guideOpen}
        title={isIOS ? 'Install on iPhone / iPad' : 'Install NariShield'}
        onClose={() => setGuideOpen(false)}
      >
        <div className="space-y-4 text-sm text-ink/90">
          {isIOS ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-muted">
                Safari on iPhone and iPad installs apps through the Share menu:
              </p>
              <ol className="space-y-2.5 text-sm">
                <li className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-plum" />
                  <span>
                    Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-plum" />
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-safe" />
                  <span>
                    Tap <strong>Add</strong> in the top-right corner to finish installing.
                  </span>
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-muted">
                Install NariShield from your browser menu to use it like a native app:
              </p>
              <div className="space-y-2.5">
                <div className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-plum" />
                  <div>
                    <p className="font-semibold text-ink">Android (Chrome / Edge)</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Open the browser menu (⋮) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-plum" />
                  <div>
                    <p className="font-semibold text-ink">Desktop (Chrome / Edge)</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Click the install icon in the address bar or open browser menu → <strong>Install NariShield</strong>.
                    </p>
                  </div>
                </div>
              </div>
              <p className="text-[11px] leading-snug text-muted">
                Tip: If you are viewing inside an embedded preview, open the standalone app URL in your browser tab to enable one-click installation.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => setGuideOpen(false)}
            className="min-h-[44px] w-full rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover"
          >
            Got it
          </button>
        </div>
      </Modal>
    </>
  );
}
