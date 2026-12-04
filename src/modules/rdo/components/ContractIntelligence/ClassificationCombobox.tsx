import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { normalizeSearchText } from '../../utils/occurrenceAnalytics';

interface ClassificationComboboxProps {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Rótulo da opção vazia (ex.: "Não classificada" na linha ou "Limpar (Não classificada)" no lote). */
  emptyLabel?: string;
  /** Quando informado (uso em lote), adiciona a opção "__KEEP__" para não alterar a classificação atual. */
  keepLabel?: string;
  /** Destaca visualmente quando não classificada (ex.: triagem pendente). */
  highlightEmpty?: boolean;
  /** Largura mínima do popover. */
  popoverWidth?: number;
}

export const KEEP_CLASSIFICATION = '__KEEP__';

/**
 * Seletor pesquisável para o cadastro de classificações de ocorrência (91+ itens).
 * Abre em posição fixa para não ser cortado pela rolagem da tabela; 100% manual.
 */
export const ClassificationCombobox: React.FC<ClassificationComboboxProps> = ({
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Selecionar classificação...',
  emptyLabel = 'Não classificada',
  keepLabel,
  highlightEmpty = false,
  popoverWidth = 360,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const [query, setQuery] = useState('');
  const open = position !== null;

  const filteredOptions = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return options;
    return options.filter(opt => normalizeSearchText(opt).includes(q));
  }, [options, query]);

  const openPopover = () => {
    if (disabled || !triggerRef.current) return;
    if (open) {
      setPosition(null);
      return;
    }
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.max(popoverWidth, rect.width);
    const maxHeight = 320;
    const fitsBelow = rect.bottom + maxHeight + 12 < window.innerHeight;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    setPosition({
      top: fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - maxHeight - 4),
      left,
      width,
    });
    setQuery('');
  };

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    const handleClose = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown') {
        const target = e.target as Node;
        if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      }
      if (e.type === 'scroll' && popoverRef.current?.contains(e.target as Node)) return;
      setPosition(null);
    };
    document.addEventListener('mousedown', handleClose);
    document.addEventListener('keydown', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleClose);
      document.removeEventListener('keydown', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [open]);

  const select = (next: string) => {
    setPosition(null);
    if (next !== value) onChange(next);
  };

  const isKeep = keepLabel !== undefined && value === KEEP_CLASSIFICATION;
  const isEmpty = value === '';
  const displayLabel = isKeep ? keepLabel : isEmpty ? placeholder : value;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={openPopover}
        title={isKeep ? keepLabel : value || emptyLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/25 disabled:cursor-not-allowed disabled:opacity-60 ${
          !isEmpty && !isKeep
            ? 'border-slate-200 bg-white text-slate-900 hover:border-slate-300'
            : highlightEmpty && isEmpty
              ? 'border-amber-200 bg-amber-50/60 text-amber-800 hover:border-amber-300'
              : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300'
        }`}
      >
        <span className="truncate">{displayLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {position && (
        <div
          ref={popoverRef}
          role="listbox"
          style={{ top: position.top, left: position.left, width: position.width }}
          className="fixed z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Buscar classificação..."
              className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Limpar busca"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {!query && keepLabel && (
              <button
                type="button"
                role="option"
                aria-selected={isKeep}
                onClick={() => select(KEEP_CLASSIFICATION)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  isKeep ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                <span>{keepLabel}</span>
                {isKeep && <Check className="h-3.5 w-3.5 shrink-0 text-[#0b1d4f]" />}
              </button>
            )}

            {!query && (
              <button
                type="button"
                role="option"
                aria-selected={isEmpty}
                onClick={() => select('')}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  isEmpty ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                <span>{emptyLabel}</span>
                {isEmpty && <Check className="h-3.5 w-3.5 shrink-0 text-[#0b1d4f]" />}
              </button>
            )}

            {filteredOptions.map(opt => {
              const active = opt === value;
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => select(opt)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                    active ? 'bg-[#0b1d4f]/[0.06] font-medium text-[#0b1d4f]' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="leading-snug">{opt}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#0b1d4f]" />}
                </button>
              );
            })}

            {filteredOptions.length === 0 && (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                Nenhuma classificação encontrada para "{query}".
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
