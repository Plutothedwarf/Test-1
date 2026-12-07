-- Somaiya Youth Parliament Registration System: initial schema.
-- Run this in the Supabase SQL editor (or with `supabase db push`).
-- Row level security is enabled on every table with NO policies, so only the
-- service role (used by the Next.js server) can read or write. The browser never
-- talks to these tables.

create extension if not exists pgcrypto;
create extension if not exists citext;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type portfolio_tier as enum ('key', 'standard', 'general');
exception when duplicate_object then null; end $$;

do $$ begin
  create type wave_status as enum ('draft', 'open', 'closed', 'allocated');
exception when duplicate_object then null; end $$;

do $$ begin
  create type certificate_status as enum ('none', 'pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type registration_status as enum ('registered', 'paid', 'allocated', 'waitlisted', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type run_status as enum ('draft', 'finalized');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists admins (
  email citext primary key,
  name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists committees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  agenda text not null default '',
  study_guide_url text not null default '',
  delegate_cap integer not null default 50 check (delegate_cap >= 0),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists portfolios (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  name text not null,
  description text not null default '',
  tier portfolio_tier not null default 'general',
  seats integer not null default 1 check (seats >= 1),
  reserved_for_first_timers boolean not null default false,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists portfolios_committee_idx on portfolios(committee_id);

create table if not exists waves (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status wave_status not null default 'draft',
  opens_at timestamptz,
  closes_at timestamptz,
  created_at timestamptz not null default now()
);
-- Only one wave may be open at a time.
create unique index if not exists waves_one_open on waves((status)) where status = 'open';

create table if not exists wave_portfolios (
  wave_id uuid not null references waves(id) on delete cascade,
  portfolio_id uuid not null references portfolios(id) on delete cascade,
  primary key (wave_id, portfolio_id)
);

create table if not exists team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  referral_code text not null unique,
  token text not null unique default encode(gen_random_bytes(18), 'hex'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists registrations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  wave_id uuid references waves(id) on delete set null,
  name text not null,
  email citext not null unique,
  phone text not null,
  college text not null,
  is_somaiya boolean not null default false,
  first_timer boolean not null default true,
  past_events_count integer not null default 0 check (past_events_count >= 0),
  awards_count integer not null default 0 check (awards_count >= 0),
  held_chair_role boolean not null default false,
  experience_text text not null default '',
  accepts_fourth_preference boolean not null default false,
  certificate_path text,
  certificate_status certificate_status not null default 'none',
  -- Not unique by constraint: duplicates are accepted but flagged (see flags).
  transaction_id text check (transaction_id is null or transaction_id ~ '^[0-9]{12}$'),
  screenshot_path text,
  amount_due integer not null default 0,
  referral_code text,
  referred_by_dropdown text,
  status registration_status not null default 'registered',
  status_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  consent boolean not null default false,
  is_test boolean not null default false,
  admin_notes text not null default '',
  -- Extra columns (see CLAUDE.md implementation notes)
  flags text[] not null default '{}',
  carry_over boolean not null default false,
  was_waitlisted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists registrations_status_idx on registrations(status);
create index if not exists registrations_wave_idx on registrations(wave_id);
create index if not exists registrations_txn_idx on registrations(transaction_id);
create index if not exists registrations_ref_idx on registrations(referral_code);

create table if not exists preferences (
  registration_id uuid not null references registrations(id) on delete cascade,
  rank smallint not null check (rank between 1 and 4),
  committee_id uuid not null references committees(id) on delete restrict,
  portfolio_id uuid references portfolios(id) on delete set null,
  primary key (registration_id, rank),
  unique (registration_id, committee_id)
);
create index if not exists preferences_committee_idx on preferences(committee_id);
create index if not exists preferences_portfolio_idx on preferences(portfolio_id);

create table if not exists allocation_runs (
  id uuid primary key default gen_random_uuid(),
  wave_id uuid not null references waves(id) on delete cascade,
  seed text not null,
  settings_snapshot jsonb not null default '{}',
  summary jsonb not null default '{}',
  created_by text not null,
  status run_status not null default 'draft',
  created_at timestamptz not null default now(),
  finalized_at timestamptz
);

create table if not exists allocations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references allocation_runs(id) on delete cascade,
  registration_id uuid not null references registrations(id) on delete cascade,
  portfolio_id uuid references portfolios(id) on delete set null,
  locked boolean not null default false,
  reason text not null default '',
  flags text[] not null default '{}',
  released boolean not null default false,
  needs_resend boolean not null default false,
  rank smallint,
  score numeric not null default 0,
  updated_at timestamptz not null default now(),
  unique (run_id, registration_id)
);
create index if not exists allocations_portfolio_idx on allocations(portfolio_id);
create index if not exists allocations_registration_idx on allocations(registration_id);

create table if not exists email_templates (
  type text primary key,
  subject text not null,
  body_html text not null,
  updated_at timestamptz not null default now()
);

create table if not exists email_log (
  id bigint generated always as identity primary key,
  registration_id uuid references registrations(id) on delete cascade,
  type text not null,
  status text not null, -- sent, failed, skipped_test
  error text,
  to_email text,
  sent_at timestamptz not null default now()
);
create index if not exists email_log_reg_type_idx on email_log(registration_id, type);

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  admin_email text not null,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on audit_log(created_at desc);

-- ---------------------------------------------------------------------------
-- Row level security: enabled everywhere, no policies.
-- ---------------------------------------------------------------------------
alter table settings enable row level security;
alter table admins enable row level security;
alter table committees enable row level security;
alter table portfolios enable row level security;
alter table waves enable row level security;
alter table wave_portfolios enable row level security;
alter table team_members enable row level security;
alter table registrations enable row level security;
alter table preferences enable row level security;
alter table allocation_runs enable row level security;
alter table allocations enable row level security;
alter table email_templates enable row level security;
alter table email_log enable row level security;
alter table audit_log enable row level security;

-- ---------------------------------------------------------------------------
-- Storage: one private bucket for screenshots, certificates and the QR image.
-- No storage policies, so only the service role can read or write.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads', 'uploads', false, 6291456)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------------
-- Default settings
-- ---------------------------------------------------------------------------
insert into settings (key, value) values
  ('event_name', '"Somaiya Youth Parliament 2027"'),
  ('label_committee', '"Committee"'),
  ('label_portfolio', '"Portfolio"'),
  ('fee_somaiya', '500'),
  ('fee_outside', '700'),
  ('upi_qr_path', '""'),
  ('upi_id', '""'),
  ('registration_cap', '200'),
  ('somaiya_colleges', '["K J Somaiya College of Engineering", "K J Somaiya Institute of Management", "K J Somaiya College of Science and Commerce", "S K Somaiya College", "K J Somaiya College of Arts and Commerce", "Somaiya Vidyavihar University (other)"]'),
  ('w_events', '2'),
  ('cap_events', '10'),
  ('w_awards', '3'),
  ('cap_awards', '5'),
  ('w_role', '4'),
  ('w_cert', '3'),
  ('w_merit', '0.5'),
  ('first_timer_key_penalty', '15'),
  ('carry_over_boost', '3'),
  ('reserved_first_timer_share', '30'),
  ('balance_tolerance', '5'),
  ('key_gap_threshold', '2'),
  ('college_cluster_max', '10'),
  ('threshold_min_total_paid', '60'),
  ('threshold_min_per_committee', '8'),
  ('show_tiers', 'false'),
  ('mailer_url', '""'),
  ('email_sender_name', '"Somaiya Debating Society"'),
  ('email_batch_size', '20'),
  ('email_throttle_ms', '1200'),
  ('max_certificate_mb', '3'),
  ('refund_policy', '"Registration fees are non refundable once your payment is verified, except if the event is cancelled. If you cancel before payment verification, write to the organisers for a refund."'),
  ('contact_email', '"debsoc@somaiya.edu"')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Default email templates (editable in the admin panel)
-- ---------------------------------------------------------------------------
insert into email_templates (type, subject, body_html) values
('confirmation', 'Registration received: {{event_name}}',
 '<p>Hi {{name}},</p><p>Thank you for registering for <b>{{event_name}}</b>. We have received your form and your payment details for Rs {{amount}}.</p><p>Our team will verify your payment shortly. You can check your status at any time here:</p><p><a href="{{status_link}}">{{status_link}}</a></p><p>Keep this link private. It is your personal status page.</p><p>Regards,<br>Somaiya Debating Society</p>'),
('payment_verified', 'Payment verified: {{event_name}}',
 '<p>Hi {{name}},</p><p>Your payment of Rs {{amount}} for <b>{{event_name}}</b> has been verified. Your seat is confirmed.</p><p>Allocations are released in batches. We will email you as soon as yours is ready. Status page: <a href="{{status_link}}">{{status_link}}</a></p><p>Regards,<br>Somaiya Debating Society</p>'),
('allocation', 'Your allocation: {{event_name}}',
 '<p>Hi {{name}},</p><p>We are happy to share your allocation for <b>{{event_name}}</b>.</p><p><b>{{committee}}</b><br>{{portfolio}}</p><p>Agenda: {{agenda}}</p><p>Study guide: <a href="{{study_guide_link}}">{{study_guide_link}}</a></p><p>Status page: <a href="{{status_link}}">{{status_link}}</a></p><p>See you there,<br>Somaiya Debating Society</p>'),
('reminder', 'Reminder: {{event_name}}',
 '<p>Hi {{name}},</p><p>This is a reminder about <b>{{event_name}}</b>. You are in <b>{{committee}}</b> as <b>{{portfolio}}</b>.</p><p>Study guide: <a href="{{study_guide_link}}">{{study_guide_link}}</a></p><p>Status page: <a href="{{status_link}}">{{status_link}}</a></p><p>Regards,<br>Somaiya Debating Society</p>'),
('cancellation', 'Registration cancelled: {{event_name}}',
 '<p>Hi {{name}},</p><p>Your registration for <b>{{event_name}}</b> has been cancelled. If this was a mistake, reply to this email and we will help.</p><p>Regards,<br>Somaiya Debating Society</p>')
on conflict (type) do nothing;

-- ---------------------------------------------------------------------------
-- Admins: replace these with the two real admin Google accounts.
-- ---------------------------------------------------------------------------
-- insert into admins (email, name) values
--   ('admin.one@somaiya.edu', 'Admin One'),
--   ('admin.two@somaiya.edu', 'Admin Two');
