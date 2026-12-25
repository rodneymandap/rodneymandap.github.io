export default function BudgetActionIcon({ action }: { action: "edit" | "delete" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      {action === "edit"
        ? <path d="m4 20 4-.8L19 8.2 15.8 5 4.8 16 4 20ZM14.5 6.3l3.2 3.2" />
        : <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />}
    </svg>
  );
}
