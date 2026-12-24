type IconName =
  | "brand"
  | "plan"
  | "reflect"
  | "accounts"
  | "chevron-down"
  | "chevron-right"
  | "chevron-left"
  | "chevron-up"
  | "plus"
  | "clock"
  | "undo"
  | "redo"
  | "filter"
  | "member"
  | "alert"
  | "check"
  | "bolt"
  | "bank"
  | "wallet"
  | "calendar"
  | "close"
  | "edit"
  | "spark";

const paths: Record<IconName, string> = {
  brand: "M12 3 14 9l6-3-3 6 6 2-6 2 3 6-6-3-2 6-2-6-6 3 3-6-6-2 6-2-3-6 6 3 2-6Z",
  plan: "M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h4",
  reflect: "M4 19V9m5 10V5m5 14v-7m5 7V3 M2 21h20",
  accounts: "M3 7h18v13H3z M3 7V4h15v3 M16 12h5v4h-5z",
  "chevron-down": "m6 9 6 6 6-6",
  "chevron-right": "m9 18 6-6-6-6",
  "chevron-left": "m15 18-6-6 6-6",
  "chevron-up": "m18 15-6-6-6 6",
  plus: "M12 5v14 M5 12h14",
  clock: "M12 8v4l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  undo: "M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-2",
  redo: "m15 14 5-5-5-5 M20 9H10a6 6 0 0 0 0 12h2",
  filter: "M4 6h16 M7 12h10 M10 18h4",
  member: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M20 8v6 M23 11h-6",
  alert: "M12 3 2.5 20h19L12 3Z M12 9v4m0 3h.01",
  check: "m5 12 4 4L19 6",
  bolt: "m13 2-3 9h7L8 22l3-9H4l9-11Z",
  bank: "m3 10 9-7 9 7 M5 10v10 M9 10v10 M15 10v10 M19 10v10 M3 21h18",
  wallet: "M4 6.5A2.5 2.5 0 0 1 6.5 4H20v16H6a3 3 0 0 1-3-3V6.5Z M3 8h17 M16 13h4",
  calendar: "M4 5h16v16H4z M8 3v4m8-4v4M4 10h16",
  close: "m6 6 12 12M18 6 6 18",
  edit: "m4 16.5-.8 4.3 4.3-.8L20 7.5 16.5 4 4 16.5Z M14.5 6l3.5 3.5",
  spark: "m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z M19 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z",
};

export function Icon({
  name,
  className = "h-4 w-4",
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export type { IconName };
