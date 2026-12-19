import { useEffect, useId, useRef, useState } from "react";

type MonthPickerProps = {
  label: string;
  value: string;
  onChange: (month: string) => void;
  locale?: string;
  disabled?: boolean;
  align?: "start" | "end";
};

export default function MonthPicker({ label, value, onChange, disabled = false, align = "start", locale = "en-PH" }: MonthPickerProps) {
  const months = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2020, index, 1))),
  );
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(value.slice(0, 4));
  const yearNumber = Number(year);
  const validYear = /^\d{1,4}$/.test(year) && yearNumber >= 1 && yearNumber <= 9999;
  const selectedMonth = Number(value.slice(5, 7));
  const currentLabel = `${months[selectedMonth - 1]} ${Number(value.slice(0, 4))}`;

  useEffect(() => {
    if (!open) return;
    pickerRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    selectedRef.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function select(month: string) {
    onChange(month);
    close();
  }

  return <div ref={rootRef} className="relative min-w-0" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (open && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <span id={`${id}-label`} className="mb-2 block text-sm font-medium">{label}</span>
    <button ref={triggerRef} type="button" disabled={disabled} aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? `${id}-picker` : undefined}
      onClick={() => { if (!open) setYear(value.slice(0, 4)); setOpen(!open); }}
      className="flex h-11 w-full min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-900 hover:border-blue-500 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-blue-400 dark:hover:bg-slate-800 dark:focus-visible:outline-blue-400">
      <span id={`${id}-value`} className="whitespace-nowrap">{currentLabel}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5 shrink-0 text-slate-600 dark:text-slate-300"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" strokeLinecap="round" /></svg>
    </button>
    {open && <div ref={pickerRef} id={`${id}-picker`} role="dialog" aria-label={`${label} picker`} className={`absolute top-full z-30 mt-2 max-h-[calc(100vh-2rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 ${align === "end" ? "left-1/2 -translate-x-1/2 sm:left-auto sm:right-0 sm:translate-x-0" : "left-0"}`}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous year" disabled={!validYear || yearNumber <= 1} onClick={() => setYear(String(yearNumber - 1))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-40 dark:hover:bg-slate-700 dark:focus-visible:outline-blue-400">‹</button>
        <label className="flex items-center gap-2 text-sm font-semibold">Year <input type="text" inputMode="numeric" maxLength={4} aria-invalid={!validYear} aria-describedby={!validYear ? `${id}-year-error` : undefined} value={year} onChange={event => setYear(event.target.value)} className="h-11 w-20 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm tabular-nums text-slate-900 focus:outline focus:outline-2 focus:outline-blue-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:focus:outline-blue-400" /></label>
        <button type="button" aria-label="Next year" disabled={!validYear || yearNumber >= 9999} onClick={() => setYear(String(yearNumber + 1))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-40 dark:hover:bg-slate-700 dark:focus-visible:outline-blue-400">›</button>
      </div>
      {!validYear && <p id={`${id}-year-error`} role="alert" className="mt-2 text-xs text-red-800 dark:text-red-300">Enter a year from 1 to 9999.</p>}
      <div className="mt-3 grid grid-cols-3 gap-1">
        {months.map((name, index) => {
          const isSelected = validYear && yearNumber === Number(value.slice(0, 4)) && index + 1 === selectedMonth;
          return <button key={name} ref={isSelected ? selectedRef : undefined} type="button" disabled={!validYear} aria-label={`${name} ${yearNumber}`} aria-pressed={isSelected} onClick={() => select(`${String(yearNumber).padStart(4, "0")}-${String(index + 1).padStart(2, "0")}`)}
            className={`h-11 rounded-lg px-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-40 dark:focus-visible:outline-blue-400 ${isSelected ? "bg-blue-700 text-white dark:bg-blue-600" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"}`}>{name.slice(0, 3)}</button>;
        })}
      </div>
      <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700"><button type="button" onClick={() => {
        const now = new Date();
        select(`${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}`);
      }} className="h-11 rounded-lg px-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-blue-300 dark:hover:bg-slate-700 dark:focus-visible:outline-blue-400">This month</button></div>
    </div>}
  </div>;
}
