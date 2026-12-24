import Head from "next/head";
import { useState } from "react";
import { BudgetHeader } from "../components/budget-preview/budget-header";
import { BudgetTable } from "../components/budget-preview/budget-table";
import { previewCategories } from "../components/budget-preview/data";
import { Inspector } from "../components/budget-preview/inspector";
import { Sidebar } from "../components/budget-preview/sidebar";
import type {
  PreviewAccount,
  PreviewCategory,
  PreviewFilter,
} from "../components/budget-preview/types";

export default function BudgetPreviewPage() {
  const [month, setMonth] = useState(() => new Date(2026, 11, 1));
  const [filter, setFilter] = useState<PreviewFilter>("All");
  const [selectedAccount, setSelectedAccount] = useState<PreviewAccount | null>(
    null,
  );
  const [selectedCategory, setSelectedCategory] = useState<PreviewCategory | null>(
    previewCategories[1],
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const showPreviewNotice = (action: string) => {
    setNotice(`${action} is a visual preview. No budget changes are saved.`);
    window.setTimeout(() => setNotice(""), 3200);
  };

  const changeMonth = (direction: -1 | 1) => {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1));
  };

  const selectAccount = (account: PreviewAccount) => {
    setSelectedAccount(account);
    setSelectedCategory(null);
  };

  const selectCategory = (category: PreviewCategory) => {
    setSelectedCategory(category);
    setSelectedAccount(null);
  };

  return (
    <>
      <Head>
        <title>Budget preview | Morrow</title>
        <meta
          name="description"
          content="A visual-only budget planner preview using illustrative sample data."
        />
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <main className="min-h-dvh bg-[#0d0e22] font-sans text-[#f2f1fb] xl:h-dvh xl:overflow-hidden">
        <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[15.5rem_minmax(0,1fr)] xl:h-full xl:min-h-0 xl:grid-cols-[15.5rem_minmax(36rem,1fr)_21rem]">
          <div className="hidden min-h-dvh md:block xl:min-h-0">
            <Sidebar
              selectedAccountId={selectedAccount?.id ?? null}
              onSelectAccount={selectAccount}
              onPreviewAction={showPreviewNotice}
            />
          </div>

          <section className="min-w-0 xl:min-h-0 xl:overflow-y-auto">
            <BudgetHeader
              month={month}
              filter={filter}
              onMonthChange={changeMonth}
              onFilterChange={setFilter}
              onPreviewAction={showPreviewNotice}
              onOpenMenu={() => setMobileNavOpen(true)}
            />
            {selectedAccount ? (
              <div className="xl:hidden">
                <Inspector
                  account={selectedAccount}
                  category={null}
                  onPreviewAction={showPreviewNotice}
                />
              </div>
            ) : null}
            <BudgetTable
              filter={filter}
              selectedCategoryId={selectedCategory?.id ?? ""}
              onSelectCategory={selectCategory}
              onPreviewAction={showPreviewNotice}
            />
            <div className="border-t border-[#2b2c47] px-4 py-3 text-center text-xs text-[#aeb0c5] sm:px-6">
              Illustrative sample data · This preview does not save changes
            </div>
          </section>

          <div
            className={
              selectedAccount
                ? "hidden xl:block"
                : "md:col-span-2 xl:col-span-1"
            }
          >
            <Inspector
              account={selectedAccount}
              category={selectedAccount ? null : selectedCategory}
              onPreviewAction={showPreviewNotice}
            />
          </div>
        </div>

        {mobileNavOpen ? (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileNavOpen(false)}
              className="absolute inset-0 bg-black/60"
            />
            <div className="relative h-full w-[min(19rem,88vw)] shadow-2xl shadow-black/40">
              <Sidebar
                selectedAccountId={selectedAccount?.id ?? null}
                onSelectAccount={selectAccount}
                onPreviewAction={showPreviewNotice}
                onClose={() => setMobileNavOpen(false)}
              />
            </div>
          </div>
        ) : null}

        {notice ? (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-[#55577b] bg-[#292a42] px-4 py-3 text-center text-xs font-medium text-[#f4f3ff] shadow-xl shadow-black/30"
          >
            {notice}
          </div>
        ) : null}
      </main>
    </>
  );
}
