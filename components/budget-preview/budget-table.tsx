import { useMemo } from "react";
import { previewCategories } from "./data";
import { Icon } from "./icons";
import type { PreviewCategory, PreviewFilter } from "./types";

const money = (amount: number) =>
  `${amount < 0 ? "−" : ""}₱${Math.abs(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function AvailableAmount({ row }: { row: PreviewCategory }) {
  const tone =
    row.status === "overspent"
      ? "bg-[#c53243] text-white"
      : row.status === "funded"
        ? "bg-[#78c61d] text-[#122007]"
        : row.status === "to-fill"
          ? "bg-[#f4ca19] text-[#171400]"
          : "bg-[#45465d] text-[#e5e5ef]";

  return (
    <span className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold tabular-nums ${tone}`}>
      {row.status === "overspent" ? (
        <Icon name="alert" className="h-3.5 w-3.5" />
      ) : row.status === "funded" ? (
        <Icon name="check" className="h-3.5 w-3.5" />
      ) : row.status === "to-fill" ? (
        <Icon name="clock" className="h-3.5 w-3.5" />
      ) : null}
      {money(row.available)}
    </span>
  );
}

export function BudgetTable({
  filter,
  selectedCategoryId,
  onSelectCategory,
  onPreviewAction,
}: {
  filter: PreviewFilter;
  selectedCategoryId: string;
  onSelectCategory: (category: PreviewCategory) => void;
  onPreviewAction: (action: string) => void;
}) {
  const rows = useMemo(() => {
    if (filter === "All") return previewCategories;
    if (filter === "Overspent") {
      return previewCategories.filter((row) => row.status === "overspent");
    }
    if (filter === "Underfunded" || filter === "To fill") {
      return previewCategories.filter((row) => row.status === "to-fill");
    }
    return previewCategories.filter(
      (row) => row.available > 0 && row.status !== "funded",
    );
  }, [filter]);

  const groups = Array.from(new Set(rows.map((row) => row.group)));

  return (
    <section aria-label="Monthly budget" className="min-w-0">
      <div className="flex min-h-12 min-w-0 items-center justify-between gap-3 border-b border-[#2b2c47] px-4 sm:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1 text-xs font-semibold text-[#a6a8ff]">
          <button
            type="button"
            onClick={() => onPreviewAction("Category group")}
            className="inline-flex min-h-10 items-center gap-2 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
          >
            <Icon name="plus" className="h-4 w-4" />
            Category group
          </button>
          <button
            type="button"
            onClick={() => onPreviewAction("Undo")}
            className="inline-flex min-h-10 items-center gap-1.5 text-[#7274c8] hover:text-[#c0c1ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
          >
            <Icon name="undo" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => onPreviewAction("Redo")}
            className="inline-flex min-h-10 items-center gap-1.5 text-[#7274c8] hover:text-[#c0c1ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
          >
            <Icon name="redo" />
            Redo
          </button>
          <button
            type="button"
            onClick={() => onPreviewAction("Recent moves")}
            className="inline-flex min-h-10 items-center gap-1.5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
          >
            <Icon name="clock" />
            Recent moves
          </button>
        </div>
        <div className="hidden items-center gap-1 rounded-lg bg-[#34354e] p-1 sm:flex">
          <button
            type="button"
            aria-label="Comfortable row view"
            aria-pressed="true"
            className="grid h-8 w-8 place-items-center rounded-md bg-[#24253e] text-white"
          >
            <span className="grid gap-1" aria-hidden="true">
              <span className="h-1 w-4 rounded-sm bg-current" />
              <span className="h-1 w-4 rounded-sm bg-current" />
            </span>
          </button>
          <button
            type="button"
            aria-label="Compact row view"
            onClick={() => onPreviewAction("Compact rows")}
            className="grid h-8 w-8 place-items-center rounded-md text-[#a4a5ba] hover:text-white"
          >
            <span className="grid gap-1" aria-hidden="true">
              <span className="h-0.5 w-4 rounded-sm bg-current" />
              <span className="h-0.5 w-4 rounded-sm bg-current" />
              <span className="h-0.5 w-4 rounded-sm bg-current" />
            </span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#111227] text-xs font-bold uppercase tracking-[0.12em] text-[#a6a7bc]">
            <tr className="h-10 border-b border-[#2b2c47]">
              <th scope="col" className="w-[46%] px-4 sm:px-6">Category</th>
              <th scope="col" className="w-[18%] px-3 text-right">Assigned</th>
              <th scope="col" className="w-[18%] px-3 text-right">Activity</th>
              <th scope="col" className="w-[18%] px-4 text-right sm:px-6">Available</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group}>
              <tr className="h-10 border-b border-[#2b2c47] bg-[#1b1c32]">
                <th
                  scope="rowgroup"
                  colSpan={4}
                  className="px-4 text-xs font-bold tracking-wide text-[#efeff8] sm:px-6"
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon name="chevron-down" className="h-3.5 w-3.5 text-[#b6b7ca]" />
                    {group}
                  </span>
                </th>
              </tr>
              {rows
                .filter((row) => row.group === group)
                .map((row) => (
                  <tr
                    key={row.id}
                    className={`h-[3.6rem] border-b border-[#282940] transition-colors ${
                      selectedCategoryId === row.id
                        ? "bg-[#232448]"
                        : "hover:bg-[#17182e]"
                    }`}
                  >
                    <th scope="row" className="px-4 font-medium sm:px-6">
                      <button
                        type="button"
                        aria-pressed={selectedCategoryId === row.id}
                        onClick={() => onSelectCategory(row)}
                        className="flex min-h-[3.5rem] w-full min-w-0 items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#8588ff]"
                      >
                        <span
                          aria-hidden="true"
                          className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-sm ${
                            row.status === "overspent"
                              ? "bg-[#52202e] text-[#ff8790]"
                              : row.status === "funded"
                                ? "bg-[#273c22] text-[#a8db76]"
                                : "bg-[#34354e] text-[#cacbde]"
                          }`}
                        >
                          {row.status === "overspent" ? "!" : row.status === "funded" ? "✓" : "•"}
                        </span>
                        <span className="min-w-0 truncate text-sm text-[#f2f1fa]">
                          {row.name}
                        </span>
                        {row.note ? (
                          <span className="hidden truncate text-xs font-normal text-[#b4b4c8] lg:block">
                            {row.note}
                          </span>
                        ) : null}
                      </button>
                    </th>
                    <td className="px-3 text-right text-xs tabular-nums text-[#e7e7f0]">
                      {money(row.assigned)}
                    </td>
                    <td className="px-3 text-right text-xs tabular-nums text-[#c5c6d6]">
                      {row.activity > 0 ? `−${money(row.activity)}` : money(0)}
                    </td>
                    <td className="px-4 text-right sm:px-6">
                      <AvailableAmount row={row} />
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
        {rows.length === 0 ? (
          <div className="grid min-h-48 place-items-center px-6 text-center text-sm text-[#b7b8cb]">
            Nothing matches this filter.
          </div>
        ) : null}
      </div>
    </section>
  );
}
