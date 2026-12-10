-- Live multiplayer games. Anyone can read rooms, players and answers (Realtime streams their changes);
-- every write goes through the security-definer functions below, which check a secret token.
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'question', 'reveal', 'done')),
  current_index int not null default 0,
  question_started_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.room_hosts (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  token uuid not null default gen_random_uuid()
);

create table public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  points int not null default 0,
  correct int not null default 0,
  created_at timestamptz not null default now()
);
create unique index room_players_name_idx on public.room_players (room_id, lower(name));

create table public.player_tokens (
  player_id uuid primary key references public.room_players(id) on delete cascade,
  token uuid not null default gen_random_uuid()
);

create table public.room_answers (
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.room_players(id) on delete cascade,
  question_index int not null,
  picked int not null check (picked between 0 and 3),
  bet int not null check (bet between 1 and 3),
  is_right boolean not null,
  points int not null,
  created_at timestamptz not null default now(),
  primary key (player_id, question_index)
);
create index room_answers_room_idx on public.room_answers (room_id, question_index);

alter table public.rooms enable row level security;
alter table public.room_hosts enable row level security;
alter table public.room_players enable row level security;
alter table public.player_tokens enable row level security;
alter table public.room_answers enable row level security;

create policy "Anyone can read rooms" on public.rooms for select to anon, authenticated using (true);
create policy "Anyone can read room players" on public.room_players for select to anon, authenticated using (true);
create policy "Anyone can read room answers" on public.room_answers for select to anon, authenticated using (true);
-- room_hosts and player_tokens have no policies: only the functions below can read them.
revoke all on public.room_hosts, public.player_tokens from anon, authenticated;

alter publication supabase_realtime add table public.rooms, public.room_players, public.room_answers;

-- Lets clients line their countdown up with the database clock.
create function public.server_time() returns timestamptz
language sql stable set search_path = '' as $$ select now() $$;

create function public.create_room(p_quiz_id uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_code text;
  v_room uuid;
  v_token uuid;
begin
  if not exists (select 1 from public.quizzes q where q.id = p_quiz_id) then
    raise exception 'quiz_not_found';
  end if;
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    begin
      insert into public.rooms (code, quiz_id) values (v_code, p_quiz_id) returning id into v_room;
      exit;
    exception when unique_violation then
      -- That code is taken; draw another.
    end;
  end loop;
  insert into public.room_hosts (room_id) values (v_room) returning token into v_token;
  return json_build_object('room_id', v_room, 'code', v_code, 'host_token', v_token);
end $$;

create function public.join_room(p_code text, p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_name text := btrim(coalesce(p_name, ''));
  v_player uuid;
  v_token uuid;
begin
  select * into v_room from public.rooms r where r.code = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'room_not_found'; end if;
  if v_room.status = 'done' then raise exception 'room_finished'; end if;
  if v_name = '' or char_length(v_name) > 20 then raise exception 'bad_name'; end if;
  begin
    insert into public.room_players (room_id, name) values (v_room.id, v_name) returning id into v_player;
  exception when unique_violation then
    raise exception 'name_taken';
  end;
  insert into public.player_tokens (player_id) values (v_player) returning token into v_token;
  return json_build_object('room_id', v_room.id, 'player_id', v_player, 'player_token', v_token);
end $$;

create function public.host_action(p_room_id uuid, p_token uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_total int;
begin
  if not exists (select 1 from public.room_hosts h where h.room_id = p_room_id and h.token = p_token) then
    raise exception 'not_host';
  end if;
  select * into v_room from public.rooms r where r.id = p_room_id for update;
  select jsonb_array_length(q.questions) into v_total from public.quizzes q where q.id = v_room.quiz_id;

  -- Each action only applies from the matching state, so a double click can't skip a question.
  if p_action = 'start' and v_room.status = 'lobby' then
    update public.rooms set status = 'question', current_index = 0, question_started_at = now() where id = p_room_id;
  elsif p_action = 'reveal' and v_room.status = 'question' then
    update public.rooms set status = 'reveal' where id = p_room_id;
  elsif p_action = 'next' and v_room.status = 'reveal' then
    if v_room.current_index + 1 >= v_total then
      update public.rooms set status = 'done' where id = p_room_id;
    else
      update public.rooms
        set status = 'question', current_index = v_room.current_index + 1, question_started_at = now()
        where id = p_room_id;
    end if;
  elsif p_action = 'end' then
    update public.rooms set status = 'done' where id = p_room_id;
  end if;
end $$;

-- Scores an answer on the server: right answers earn the bet, wrong ones lose it.
create function public.submit_answer(p_player_id uuid, p_token uuid, p_question_index int, p_picked int, p_bet int)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_answer int;
  v_right boolean;
  v_points int;
begin
  if not exists (select 1 from public.player_tokens t where t.player_id = p_player_id and t.token = p_token) then
    raise exception 'not_player';
  end if;
  if p_picked not between 0 and 3 or p_bet not between 1 and 3 then
    raise exception 'bad_answer';
  end if;
  select r.* into v_room from public.rooms r join public.room_players p on p.room_id = r.id where p.id = p_player_id;
  if v_room.status <> 'question' or v_room.current_index <> p_question_index then
    raise exception 'question_closed';
  end if;
  select (q.questions -> p_question_index ->> 'answer_index')::int into v_answer
    from public.quizzes q where q.id = v_room.quiz_id;
  v_right := p_picked = v_answer;
  v_points := case when v_right then p_bet else -p_bet end;

  insert into public.room_answers (room_id, player_id, question_index, picked, bet, is_right, points)
  values (v_room.id, p_player_id, p_question_index, p_picked, p_bet, v_right, v_points)
  on conflict (player_id, question_index) do nothing;
  if found then
    update public.room_players
      set points = points + v_points, correct = correct + v_right::int
      where id = p_player_id;
  end if;
end $$;
