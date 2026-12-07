// Client safe: default values and descriptions for every setting.
// The database is the source of truth. These defaults are used only when a key is missing.

export type Settings = {
  event_name: string;
  label_committee: string;
  label_portfolio: string;
  fee_somaiya: number;
  fee_outside: number;
  upi_qr_path: string;
  upi_id: string;
  registration_cap: number;
  somaiya_colleges: string[];
  w_events: number;
  cap_events: number;
  w_awards: number;
  cap_awards: number;
  w_role: number;
  w_cert: number;
  w_merit: number;
  first_timer_key_penalty: number;
  carry_over_boost: number;
  reserved_first_timer_share: number;
  balance_tolerance: number;
  key_gap_threshold: number;
  college_cluster_max: number;
  threshold_min_total_paid: number;
  threshold_min_per_committee: number;
  show_tiers: boolean;
  mailer_url: string;
  email_sender_name: string;
  email_batch_size: number;
  email_throttle_ms: number;
  max_certificate_mb: number;
  refund_policy: string;
  contact_email: string;
};

export const DEFAULT_SETTINGS: Settings = {
  event_name: "Somaiya Youth Parliament",
  label_committee: "Committee",
  label_portfolio: "Portfolio",
  fee_somaiya: 500,
  fee_outside: 700,
  upi_qr_path: "",
  upi_id: "",
  registration_cap: 200,
  somaiya_colleges: ["K J Somaiya College of Engineering"],
  w_events: 2,
  cap_events: 10,
  w_awards: 3,
  cap_awards: 5,
  w_role: 4,
  w_cert: 3,
  w_merit: 0.5,
  first_timer_key_penalty: 15,
  carry_over_boost: 3,
  reserved_first_timer_share: 30,
  balance_tolerance: 5,
  key_gap_threshold: 2,
  college_cluster_max: 10,
  threshold_min_total_paid: 60,
  threshold_min_per_committee: 8,
  show_tiers: false,
  mailer_url: "",
  email_sender_name: "Somaiya Debating Society",
  email_batch_size: 20,
  email_throttle_ms: 1200,
  max_certificate_mb: 3,
  refund_policy: "",
  contact_email: "",
};

type Field = {
  key: keyof Settings;
  label: string;
  type: "text" | "number" | "boolean" | "textarea" | "list";
  help?: string;
  step?: string;
};

export const SETTINGS_GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: "Event and labels",
    fields: [
      { key: "event_name", label: "Event name", type: "text" },
      { key: "label_committee", label: "Label for Committee", type: "text", help: "Shown everywhere in the UI and emails." },
      { key: "label_portfolio", label: "Label for Portfolio", type: "text" },
      { key: "show_tiers", label: "Show tier labels to delegates", type: "boolean" },
      { key: "contact_email", label: "Contact email shown to delegates", type: "text" },
      { key: "refund_policy", label: "Refund policy (shown on the registration page)", type: "textarea" },
    ],
  },
  {
    title: "Fees and payment",
    fields: [
      { key: "fee_somaiya", label: "Fee for Somaiya students (Rs)", type: "number" },
      { key: "fee_outside", label: "Fee for other colleges (Rs)", type: "number" },
      { key: "upi_id", label: "UPI ID (shown under the QR, optional)", type: "text" },
      { key: "somaiya_colleges", label: "Somaiya college options (one per line)", type: "list" },
      { key: "max_certificate_mb", label: "Max certificate size (MB)", type: "number", step: "0.5" },
    ],
  },
  {
    title: "Capacity and thresholds",
    fields: [
      { key: "registration_cap", label: "Registration cap (then waitlist)", type: "number" },
      { key: "threshold_min_total_paid", label: "Allocation gate: minimum total paid in wave", type: "number" },
      { key: "threshold_min_per_committee", label: "Allocation gate: minimum paid per committee by first choice", type: "number" },
      { key: "reserved_first_timer_share", label: "Reserved first-timer share of Standard seats (%)", type: "number" },
    ],
  },
  {
    title: "Allocation weights",
    fields: [
      { key: "w_events", label: "Weight per past event", type: "number", step: "0.1" },
      { key: "cap_events", label: "Cap on past events counted", type: "number" },
      { key: "w_awards", label: "Weight per award", type: "number", step: "0.1" },
      { key: "cap_awards", label: "Cap on awards counted", type: "number" },
      { key: "w_role", label: "Weight for chair, EB or organiser role", type: "number", step: "0.1" },
      { key: "w_cert", label: "Certificate bonus (approved certificate)", type: "number", step: "0.1" },
      { key: "w_merit", label: "Merit multiplier on Key seats", type: "number", step: "0.05" },
      { key: "first_timer_key_penalty", label: "First-timer penalty on Key seats", type: "number", step: "0.5" },
      { key: "carry_over_boost", label: "Carry-over boost", type: "number", step: "0.5" },
      { key: "balance_tolerance", label: "Committee balance tolerance (above average fill)", type: "number" },
      { key: "key_gap_threshold", label: "Flag Key seats won by a score gap under", type: "number", step: "0.5" },
      { key: "college_cluster_max", label: "Flag same college clusters above (per committee)", type: "number" },
    ],
  },
  {
    title: "Email",
    fields: [
      { key: "mailer_url", label: "Mailer web app URL (Apps Script)", type: "text", help: "Leave empty to use the MAILER_URL environment variable." },
      { key: "email_sender_name", label: "Email sender name", type: "text" },
      { key: "email_batch_size", label: "Emails per batch", type: "number" },
      { key: "email_throttle_ms", label: "Pause between emails (ms)", type: "number" },
    ],
  },
];
