create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  file_path text not null,
  questions jsonb not null,
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  player_name text,
  score int not null,
  total int not null,
  answers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index attempts_quiz_id_idx on public.attempts(quiz_id);

alter table public.quizzes enable row level security;
alter table public.attempts enable row level security;

-- Anyone with a quiz link can play it; quizzes are only written by the Edge Function (service role).
create policy "Anyone can read quizzes" on public.quizzes for select to anon, authenticated using (true);
create policy "Anyone can read attempts" on public.attempts for select to anon, authenticated using (true);
create policy "Anyone can record an attempt" on public.attempts for insert to anon, authenticated
  with check (score >= 0 and total > 0 and score <= total);

-- Private bucket for uploaded notes: PDFs only, 25 MB max.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes', 'notes', false, 26214400, array['application/pdf']);

create policy "Anyone can upload notes" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'notes');
