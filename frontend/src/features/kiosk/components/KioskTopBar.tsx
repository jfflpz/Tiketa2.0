// @spec BF-02: Single Login Button for Staff Authentication
import React, { useState, useEffect } from 'react';
import { Clock, Lock, ArrowRight, Headphones } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';

export interface KioskTopBarProps {
  hubName?: string;
}

export const KioskTopBar: React.FC<KioskTopBarProps> = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const openLoginModal = useAppStore((state) => state.openLoginModal);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const [clock, setClock] = useState('');

  useEffect(() => {
    const update = () =>
      setClock(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      );
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="border-b border-line bg-surface/90 backdrop-blur-md px-4 sm:px-6 h-14 flex items-center justify-between text-xs sticky top-0 z-30">
      <div className="flex items-center gap-3">
        <img src="/logo-light.svg" alt="Tiketa" className="h-7 w-auto object-contain dark:hidden" />
        <img src="/logo-dark.svg" alt="Tiketa" className="h-7 w-auto object-contain hidden dark:block" />
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 text-[11px] font-bold text-orange-700 dark:text-orange-300">
          <Headphones className="w-3 h-3" />
          <span>Employee Help Desk</span>
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden md:flex items-center gap-1.5 px-3 py-1 bg-canvas border border-line rounded-full text-ink-subtle font-mono text-[11px] tabular-nums">
          <Clock className="w-3 h-3 text-orange-500" />
          <span>{clock}</span>
        </div>

        {currentUser ? (
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.history.pushState(null, '', '/dashboard');
                window.dispatchEvent(new Event('popstate'));
              }
              setActiveView('overview');
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-orange-500 dark:hover:bg-orange-600 text-white text-xs font-bold press-fx shadow-xs transition-colors"
            title="Open Staff Workspace"
          >
            <Lock className="w-3.5 h-3.5 text-emerald-400 dark:text-white" />
            <span>Staff Workspace</span>
            <ArrowRight className="w-3 h-3 text-zinc-400 dark:text-orange-100" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openLoginModal('it')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface hover:bg-canvas border border-line text-ink text-xs font-bold press-fx shadow-2xs transition-colors"
            title="IT Staff Login"
          >
            <Lock className="w-3.5 h-3.5 text-orange-500" />
            <span>Login</span>
          </button>
        )}
      </div>
    </header>
  );
};
