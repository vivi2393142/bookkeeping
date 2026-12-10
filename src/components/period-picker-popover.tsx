"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export function PeriodPickerPopover({
  mode,
  refDate,
  onSelectDate,
  onClose,
}: {
  mode: "week" | "month" | "year";
  refDate: string; // YYYY-MM-DD
  onSelectDate: (nextRefDate: string) => void;
  onClose: () => void;
}) {
  const initial = new Date(refDate);
  const [viewYear, setViewYear] = React.useState(() => initial.getUTCFullYear());
  const [viewMonth, setViewMonth] = React.useState(() => initial.getUTCMonth());

  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);

  const quickLabel =
    mode === "month" ? "這月" : mode === "week" ? "本週" : "今年";

  const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  const calCells: Array<number | null> = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const startYearGrid = viewYear - 5;
  const years = Array.from({ length: 12 }, (_, i) => startYearGrid + i);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg">
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs">
        <span className="font-medium text-[var(--text-secondary)]">
          {mode === "month"
            ? "選擇月份"
            : mode === "week"
              ? "選擇週別（點擊任一天）"
              : "選擇年份"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectDate(todayStr);
              onClose();
            }}
            className="font-semibold text-[var(--accent)]"
          >
            {quickLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="p-0.5 text-[var(--text-secondary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {mode === "month" && (
        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-sm font-semibold">
              {viewYear} 年
            </span>
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 1)}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {Array.from({ length: 12 }, (_, idx) => {
              const isSelected =
                initial.getUTCFullYear() === viewYear &&
                initial.getUTCMonth() === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onSelectDate(
                      `${viewYear}-${String(idx + 1).padStart(2, "0")}-01`
                    );
                    onClose();
                  }}
                  className={`rounded-lg py-2 text-xs font-medium ${
                    isSelected
                      ? "bg-[var(--accent)] font-semibold text-[var(--accent-foreground)]"
                      : "hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  {idx + 1} 月
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === "year" && (
        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 12)}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-xs font-semibold text-[var(--text-secondary)]">
              {years[0]} ~ {years[years.length - 1]}
            </span>
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 12)}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {years.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => {
                  onSelectDate(`${y}-01-01`);
                  onClose();
                }}
                className={`tabular-nums rounded-lg py-2 text-xs font-medium ${
                  initial.getUTCFullYear() === y
                    ? "bg-[var(--accent)] font-semibold text-[var(--accent-foreground)]"
                    : "hover:bg-[var(--surface-subtle)]"
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === "week" && (
        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 0) {
                  setViewYear((y) => y - 1);
                  setViewMonth(11);
                } else {
                  setViewMonth((m) => m - 1);
                }
              }}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-xs font-semibold">
              {viewYear} 年 {viewMonth + 1} 月
            </span>
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 11) {
                  setViewYear((y) => y + 1);
                  setViewMonth(0);
                } else {
                  setViewMonth((m) => m + 1);
                }
              }}
              className="p-1 text-[var(--text-secondary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--text-secondary)]">
            {["日", "一", "二", "三", "四", "五", "六"].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
            {calCells.map((day, idx) => {
              if (!day) return <div key={idx} />;
              const cellStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const isSelected = cellStr === refDate;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onSelectDate(cellStr);
                    onClose();
                  }}
                  className={`tabular-nums rounded-lg py-1.5 text-xs ${
                    isSelected
                      ? "bg-[var(--accent)] font-semibold text-[var(--accent-foreground)]"
                      : "hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
