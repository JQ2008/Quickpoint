import { RefreshCw } from 'lucide-react';
import { ViewTab } from '../types/chokepoint';

interface TopBarProps {
  activeView: ViewTab;
  onSelectView: (view: ViewTab) => void;
  onRefreshLive: () => void;
  isRefreshing: boolean;
}

const NAV_ITEMS: { id: ViewTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'predictors', label: 'Predictors' },
  { id: 'optimizer', label: 'Optimizer' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'audit', label: 'Audit' },
];

export function TopBar({
  activeView,
  onSelectView,
  onRefreshLive,
  isRefreshing,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0B1018]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('overview')}
          className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded"
        >
          Quickpoint
        </button>

        {/* Zone 2: Clean single-line navigation links (desktop/tablet) */}
        <nav
          aria-label="Primary navigation"
          className="hidden sm:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectView(item.id)}
                className={`relative inline-flex h-14 items-center text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded ${
                  active ? 'text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-cyan-500"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <button
          type="button"
          onClick={onRefreshLive}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-400 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">{isRefreshing ? 'Syncing' : 'Refresh Live'}</span>
          <span className="sm:hidden">Sync</span>
        </button>
      </div>

      {/* Mobile full-width 4-tab row so no nav item clips on 390px screens */}
      <nav
        aria-label="Mobile navigation"
        className="flex sm:hidden items-center justify-around border-t border-slate-800/80 px-2"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={`m-${item.id}`}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectView(item.id)}
              className={`relative py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              {item.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-cyan-500"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
