-- Confidence bets: each answer is bet at 1x, 2x or 3x. Right answers earn the bet, wrong ones lose it.
-- score stays the number of correct answers; points is the bet total, between -3*total and 3*total.
alter table public.attempts add column points int not null default 0;

drop policy "Anyone can record an attempt" on public.attempts;
create policy "Anyone can record an attempt" on public.attempts for insert to anon, authenticated
  with check (
    score >= 0 and total > 0 and score <= total
    and points between -3 * total and 3 * total
  );
