import { Icon } from "./icons";
import type { PreviewFilter } from "./types";

const filters: { label: PreviewFilter; tone?: string }[] = [
  { label: "All" },
  { label: "Overspent", tone: "danger" },
  { label: "Underfunded" },
  { label: "Available" },
  { label: "To fill" },
];

export function BudgetHeader({
  month,
  filter,
  onMonthChange,
  onFilterChange,
  onPreviewAction,
  onOpenMenu,
}: {
  month: Date;
  filter: PreviewFilter;
  onMonthChange: (direction: -1 | 1) => void;
  onFilterChange: (filter: PreviewFilter) => void;
  onPreviewAction: (action: string) => void;
  onOpenMenu: () => void;
}) {
  const monthLabel = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
  }).format(month);

  return (
    <header className="border-b border-[#2b2c47] bg-[#191a31]">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open navigation"
            className="grid h-10 w-10 place-items-center rounded-lg bg-[#34354e] text-white md:hidden"
          >
            <Icon name="accounts" />
          </button>
          <button
            type="button"
            onClick={() => onMonthChange(-1)}
            aria-label="Previous month"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-[#777bff] text-[#9295ff] transition-colors hover:bg-[#292a50] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a8aaff]"
          >
            <Icon name="chevron-left" className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onPreviewAction("Choose month")}
              className="flex items-center gap-1.5 text-xl font-bold tracking-tight text-[#f6f5ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff] sm:text-2xl"
            >
              {monthLabel}
              <Icon name="chevron-down" className="h-4 w-4 text-[#8588ff]" />
            </button>
            <button
              type="button"
              onClick={() => onPreviewAction("Add a note")}
              className="mt-0.5 text-left text-xs text-[#aeb0c5] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
            >
              Add a note…
            </button>
          </div>
          <button
            type="button"
            onClick={() => onMonthChange(1)}
            aria-label="Next month"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-[#777bff] text-[#9295ff] transition-colors hover:bg-[#292a50] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a8aaff]"
          >
            <Icon name="chevron-right" className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-1 justify-center sm:min-w-[15rem]">
          <div className="flex min-w-0 items-center justify-between gap-4 rounded-xl bg-[#356f11] px-4 py-3 text-white sm:min-w-[17rem] sm:px-5">
            <div>
              <p className="text-lg font-bold tabular-nums sm:text-xl">₱10,000.00</p>
              <p className="text-xs text-[#edf8df]">Ready to assign</p>
            </div>
            <button
              type="button"
              onClick={() => onPreviewAction("Assign funds")}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#4f8d1a] px-3 text-sm font-semibold text-white transition-colors hover:bg-[#5b9b22] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Assign
              <Icon name="chevron-down" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onPreviewAction("Add member")}
          className="hidden min-h-10 items-center gap-2 rounded-lg bg-[#303149] px-4 text-sm font-semibold text-[#c4c6ff] transition-colors hover:bg-[#3a3b59] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff] xl:inline-flex"
        >
          <Icon name="member" />
          Add member
        </button>
      </div>
      <div className="flex gap-2 overflow-x-auto px-4 pb-3 sm:px-6">
        {filters.map((item) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={filter === item.label}
            onClick={() => onFilterChange(item.label)}
            className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff] ${
              item.tone === "danger"
                ? filter === item.label
                  ? "bg-[#c33141] text-white ring-1 ring-[#e25462]"
                  : "bg-[#a92636] text-white hover:bg-[#bd3040]"
                : filter === item.label
                  ? "bg-[#292a5a] text-white ring-2 ring-[#777bff]"
                  : "bg-[#393a52] text-[#eeeeF7] hover:bg-[#45465f]"
            }`}
          >
            {item.tone === "danger" ? <Icon name="alert" className="h-4 w-4" /> : null}
            {item.label}
            {item.label === "Overspent" ? <span className="tabular-nums">5</span> : null}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onPreviewAction("More filters")}
          aria-label="More filters"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#9a9cff] hover:bg-[#2a2b4b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
        >
          <Icon name="filter" className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}
