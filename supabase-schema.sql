-- ============================================================
-- Финальный SQL для базы Cerno: пересоздаёт таблицу с нужным набором полей
-- и выдаёт права ролям. Выполни целиком в SQL Editor и нажми «Запуск».
-- ============================================================

-- Удаляем старую таблицу и её политики (если были)
drop table if exists public.applications cascade;

-- Создаём таблицу заново — со всеми полями, которые использует сервер
create table public.applications (
  id text primary key,
  name text not null,
  last_name text not null,
  age text,
  email text not null,
  pc text,
  experience text,
  role text,
  status text not null default 'pending'
    check (status in ('pending','accepted','rejected','question')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

-- Индекс для быстрого поиска по e-mail
create index applications_email_idx on public.applications (email);

-- Права: разрешить роли service_role (ею работает сервер) все операции
grant select, insert, update, delete on public.applications to service_role;
grant all on public.applications to postgres;

-- Включаем защиту на уровне строк
alter table public.applications enable row level security;

-- Политики для анонимных посетителей сайта (подача и чтение статуса)
drop policy if exists "anon insert applications" on public.applications;
create policy "anon insert applications" on public.applications
  for insert to anon with check (true);

drop policy if exists "anon select applications" on public.applications;
create policy "anon select applications" on public.applications
  for select to anon using (true);