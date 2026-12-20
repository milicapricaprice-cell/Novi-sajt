-- MILICA GELUK - FOOTBALL TIPS
-- Pokreni ovaj SQL u Supabase SQL Editor-u (jednom).
-- Tabele koristi samo Edge Function "api" preko service role kljuca.
-- RLS je ukljucen i nema javnih politika, pa anon kljuc ne moze direktno da cita podatke.

create extension if not exists pgcrypto;

create table if not exists public.mg_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  vip_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.mg_sessions (
  token text primary key,
  user_id uuid not null references public.mg_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists mg_sessions_user_idx on public.mg_sessions(user_id);

create table if not exists public.mg_tips (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('free', 'vip')),
  tip_date date not null default (now() at time zone 'Europe/Belgrade')::date,
  home text not null,
  away text not null,
  pick text not null,
  odds text,
  kickoff text,
  note text,
  result text not null default 'pending' check (result in ('pending', 'win', 'loss', 'void')),
  created_at timestamptz not null default now()
);

create index if not exists mg_tips_kind_idx on public.mg_tips(kind, created_at desc);

alter table public.mg_users enable row level security;
alter table public.mg_sessions enable row level security;
alter table public.mg_tips enable row level security;

-- Prvi admin:
-- 1) Registruj se na sajtu sa email adresom koju zelis da bude administratorka.
-- 2) Zatim ovde upisi tu adresu (malim slovima):
-- update public.mg_users set role = 'admin' where email = 'tvoja-adresa@primer.com';
