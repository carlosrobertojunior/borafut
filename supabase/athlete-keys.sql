begin;

alter table public.players
  add column if not exists athlete_number integer generated always as identity;
create unique index if not exists players_athlete_number_uidx
  on public.players(athlete_number);

create table if not exists public.athlete_access_keys (
  player_id uuid primary key references public.players(id) on delete cascade,
  key_hash bytea not null unique
);
alter table public.athlete_access_keys enable row level security;
revoke all on public.athlete_access_keys from public, anon, authenticated;

create or replace function public.generate_athlete_key(p_player uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  access_key text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  insert into public.athlete_access_keys(player_id, key_hash)
  values (p_player, sha256(convert_to(access_key, 'UTF8')))
  on conflict (player_id) do update set key_hash = excluded.key_hash;
  return access_key;
end;
$$;

create or replace function public.register_athlete(p_first text, p_last text, p_kind text, p_fee numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  athlete_id uuid;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if nullif(btrim(p_first), '') is null or nullif(btrim(p_last), '') is null then
    raise exception 'Informe o primeiro e o último nome';
  end if;
  insert into public.players(name, kind, monthly_fee)
  values (btrim(p_first) || ' ' || btrim(p_last), p_kind, p_fee)
  returning id into athlete_id;
  return jsonb_build_object('playerId', athlete_id, 'value', public.generate_athlete_key(athlete_id));
end;
$$;

alter table public.players add column if not exists birth_date date;

create or replace function public.register_member_with_birthday(
  p_first text, p_last text, p_fee numeric, p_birth_date date
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  registration jsonb;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_birth_date is null or p_birth_date > (now() at time zone 'America/Fortaleza')::date then
    raise exception 'Informe uma data de nascimento válida';
  end if;
  registration := public.register_athlete(p_first, p_last, 'mensalista', p_fee);
  update public.players set birth_date = p_birth_date
  where id = (registration->>'playerId')::uuid;
  return registration;
end;
$$;

revoke all on function public.register_member_with_birthday(text,text,numeric,date) from public, anon, authenticated;
grant execute on function public.register_member_with_birthday(text,text,numeric,date) to authenticated;

create or replace function public.add_guest_to_match(p_match uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  guest_id uuid;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Informe o nome do avulso'; end if;

  insert into public.players(name, kind, monthly_fee)
  values (btrim(p_name), 'avulso', 0)
  returning id into guest_id;

  perform public.set_attendance(p_match, guest_id, 'confirmed', 0);
  perform public.set_attendance(p_match, guest_id, 'present', 0);
end;
$$;

revoke all on function public.add_guest_to_match(uuid,text) from public, anon, authenticated;
grant execute on function public.add_guest_to_match(uuid,text) to authenticated;

create or replace function public.remove_guest_from_match(p_match uuid, p_player uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  game public.matches%rowtype;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;

  select * into game from public.matches where id = p_match for update;
  if not found or game.status <> 'open' or
     (game.starts_at at time zone 'America/Fortaleza')::date <
       (clock_timestamp() at time zone 'America/Fortaleza')::date then
    raise exception 'Esta lista não está aberta para alterações';
  end if;

  delete from public.attendance a
  using public.players p
  where a.match_id = p_match and a.player_id = p_player
    and p.id = a.player_id and p.kind = 'avulso';
end;
$$;

revoke all on function public.remove_guest_from_match(uuid,uuid) from public, anon, authenticated;
grant execute on function public.remove_guest_from_match(uuid,uuid) to authenticated;

create or replace function public.delete_athlete(p_player uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  delete from public.players where id = p_player;
  if not found then raise exception 'Atleta não encontrado'; end if;
exception when foreign_key_violation then
  raise exception 'Este atleta tem histórico. Inative o cadastro para preservar partidas e cobranças.';
end;
$$;

create or replace function public.save_monthly_charge(p_charge uuid, p_player uuid, p_month date, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_amount is null or not (p_amount > 0 and p_amount < 100000000) then
    raise exception 'Informe um valor positivo válido';
  end if;
  if p_charge is null then
    insert into public.charges(player_id, reference_month, kind, amount)
    values (p_player, p_month, 'monthly', p_amount);
  else
    update public.charges set amount = p_amount
    where id = p_charge and kind in ('monthly', 'guest') and paid_at is null;
    if not found then raise exception 'Mensalidade pendente não encontrada'; end if;
  end if;
end;
$$;

create or replace function public.receive_unbilled_member(p_player uuid, p_month date, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Informe o primeiro dia da competência';
  end if;
  if p_method is null or p_method not in ('pix', 'dinheiro') then
    raise exception 'Forma de pagamento inválida';
  end if;
  insert into public.charges(player_id, reference_month, kind, amount, paid_at, payment_method)
  select id, p_month, 'monthly', monthly_fee, now(), p_method
  from public.players
  where id = p_player and active and kind = 'mensalista' and monthly_fee > 0
  on conflict (player_id, kind, reference_month) do nothing;
  if not found then
    raise exception 'Já existe uma mensalidade para esta competência ou o atleta não possui valor válido. Atualize a lista.';
  end if;
end;
$$;

revoke all on function public.receive_unbilled_member(uuid,date,text) from public, anon, authenticated;
grant execute on function public.receive_unbilled_member(uuid,date,text) to authenticated;

-- Avulsos têm uma cobrança por partida, não uma mensalidade recorrente.
create or replace function public.sync_guest_match_charge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.charges
    where player_id = old.player_id and match_id = old.match_id
      and kind = 'guest' and paid_at is null;
    return old;
  end if;

  if new.kind_snapshot = 'avulso' and new.status in ('confirmed', 'present') then
    insert into public.charges(player_id, match_id, kind, amount)
    select new.player_id, m.id, 'guest', m.guest_fee
    from public.matches m where m.id = new.match_id and m.guest_fee > 0
    on conflict (player_id, kind, match_id) do nothing;
  else
    delete from public.charges
    where player_id = new.player_id and match_id = new.match_id
      and kind = 'guest' and paid_at is null;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_guest_match_charge() from public, anon, authenticated;
drop trigger if exists sync_guest_match_charge on public.attendance;
create trigger sync_guest_match_charge
after insert or update of status, kind_snapshot or delete on public.attendance
for each row execute function public.sync_guest_match_charge();

-- Desativa o cadastro avulso sem partida nas versões que chegaram a instalar a função.
do $$
begin
  if to_regprocedure('public.register_monthly_guest(text,date,numeric)') is not null then
    revoke all on function public.register_monthly_guest(text,date,numeric) from public, anon, authenticated;
  end if;
end;
$$;

create or replace function public.generate_guest_monthly_charges(p_month date, p_amount numeric)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  affected_count integer;
  next_month date;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Informe o primeiro dia da competência';
  end if;
  if p_amount is null or not (p_amount >= 0.01 and p_amount < 100000000) then
    raise exception 'Informe um valor positivo válido';
  end if;
  next_month := (p_month + interval '1 month')::date;

  perform 1 from public.matches m
  where m.starts_at >= (p_month::timestamp at time zone 'America/Fortaleza')
    and m.starts_at < (next_month::timestamp at time zone 'America/Fortaleza')
  order by m.id for update;

  insert into public.charges(player_id, match_id, kind, amount)
  select a.player_id, a.match_id, 'guest', p_amount
  from public.attendance a join public.matches m on m.id = a.match_id
  where a.kind_snapshot = 'avulso' and a.status in ('confirmed', 'present')
    and m.starts_at >= (p_month::timestamp at time zone 'America/Fortaleza')
    and m.starts_at < (next_month::timestamp at time zone 'America/Fortaleza')
  on conflict (player_id, kind, match_id) do update set amount = excluded.amount
  where public.charges.paid_at is null and public.charges.amount is distinct from excluded.amount;
  get diagnostics affected_count = row_count;
  return affected_count;
end;
$$;

revoke all on function public.generate_guest_monthly_charges(date,numeric) from public, anon, authenticated;
grant execute on function public.generate_guest_monthly_charges(date,numeric) to authenticated;

create or replace function public.delete_monthly_charge(p_charge uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  delete from public.charges where id = p_charge and kind = 'monthly' and paid_at is null;
  if not found then raise exception 'Mensalidade pendente não encontrada'; end if;
end;
$$;

create or replace function public.set_match_goals(p_match uuid, p_player uuid, p_goals integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_goals is null or p_goals < 0 then raise exception 'Informe um número de gols válido'; end if;
  perform 1 from public.matches where id = p_match for update;
  update public.attendance set goals = p_goals
  where match_id = p_match and player_id = p_player and status = 'present';
  if not found then raise exception 'Presença em partida não encontrada'; end if;
end;
$$;

create or replace function public.athlete_data(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  athlete public.players%rowtype;
begin
  select p.* into athlete
  from public.athlete_access_keys k join public.players p on p.id = k.player_id
  where k.key_hash = sha256(convert_to(p_key, 'UTF8')) and p.active;
  if not found then raise exception 'Chave inválida ou atleta inativo'; end if;

  return jsonb_build_object(
    'player', to_jsonb(athlete) - 'user_id' || '{"user_id":null}'::jsonb,
    'matches', coalesce((select jsonb_agg(m order by m.starts_at) from public.matches m), '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(a) from public.attendance a where a.player_id = athlete.id), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(c order by c.created_at desc) from public.charges c where c.player_id = athlete.id), '[]'::jsonb),
    'scorers', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', a.player_id, 'name', p.name,
        'match_id', a.match_id, 'goals', a.goals))
      from public.attendance a join public.players p on p.id = a.player_id
      where a.status = 'present' and p.kind = 'mensalista'
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.set_athlete_confirmation(p_key text, p_match uuid, p_confirmed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  athlete public.players%rowtype;
  game public.matches%rowtype;
  old_status text;
begin
  select p.* into athlete
  from public.athlete_access_keys k join public.players p on p.id = k.player_id
  where k.key_hash = sha256(convert_to(p_key, 'UTF8')) and p.active
  for share of k, p;
  if not found then raise exception 'Chave inválida ou atleta inativo'; end if;
  if p_confirmed is null then raise exception 'Confirmação inválida'; end if;

  select * into game from public.matches where id = p_match for update;
  if not found or game.status <> 'open' or clock_timestamp() >= game.starts_at then
    raise exception 'Lista fechada para alterações do jogador';
  end if;
  select status into old_status from public.attendance
  where match_id = p_match and player_id = athlete.id;
  if old_status in ('present', 'absent') then raise exception 'Presença já conferida'; end if;
  if p_confirmed and old_status is distinct from 'confirmed' and
    (select count(*) from public.attendance where match_id = p_match and status in ('confirmed', 'present', 'absent')) >= game.capacity
  then raise exception 'Lista lotada'; end if;

  insert into public.attendance(match_id, player_id, status, kind_snapshot)
  values (p_match, athlete.id, case when p_confirmed then 'confirmed' else 'cancelled' end, athlete.kind)
  on conflict (match_id, player_id) do update
  set status = excluded.status,
      kind_snapshot = case when public.attendance.status = 'cancelled' then excluded.kind_snapshot else public.attendance.kind_snapshot end;
end;
$$;

revoke all on function public.generate_athlete_key(uuid) from public, anon, authenticated;
revoke all on function public.athlete_data(text), public.set_athlete_confirmation(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.generate_athlete_key(uuid) to authenticated;
revoke all on function public.register_athlete(text,text,text,numeric), public.delete_athlete(uuid),
  public.save_monthly_charge(uuid,uuid,date,numeric), public.delete_monthly_charge(uuid),
  public.set_match_goals(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.register_athlete(text,text,text,numeric), public.delete_athlete(uuid),
  public.save_monthly_charge(uuid,uuid,date,numeric), public.delete_monthly_charge(uuid),
  public.set_match_goals(uuid,uuid,integer) to authenticated;
grant execute on function public.athlete_data(text), public.set_athlete_confirmation(text, uuid, boolean) to anon;

create or replace function public.public_presence()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind) order by p.name)
      from public.players p where p.active and (
        p.kind = 'mensalista' or exists (
          select 1 from public.attendance a join public.matches m on m.id = a.match_id
          where a.player_id = p.id and a.status in ('confirmed', 'present')
            and m.status = 'open' and m.starts_at > now()
        )
      )
    ), '[]'::jsonb),
    'ranking', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.goals desc, r.name)
      from (
        select p.id, p.name, coalesce(sum(a.goals), 0) as goals
        from public.players p
        left join public.attendance a on a.player_id = p.id and a.status = 'present'
        where (p.active and p.kind = 'mensalista') or p.kind = 'avulso'
        group by p.id, p.name, p.kind
        having p.kind = 'mensalista' or coalesce(sum(a.goals), 0) > 0
      ) r
    ), '[]'::jsonb),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'starts_at', m.starts_at) order by m.starts_at)
      from public.matches m where m.status = 'open' and m.starts_at > now()
    ), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', a.player_id, 'match_id', a.match_id, 'status', a.status))
      from public.attendance a
      join public.players p on p.id = a.player_id
      join public.matches m on m.id = a.match_id
      where p.active and m.status = 'open' and m.starts_at > now()
        and a.status in ('confirmed', 'present', 'absent')
    ), '[]'::jsonb)
  );
$$;

create or replace function public.set_public_confirmation(p_match uuid, p_player uuid, p_confirmed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  game public.matches%rowtype;
  previous_status text;
begin
  if p_confirmed is null then raise exception 'Confirmação inválida'; end if;
  select * into game from public.matches where id = p_match for update;
  if not found or game.status <> 'open' or clock_timestamp() >= game.starts_at then
    raise exception 'A lista desta partida está fechada';
  end if;
  perform 1 from public.players where id = p_player and active and kind = 'mensalista' for share;
  if not found then raise exception 'Mensalista ativo não encontrado'; end if;

  select status into previous_status from public.attendance
  where match_id = p_match and player_id = p_player;
  if previous_status in ('present', 'absent') then
    raise exception 'A presença já foi conferida pelo administrador';
  end if;
  if p_confirmed and previous_status is distinct from 'confirmed' and
    (select count(*) from public.attendance
     where match_id = p_match and status in ('confirmed', 'present', 'absent')) >= game.capacity
  then raise exception 'A lista está lotada'; end if;

  insert into public.attendance(match_id, player_id, status, kind_snapshot)
  values (p_match, p_player, case when p_confirmed then 'confirmed' else 'cancelled' end, 'mensalista')
  on conflict (match_id, player_id) do update set status = excluded.status,
    kind_snapshot = case when public.attendance.status = 'cancelled'
      then excluded.kind_snapshot else public.attendance.kind_snapshot end;
end;
$$;

create or replace function public.add_public_guest(p_match uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  game public.matches%rowtype;
  guest_name text := btrim(regexp_replace(p_name, '[[:space:]]+', ' ', 'g'));
  guest_id uuid;
  guest_status text;
begin
  if guest_name is null or char_length(guest_name) not between 2 and 80 then
    raise exception 'Informe um nome de 2 a 80 caracteres';
  end if;
  select * into game from public.matches where id = p_match for update;
  if not found or game.status <> 'open' or clock_timestamp() >= game.starts_at then
    raise exception 'A lista desta partida está fechada';
  end if;

  select p.id, a.status into guest_id, guest_status
  from public.attendance a join public.players p on p.id = a.player_id
  where a.match_id = p_match and lower(p.name) = lower(guest_name)
  order by a.status = 'cancelled', p.id
  limit 1;
  if guest_status in ('confirmed', 'present') then return; end if;
  if guest_status = 'absent' then raise exception 'A presença já foi conferida pelo administrador'; end if;
  if guest_id is not null and not exists (
    select 1 from public.players where id = guest_id and active and kind = 'avulso'
  ) then raise exception 'Use a caixa da lista se o jogador já for mensalista'; end if;
  if (select count(*) from public.attendance where match_id = p_match
      and status in ('confirmed', 'present', 'absent')) >= game.capacity
  then raise exception 'A lista está lotada'; end if;

  if guest_id is null then
    insert into public.players(name, kind, monthly_fee)
    values (guest_name, 'avulso', 0) returning id into guest_id;
  end if;
  insert into public.attendance(match_id, player_id, status, kind_snapshot)
  values (p_match, guest_id, 'confirmed', 'avulso')
  on conflict (match_id, player_id) do update set status = 'confirmed', kind_snapshot = 'avulso';
end;
$$;

revoke all on function public.public_presence(), public.set_public_confirmation(uuid,uuid,boolean), public.add_public_guest(uuid,text)
  from public, anon, authenticated;
grant execute on function public.public_presence(), public.set_public_confirmation(uuid,uuid,boolean), public.add_public_guest(uuid,text)
  to anon;

commit;
