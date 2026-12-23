import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface ComboboxOption {
  id: number;
  label: string;
  sublabel?: string;
  keywords?: string;
  rightText?: string;
}

export const SearchableCombobox: React.FC<{
  options: ComboboxOption[];
  value: number | null;
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
  onSelect: (id: number) => void;
  onQuickAdd?: () => void;
  quickAddLabel?: string;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
}> = ({
  options,
  value,
  placeholder,
  searchPlaceholder = 'Search...',
  emptyText = 'No matches found.',
  onSelect,
  onQuickAdd,
  quickAddLabel = 'Add New',
  disabled = false,
  className = '',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => options.find((o) => o.id === value) ?? null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 40);
    return options
      .filter((o) => {
        const hay = `${o.label} ${o.sublabel || ''} ${o.keywords || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [options, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.clearTimeout(t);
    };
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIdx];
      if (target) {
        onSelect(target.id);
        setOpen(false);
        setQuery('');
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left transition-colors hover:border-slate-300 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 ${
          compact ? 'h-9 text-xs' : 'h-10 text-sm font-medium'
        } cursor-pointer`}
      >
        <span className="truncate">
          {selected ? (
            <span className="text-slate-900 dark:text-white">{selected.label}</span>
          ) : (
            <span className="text-slate-400 font-normal">{placeholder}</span>
          )}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden">
          <div className="relative border-b border-slate-100 p-2 dark:border-slate-800">
            <Search className="pointer-events-none absolute left-4 top-4 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {emptyText}
              </div>
            ) : (
              filtered.map((opt, i) => {
                const isSelected = opt.id === value;
                const isHighlighted = i === activeIdx;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(i)}
                    onClick={() => {
                      onSelect(opt.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-medium truncate">
                        {isSelected && <Check className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />}
                        <span className="truncate">{opt.label}</span>
                      </div>
                      {opt.sublabel && (
                        <div className="truncate text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {opt.rightText && (
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        {opt.rightText}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {onQuickAdd && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setQuery('');
                onQuickAdd();
              }}
              className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-900/80 dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{quickAddLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
