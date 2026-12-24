export type PreviewAccount = {
  id: string;
  name: string;
  group: string;
  balance: number;
};

export type PreviewCategory = {
  id: string;
  name: string;
  group: string;
  assigned: number;
  activity: number;
  available: number;
  status: "funded" | "to-fill" | "overspent" | "available";
  note?: string;
};

export type PreviewFilter =
  | "All"
  | "Overspent"
  | "Underfunded"
  | "Available"
  | "To fill";
