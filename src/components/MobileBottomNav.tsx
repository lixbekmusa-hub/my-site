import { Activity, Bot, Camera, Droplets, ScanFace } from 'lucide-react';
import type { PortalRoute } from '../navigation/portalRoute';

interface MobileBottomNavProps {
  route: PortalRoute;
  onNavigate: (next: PortalRoute) => void;
  onAddWater: () => void;
  onOpenAgent: () => void;
}

export function MobileBottomNav({
  route,
  onNavigate,
  onAddWater,
  onOpenAgent,
}: MobileBottomNavProps) {
  const isDaily = route.section === 'daily';
  const isScanner = route.section === 'health' && route.tab === 'scanner';
  const isFace = route.section === 'health' && route.tab === 'face';

  const btnBase =
    'flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors cursor-pointer';

  return (
    <nav
      aria-label="Быстрые действия"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-warm-200/80 dark:border-amber-500/20 bg-white/90 dark:bg-[#0D0A07]/92 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-stretch max-w-lg mx-auto">
        <button
          type="button"
          onClick={() => onNavigate({ section: 'daily' })}
          className={`${btnBase} ${isDaily ? 'text-flame-600 dark:text-[#FEF08A]' : 'text-warm-600 dark:text-amber-100/65'}`}
        >
          <Activity size={18} aria-hidden="true" />
          <span>День</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ section: 'health', tab: 'scanner' })}
          className={`${btnBase} ${isScanner ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-600 dark:text-amber-100/65'}`}
        >
          <Camera size={18} aria-hidden="true" />
          <span>Еда</span>
        </button>

        <button
          type="button"
          onClick={onAddWater}
          className={`${btnBase} text-sky-600 dark:text-sky-300`}
        >
          <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center -mt-1">
            <Droplets size={17} aria-hidden="true" />
          </span>
          <span>+250 мл</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ section: 'health', tab: 'face' })}
          className={`${btnBase} ${isFace ? 'text-emerald-600 dark:text-emerald-300' : 'text-warm-600 dark:text-amber-100/65'}`}
        >
          <ScanFace size={18} aria-hidden="true" />
          <span>Лицо</span>
        </button>

        <button
          type="button"
          onClick={onOpenAgent}
          className={`${btnBase} text-warm-600 dark:text-amber-200/80`}
        >
          <Bot size={18} aria-hidden="true" />
          <span>Агент</span>
        </button>
      </div>
    </nav>
  );
}
