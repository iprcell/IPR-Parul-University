'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

interface DateTimePickerProps {
  id?: string;
  value: string; // YYYY-MM-DDTHH:mm
  onChange: (value: string) => void;
  disablePast?: boolean;
  placeholder?: string;
  testId?: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseValue(val: string): Date {
  if (val && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(11, 0, 0, 0);
  return d;
}

export function DateTimePicker({ id, value, onChange, disablePast = false, placeholder = 'Select date & time', testId }: DateTimePickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedDate = useMemo(() => parseValue(value), [value]);
  const [viewYear, setViewYear] = useState(selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDate.getMonth());

  useEffect(() => {
    if (open) {
      const d = parseValue(value);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const todayStart = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  const daysInMonth = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = Array(firstDay).fill(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const hour24 = selectedDate.getHours();
  const isPm = hour24 >= 12;
  const hour12 = String(hour24 % 12 === 0 ? 12 : hour24 % 12).padStart(2, '0');
  const minuteStr = pad2(selectedDate.getMinutes());

  const selectDay = (day: number) => {
    const next = new Date(selectedDate);
    next.setFullYear(viewYear, viewMonth, day);
    onChange(toLocalValue(next));
  };

  const setTime = (h12: string, min: string, pm: boolean) => {
    const next = new Date(selectedDate);
    let h = Number(h12) % 12;
    if (pm) h += 12;
    next.setHours(h, Number(min), 0, 0);
    onChange(toLocalValue(next));
  };

  const applyPreset = (daysAhead: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(11, 0, 0, 0);
    onChange(toLocalValue(d));
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const displayValue = value
    ? parseValue(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 border border-gray-300 rounded-xl bg-white text-left text-xs text-gray-900 hover:border-brand focus:outline-none focus:ring-2 focus:ring-rose-500 transition"
      >
        <span className={displayValue ? 'font-medium text-gray-900' : 'text-gray-400'}>
          {displayValue || placeholder}
        </span>
        <Calendar className="w-4 h-4 text-gray-500 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 mt-2 z-50 w-[340px] sm:w-[420px] rounded-2xl bg-white border border-gray-200 shadow-2xl p-4 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            {/* Month Calendar */}
            <div className="sm:col-span-7 space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); }
                    else setViewMonth((m) => m - 1);
                  }}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-gray-900">
                  {MONTHS[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); }
                    else setViewMonth((m) => m + 1);
                  }}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-gray-400">
                {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {daysInMonth.map((day, idx) => {
                  if (!day) return <span key={`e-${idx}`} />;
                  const cellDate = new Date(viewYear, viewMonth, day);
                  const isPast = disablePast && cellDate < todayStart;
                  const isSelected =
                    selectedDate.getFullYear() === viewYear &&
                    selectedDate.getMonth() === viewMonth &&
                    selectedDate.getDate() === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={isPast}
                      onClick={() => selectDay(day)}
                      className={`h-7 w-7 mx-auto rounded-full flex items-center justify-center font-medium transition ${
                        isSelected
                          ? 'bg-brand text-white font-bold shadow-sm'
                          : isPast
                            ? 'text-gray-300 cursor-not-allowed'
                            : 'text-gray-700 hover:bg-rose-50 hover:text-brand'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* iOS-Style Time Wheel */}
            <div className="sm:col-span-5 border-t sm:border-t-0 sm:border-l border-gray-100 pt-3 sm:pt-0 sm:pl-3 flex flex-col">
              <div className="flex items-center gap-1 text-[11px] font-bold text-gray-700 mb-2">
                <Clock className="w-3.5 h-3.5 text-brand" />
                <span>Time</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 flex-1">
                <div className="h-40 overflow-y-auto pr-0.5 space-y-1">
                  {HOURS_12.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setTime(h, minuteStr, isPm)}
                      className={`w-full py-1 rounded-lg font-semibold transition ${
                        h === hour12 ? 'bg-brand text-white' : 'text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
                <div className="h-40 overflow-y-auto pr-0.5 space-y-1">
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTime(hour12, m, isPm)}
                      className={`w-full py-1 rounded-lg font-semibold transition ${
                        m === minuteStr ? 'bg-brand text-white' : 'text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  {(['AM', 'PM'] as const).map((period) => {
                    const active = (period === 'PM') === isPm;
                    return (
                      <button
                        key={period}
                        type="button"
                        onClick={() => setTime(hour12, minuteStr, period === 'PM')}
                        className={`w-full py-2 rounded-lg font-bold transition ${
                          active ? 'bg-brand text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {period}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Presets & Done */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => applyPreset(1)} className="px-2 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-[11px] font-medium text-gray-700">
                Tomorrow 11 AM
              </button>
              <button type="button" onClick={() => applyPreset(7)} className="px-2 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-[11px] font-medium text-gray-700">
                +7 Days
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
