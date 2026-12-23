import { WifiOff, PhoneCall } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-50 flex items-center justify-between gap-3 rounded-xl border border-caution/35 bg-caution-soft px-4 py-2.5 text-xs font-semibold text-caution shadow-lg sm:bottom-6 sm:right-auto sm:max-w-md"
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="h-4 w-4 shrink-0" />
        <span className="truncate">Offline — call 112 / 1091 directly for emergencies</span>
      </div>
      <a
        href="tel:112"
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-signal px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-signal-hover"
      >
        <PhoneCall className="h-3 w-3" />
        112
      </a>
    </div>
  );
}
