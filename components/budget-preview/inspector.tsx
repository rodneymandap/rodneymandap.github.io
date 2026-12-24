import { Icon } from "./icons";
import type { PreviewAccount, PreviewCategory } from "./types";

const money = (amount: number) =>
  `${amount < 0 ? "−" : ""}₱${Math.abs(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function Inspector({
  account,
  category,
  onPreviewAction,
}: {
  account: PreviewAccount | null;
  category: PreviewCategory | null;
  onPreviewAction: (action: string) => void;
}) {
  const title = account?.name ?? category?.name ?? "December overview";

  return (
    <aside
      aria-label="Budget details"
      className="border-t border-[#2b2c47] bg-[#111227] p-4 sm:p-5 md:col-span-2 xl:col-span-1 xl:h-dvh xl:overflow-y-auto xl:border-l xl:border-t-0"
    >
      <div className="flex items-start justify-between gap-3 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          {account ? (
            <Icon name={account.group === "Cash" ? "wallet" : account.group === "Credit" ? "accounts" : "bank"} className="h-5 w-5 shrink-0 text-[#9da0ff]" />
          ) : category ? (
            <span aria-hidden="true" className="text-lg">{category.status === "overspent" ? "!" : "•"}</span>
          ) : null}
          <h2 className="truncate text-lg font-bold tracking-tight text-[#f2f1fb]">
            {title}
          </h2>
        </div>
        <button
          type="button"
          aria-label="Edit details"
          onClick={() => onPreviewAction("Edit details")}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#aeb0c6] hover:bg-[#24253e] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff]"
        >
          <Icon name="edit" />
        </button>
      </div>

      {account ? (
        <div className="space-y-4">
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <p className="text-xs font-medium text-[#b7b8cb]">Current balance</p>
            <p className={`mt-2 text-2xl font-bold tabular-nums ${account.balance < 0 ? "text-[#ff6878]" : "text-white"}`}>
              {money(account.balance)}
            </p>
            <p className="mt-1 text-xs text-[#b6b7c9]">{account.group} account · sample data</p>
          </section>
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <h3 className="text-sm font-semibold text-[#efeff8]">This month</h3>
            <dl className="mt-3 space-y-3 text-xs">
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Starting balance</dt><dd className="tabular-nums text-white">{money(account.balance + 1250)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Transactions</dt><dd className="tabular-nums text-white">12</dd>
              </div>
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Last updated</dt><dd className="text-white">Today</dd>
              </div>
            </dl>
          </section>
          <button
            type="button"
            onClick={() => onPreviewAction("View account transactions")}
            className="min-h-11 w-full rounded-lg bg-[#292a5a] px-4 text-sm font-semibold text-[#dedfff] transition-colors hover:bg-[#34366e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]"
          >
            View transactions
          </button>
          <p className="text-center text-xs text-[#b6b7c9]">
            Account details are shown here—no separate page.
          </p>
        </div>
      ) : category ? (
        <div className="space-y-4">
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[#b9b9cb]">Available balance</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                category.available < 0
                  ? "bg-[#c53243] text-white"
                  : category.status === "funded"
                    ? "bg-[#78c61d] text-[#142108]"
                    : "bg-[#f4ca19] text-[#171400]"
              }`}>{money(category.available)}</span>
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Assigned this month</dt><dd className="tabular-nums text-white">{money(category.assigned)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Activity</dt><dd className="tabular-nums text-white">{money(category.activity)}</dd>
              </div>
            </dl>
          </section>
          {category.status === "overspent" ? (
            <section className="rounded-xl bg-[#531421] p-4 text-xs leading-5 text-[#fff0f2]">
              <p className="font-semibold">This category is overspent.</p>
              <p className="mt-1 text-[#f8cbd0]">
                Move money from another category to keep your plan balanced.
              </p>
            </section>
          ) : null}
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <h3 className="text-sm font-semibold text-[#efeff8]">Target</h3>
            <p className="mt-2 text-xs text-[#b8b8ca]">{category.note ?? "No target set"}</p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#414258]">
              <div
                className={`h-full rounded-full ${category.status === "overspent" ? "bg-[#d64250]" : "bg-[#f4ca19]"}`}
                style={{ width: `${Math.min(100, category.assigned > 0 ? (category.activity / category.assigned) * 100 : 0)}%` }}
              />
            </div>
          </section>
          <button
            type="button"
            onClick={() => onPreviewAction("Assign to category")}
            className="min-h-11 w-full rounded-lg bg-[#f4d54a] px-4 text-sm font-bold text-[#27220a] transition-colors hover:bg-[#ffe16a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff0a8]"
          >
            Assign funds
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <h3 className="text-sm font-semibold text-[#efeff8]">December summary</h3>
            <dl className="mt-4 space-y-4 text-xs">
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Left from last month</dt><dd className="tabular-nums text-white">₱40,000.00</dd>
              </div>
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Assigned this month</dt><dd className="tabular-nums text-white">₱5,000.00</dd>
              </div>
              <div className="flex justify-between gap-3 text-[#b8b8ca]">
                <dt>Activity</dt><dd className="tabular-nums text-white">−₱12,000.00</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-[#35364d] pt-3 text-[#efeff8]">
                <dt>Available</dt><dd className="tabular-nums font-semibold">₱28,000.00</dd>
              </div>
            </dl>
          </section>
          <section className="rounded-xl bg-[#1b1c32] p-4">
            <div className="flex items-center justify-between text-sm font-semibold text-[#efeff8]">
              <h3>Monthly targets</h3>
              <span className="text-[#f4ca19]">61%</span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#414258]">
              <div className="h-full w-3/5 rounded-full bg-[#ee6253]" />
            </div>
            <p className="mt-3 text-xs text-[#b8b8ca]">Expected income</p>
            <p className="mt-1 text-right text-sm font-semibold tabular-nums text-white">₱60,000.00</p>
          </section>
          <button
            type="button"
            onClick={() => onPreviewAction("Auto-assign")}
            className="flex min-h-11 w-full items-center justify-between rounded-lg bg-[#292a42] px-4 text-sm font-semibold text-[#efeff8] transition-colors hover:bg-[#35364e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]"
          >
            <span className="inline-flex items-center gap-2"><Icon name="bolt" className="h-4 w-4 text-[#c2c3ff]" />Auto-assign</span>
            <Icon name="chevron-right" />
          </button>
          <section className="rounded-xl bg-[#24253d] p-4 text-xs leading-5 text-[#c6c7d9]">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#5659a7] text-white">
                <Icon name="spark" />
              </span>
              <p>Small, steady steps can make next month feel more manageable.</p>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
