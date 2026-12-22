"use client";

import { ReactNode, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export interface DrawerNavItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  active?: boolean;
  badge?: string;
  onClick: () => void;
}

interface AppDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  items: DrawerNavItem[];
  secondaryItems?: DrawerNavItem[];
  footer?: ReactNode;
}

export const SMOOTH_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function AppDrawer({
  isOpen,
  onClose,
  title = 'Zero Deposit Navigation',
  subtitle,
  items,
  secondaryItems,
  footer,
}: AppDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onClick={onClose}
            className="fixed inset-0 bg-dark-card/45 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          {/* Slide-out Drawer Panel */}
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.26, ease: SMOOTH_EASE }}
            className="relative z-10 w-[86vw] max-w-xs h-full bg-surface border-r border-outline shadow-xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 h-16 border-b border-outline flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <BrandLogo variant="lockup" size="sm" />
                {subtitle && (
                  <p className="font-mono text-[11px] text-on-surface-muted truncate mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close navigation drawer"
                className="w-10 h-10 rounded border border-outline flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer shrink-0 interactive-press"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable Body */}
            <nav className="flex-1 overflow-y-auto p-3 space-y-5" aria-label={title}>
              <div className="space-y-1">
                {items.map((item, idx) => (
                  <motion.button
                    key={item.id}
                    type="button"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                      duration: 0.2,
                      delay: 0.04 + Math.min(idx * 0.025, 0.16),
                      ease: SMOOTH_EASE,
                    }}
                    onClick={() => {
                      onClose();
                      item.onClick();
                    }}
                    className={`w-full min-h-11 px-3.5 py-2.5 rounded-md flex items-center justify-between gap-3 text-left transition-colors cursor-pointer interactive-press ${
                      item.active
                        ? 'bg-primary-soft text-primary'
                        : 'text-on-surface hover:bg-surface-subtle'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.icon && (
                        <span
                          className={`shrink-0 ${
                            item.active ? 'text-primary' : 'text-on-surface-muted'
                          }`}
                        >
                          {item.icon}
                        </span>
                      )}
                      <div className="min-w-0">
                        <span className="font-label text-sm font-medium block truncate">
                          {item.label}
                        </span>
                        {item.description && (
                          <span className="font-body text-xs text-on-surface-muted block truncate">
                            {item.description}
                          </span>
                        )}
                      </div>
                    </div>
                    {item.badge ? (
                      <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded bg-surface border border-outline text-primary shrink-0">
                        {item.badge}
                      </span>
                    ) : (
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 ${
                          item.active ? 'text-primary' : 'text-outline-strong'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </motion.button>
                ))}
              </div>

              {secondaryItems && secondaryItems.length > 0 && (
                <div className="pt-4 border-t border-outline space-y-1">
                  <p className="px-3.5 pb-1 font-label text-[11px] font-semibold text-on-surface-muted uppercase tracking-wider">
                    Quick Actions
                  </p>
                  {secondaryItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        item.onClick();
                      }}
                      className={`w-full min-h-11 px-3.5 py-2.5 rounded-md flex items-center justify-between gap-3 text-left transition-colors cursor-pointer interactive-press ${
                        item.active
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface hover:bg-surface-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.icon && <span className="shrink-0">{item.icon}</span>}
                        <span className="font-label text-sm font-medium truncate">{item.label}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 shrink-0 opacity-70" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </nav>

            {/* Footer */}
            {footer && (
              <div className="p-4 border-t border-outline bg-surface-subtle shrink-0">{footer}</div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
