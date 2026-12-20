-- Tables for whatsapp-ai-agent.
-- RLS is enabled with no policies: only the server (service_role key) can read or write.
-- The public anon key of your Supabase project cannot see customer chats.

create table public.processed_messages (
  id text primary key,
  created_at timestamptz not null default now()
);

create table public.conversations (
  phone text primary key,
  status text not null default 'bot' check (status in ('bot', 'human')),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id bigint generated always as identity primary key,
  phone text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index messages_phone_id_idx on public.messages (phone, id desc);

create table public.appointments (
  id bigint generated always as identity primary key,
  phone text not null,
  name text not null,
  service text not null,
  date date not null,
  time time not null,
  notes text,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  created_at timestamptz not null default now()
);
-- Two bookings can never take the same slot, even if two customers confirm at once.
create unique index appointments_slot_idx on public.appointments (date, time) where status = 'booked';

alter table public.processed_messages enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.appointments enable row level security;
