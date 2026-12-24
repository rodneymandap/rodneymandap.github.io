import { previewAccounts } from "./data";
import { Icon } from "./icons";
import type { PreviewAccount } from "./types";

const money = (amount: number) =>
  `${amount < 0 ? "−" : ""}₱${Math.abs(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const navItems = [
  { label: "Plan", icon: "plan" as const },
  { label: "Reflect", icon: "reflect" as const },
];

export function Sidebar({
  selectedAccountId,
  onSelectAccount,
  onPreviewAction,
  onClose,
}: {
  selectedAccountId: string | null;
  onSelectAccount: (account: PreviewAccount) => void;
  onPreviewAction: (action: string) => void;
  onClose?: () => void;
}) {
  const accountGroups = ["Cash", "Credit", "Loans"];

  return (
    <aside className="flex h-full min-h-dvh flex-col border-r border-[#2b2c47] bg-[#151630]">
      <div className="flex items-center gap-2 p-3">
        <button
          type="button"
          onClick={() => onPreviewAction("Workspace menu")}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl bg-[#393a54] px-3 py-3 text-left text-white transition-colors hover:bg-[#44455f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]"
        >
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[#6265ff] text-white">
            <Icon name="brand" className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1 truncate text-lg font-semibold">Morrow</span>
          <Icon name="chevron-down" className="h-4 w-4 text-[#c1c2d6]" />
        </button>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="grid h-11 w-11 place-items-center rounded-xl bg-[#393a54] text-white md:hidden"
          >
            <Icon name="close" />
          </button>
        ) : null}
      </div>

      <nav aria-label="Main navigation" className="space-y-1 px-3 pb-4 pt-1">
        {navItems.map((item) => (
          <button
            key={item.label}
            type="button"
            aria-current={item.label === "Plan" ? "page" : undefined}
            onClick={() => item.label !== "Plan" && onPreviewAction(item.label)}
            className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff] ${
              item.label === "Plan"
                ? "bg-[#23245d] text-white"
                : "text-[#d4d5e8] hover:bg-[#20213b]"
            }`}
          >
            <Icon name={item.icon} className="h-5 w-5" />
            {item.label}
          </button>
        ))}
        <div className="pt-1">
          <div className="mb-2 flex items-center gap-3 px-3 py-2 text-base font-semibold text-white">
            <Icon name="accounts" className="h-5 w-5" />
            <span>Accounts</span>
          </div>
          <div className="max-h-[min(48vh,34rem)] space-y-4 overflow-y-auto pr-1">
            {accountGroups.map((group) => (
              <section key={group} aria-label={`${group} accounts`}>
                <h2 className="flex items-center justify-between px-3 pb-1 text-xs font-bold uppercase tracking-[0.16em] text-[#a6a7c0]">
                  <span>{group}</span>
                  <span className="font-medium tracking-normal text-[#c9c9d8]">
                    {money(
                      previewAccounts
                        .filter((account) => account.group === group)
                        .reduce((sum, account) => sum + account.balance, 0),
                    )}
                  </span>
                </h2>
                <ul className="space-y-0.5">
                  {previewAccounts
                    .filter((account) => account.group === group)
                    .map((account) => (
                      <li key={account.id}>
                        <button
                          type="button"
                          aria-pressed={selectedAccountId === account.id}
                          onClick={() => {
                            onSelectAccount(account);
                            onClose?.();
                          }}
                          className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-3 text-left text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8588ff] ${
                            selectedAccountId === account.id
                              ? "bg-[#292a50] text-white"
                              : "text-[#e4e4f0] hover:bg-[#20213b]"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                account.balance < 0 ? "bg-[#ed5867]" : "bg-[#a5a6c1]"
                              }`}
                            />
                            <span className="truncate">{account.name}</span>
                          </span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              account.balance < 0 ? "text-[#ff6574]" : "text-[#d6d6e4]"
                            }`}
                          >
                            {money(account.balance)}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </nav>

      <div className="mt-auto space-y-2 border-t border-[#2b2c47] p-3">
        <button
          type="button"
          onClick={() => onPreviewAction("Add account")}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#393a54] px-3 text-sm font-semibold text-[#f4f3ff] transition-colors hover:bg-[#44455f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]"
        >
          <Icon name="plus" />
          Add account
        </button>
        <button
          type="button"
          onClick={() => onPreviewAction("Bank connections")}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#393a54] px-3 text-sm font-semibold text-[#f4f3ff] transition-colors hover:bg-[#44455f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8588ff]"
        >
          <Icon name="bank" />
          Bank connections
        </button>
        <p className="pt-1 text-center text-xs text-[#b6b7c9]">Preview workspace · sample data</p>
      </div>
    </aside>
  );
}
