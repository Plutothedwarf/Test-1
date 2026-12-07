// Shared row types (client safe).
export type Tier = "key" | "standard" | "general";
export type RegStatus = "registered" | "paid" | "allocated" | "waitlisted" | "cancelled";
export type CertStatus = "none" | "pending" | "approved" | "rejected";
export type WaveStatus = "draft" | "open" | "closed" | "allocated";

export type Committee = {
  id: string;
  name: string;
  agenda: string;
  study_guide_url: string;
  delegate_cap: number;
  sort_order: number;
  active: boolean;
};

export type Portfolio = {
  id: string;
  committee_id: string;
  name: string;
  description: string;
  tier: Tier;
  seats: number;
  reserved_for_first_timers: boolean;
  sort_order: number;
  active: boolean;
};

export type Wave = {
  id: string;
  name: string;
  status: WaveStatus;
  opens_at: string | null;
  closes_at: string | null;
  created_at: string;
};

export type Registration = {
  id: string;
  created_at: string;
  wave_id: string | null;
  name: string;
  email: string;
  phone: string;
  college: string;
  is_somaiya: boolean;
  first_timer: boolean;
  past_events_count: number;
  awards_count: number;
  held_chair_role: boolean;
  experience_text: string;
  accepts_fourth_preference: boolean;
  certificate_path: string | null;
  certificate_status: CertStatus;
  transaction_id: string | null;
  screenshot_path: string | null;
  amount_due: number;
  referral_code: string | null;
  referred_by_dropdown: string | null;
  status: RegStatus;
  status_token: string;
  consent: boolean;
  is_test: boolean;
  admin_notes: string;
  flags: string[];
  carry_over: boolean;
  was_waitlisted: boolean;
};

export type Preference = {
  registration_id: string;
  rank: number;
  committee_id: string;
  portfolio_id: string | null;
};

export type TeamMember = {
  id: string;
  name: string;
  referral_code: string;
  token: string;
  active: boolean;
};

export const TIER_LABEL: Record<Tier, string> = { key: "Key", standard: "Standard", general: "General" };

export const FLAG_LABEL: Record<string, string> = {
  duplicate_txn: "Duplicate transaction ID",
  somaiya_email_mismatch: "Somaiya college but non somaiya.edu email",
  rank_3_or_4: "Placed at rank 3 or 4",
  off_list: "Placed off list",
  key_close_gap: "Key seat won by a small score gap",
  college_cluster: "Same college cluster",
  committee_overfilled: "Committee over filled",
  committee_underfilled: "Committee under filled",
  unplaced: "Unplaced",
  moved_by_admin: "Moved by admin",
};

export const STATUS_STYLE: Record<string, string> = {
  registered: "bg-slate-200 text-slate-800",
  paid: "bg-green-100 text-green-800",
  allocated: "bg-blue-100 text-blue-800",
  waitlisted: "bg-amber-100 text-amber-800",
  cancelled: "bg-red-100 text-red-700",
};
