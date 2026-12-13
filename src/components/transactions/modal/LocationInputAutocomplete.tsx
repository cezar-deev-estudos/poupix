'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { MapPin } from 'lucide-react';

interface LocationInputAutocompleteProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}

export const LocationInputAutocomplete: React.FC<LocationInputAutocompleteProps> = ({
  value,
  onChange,
  placeholder = 'Local',
}) => {
  const { transactions } = useFinance();
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Lista de locais únicos registrados anteriormente (ordenados pelos mais recentes)
  const suggestions = useMemo<string[]>(() => {
    const query = value.trim().toLowerCase();
    if (!query) return [];

    const sorted = [...transactions]
      .filter(tx => Boolean(tx.location && tx.location.trim()))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const uniqueMap = new Map<string, string>();
    for (const tx of sorted) {
      const loc = tx.location!.trim();
      const key = loc.toLowerCase();
      if (key.includes(query) && key !== query && !uniqueMap.has(key)) {
        uniqueMap.set(key, loc);
      }
      if (uniqueMap.size >= 6) break;
    }

    return Array.from(uniqueMap.values());
  }, [value, transactions]);

  const handleSelect = (loc: string) => {
    onChange(loc);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      handleSelect(suggestions[highlightedIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2">
        <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
        <input
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={e => {
            onChange(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={() => {
            if (value.trim()) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
        />
      </div>

      {isOpen && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[#1e2330] border border-slate-700/80 rounded-2xl shadow-2xl p-1.5 max-h-48 overflow-y-auto animate-scaleUp">
          {suggestions.map((loc, idx) => (
            <button
              key={loc}
              type="button"
              onMouseDown={e => {
                e.preventDefault();
                handleSelect(loc);
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                idx === highlightedIndex
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-200 hover:bg-slate-800/70'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{loc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
