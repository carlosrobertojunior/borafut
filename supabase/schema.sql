-- BoraFut v0.1 | executar uma vez em projeto Supabase novo
begin;
create table public.admins (user_id uuid primary key references auth.users(id));
create table public.players (
 id uuid primary key default gen_random_uuid(), user_id uuid unique references auth.users(id),
 name text not null check (length(trim(name)) > 0), kind text not null check(kind in ('mensalista','avulso')),
 monthly_fee numeric(10,2) not null default 0 check(monthly_fee >= 0),
 active boolean not null default true, created_at timestamptz not null default now()
);
create table public.matches (
 id uuid primary key default gen_random_uuid(), title text not null, starts_at timestamptz not null,
 location text not null, capacity int not null check(capacity > 0),
 guest_fee numeric(10,2) not null check(guest_fee >= 0), status text not null default 'open' check(status in ('open','closed'))
);
create table public.attendance (
 match_id uuid references public.matches(id), player_id uuid references public.players(id),
 status text not null check(status in ('confirmed','cancelled','present','absent')),
 kind_snapshot text not null check(kind_snapshot in ('mensalista','avulso')),
 goals int not null default 0 check(goals >= 0), primary key(match_id,player_id),
 check(status = 'present' or goals = 0)
);
create table public.charges (
 id uuid primary key default gen_random_uuid(), player_id uuid not null references public.players(id),
 match_id uuid references public.matches(id), reference_month date,
 kind text not null check(kind in ('monthly','guest','fine')),
 amount numeric(10,2) not null check(amount > 0), created_at timestamptz not null default now(),
 paid_at timestamptz, payment_method text check(payment_method in ('pix','dinheiro','outro')),
 check((paid_at is null) = (payment_method is null)),
 check((kind = 'monthly' and match_id is null and reference_month is not null and extract(day from reference_month)=1) or (kind in ('guest','fine') and match_id is not null and reference_month is null)),
 check(kind <> 'fine' or amount = 5),
 unique(player_id,kind,match_id), unique(player_id,kind,reference_month)
);
create index on public.charges(player_id);
create index on public.attendance(player_id);
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
alter table public.admins enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.attendance enable row level security;
alter table public.charges enable row level security;
revoke all on public.admins,public.players,public.matches,public.attendance,public.charges from anon,authenticated;
grant select on public.players,public.matches,public.attendance,public.charges to authenticated;
grant insert,update on public.players to authenticated;
grant insert on public.matches to authenticated;
create policy player_read on public.players for select to authenticated using (public.is_admin() or user_id = (select auth.uid()));
create policy player_insert on public.players for insert to authenticated with check(public.is_admin());
create policy player_update on public.players for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy match_read on public.matches for select to authenticated using(public.is_admin() or exists(select 1 from public.players where user_id=(select auth.uid()) and active));
create policy match_insert on public.matches for insert to authenticated with check(public.is_admin() and status='open');
create policy attendance_read on public.attendance for select to authenticated using(public.is_admin() or exists(select 1 from public.players p where p.id=player_id and p.user_id=(select auth.uid())));
create policy charge_read on public.charges for select to authenticated using(public.is_admin() or exists(select 1 from public.players p where p.id=player_id and p.user_id=(select auth.uid())));
-- Escritas de presença somente via RPC; bloqueia a partida para evitar corrida de vagas/encerramento.
create function public.set_attendance(p_match uuid,p_player uuid,p_status text,p_goals int default 0) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype; p public.players%rowtype; a public.attendance%rowtype; adm boolean;
begin
 adm := public.is_admin();
 select * into m from public.matches where id=p_match for update;
 if not found or m.status <> 'open' then raise exception 'Partida inexistente ou encerrada'; end if;
 select * into p from public.players where id=p_player;
 if not found then raise exception 'Jogador inexistente'; end if;
 if not adm and (auth.uid() is null or p.user_id is distinct from auth.uid() or not p.active) then raise exception 'Sem permissão'; end if;
 if p_status is null or p_status not in ('confirmed','cancelled','present','absent') or p_goals is null or p_goals < 0 or (p_status <> 'present' and p_goals <> 0) then raise exception 'Presença inválida'; end if;
 if not adm and (now() >= m.starts_at or p_status not in ('confirmed','cancelled')) then raise exception 'Lista fechada para alterações do jogador'; end if;
 select * into a from public.attendance where match_id=p_match and player_id=p_player;
 if not adm and a.status in ('present','absent') then raise exception 'Presença já conferida'; end if;
 if p_status='absent' and (a.status is null or a.status not in ('confirmed','absent')) then raise exception 'Apenas confirmado pode receber falta'; end if;
 if p_status='confirmed' then
  if not p.active then raise exception 'Jogador inativo'; end if;
  if coalesce(a.status,'') not in ('confirmed','present','absent') and (select count(*) from public.attendance where match_id=p_match and status in ('confirmed','present','absent')) >= m.capacity then raise exception 'Lista lotada'; end if;
 end if;
 insert into public.attendance(match_id,player_id,status,kind_snapshot,goals) values(p_match,p_player,p_status,p.kind,p_goals)
 on conflict(match_id,player_id) do update set status=excluded.status,goals=excluded.goals,
 kind_snapshot=case when public.attendance.status='cancelled' then excluded.kind_snapshot else public.attendance.kind_snapshot end;
end; $$;
create function public.close_match(p_match uuid) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype;
begin
 if not public.is_admin() then raise exception 'Sem permissão'; end if;
 select * into m from public.matches where id=p_match for update;
 if not found then raise exception 'Partida inexistente'; end if;
 if m.status='closed' then return; end if;
 if now() < m.starts_at then raise exception 'A partida ainda não começou'; end if;
 if exists(select 1 from public.attendance where match_id=p_match and status='confirmed') then raise exception 'Classifique todos os confirmados antes de encerrar'; end if;
 insert into public.charges(player_id,match_id,kind,amount)
 select player_id,p_match,'fine',5 from public.attendance where match_id=p_match and status='absent'
 on conflict(player_id,kind,match_id) do nothing;
 insert into public.charges(player_id,match_id,kind,amount)
 select player_id,p_match,'guest',m.guest_fee from public.attendance where match_id=p_match and status='present' and kind_snapshot='avulso' and m.guest_fee>0
 on conflict(player_id,kind,match_id) do nothing;
 update public.matches set status='closed' where id=p_match;
end; $$;
create function public.generate_monthly(p_month date) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Sem permissão'; end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Use o primeiro dia do mês'; end if;
 insert into public.charges(player_id,reference_month,kind,amount)
 select id,p_month,'monthly',monthly_fee from public.players where active and kind='mensalista' and monthly_fee>0
 on conflict(player_id,kind,reference_month) do nothing;
end; $$;
create function public.pay_charge(p_charge uuid,p_method text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Sem permissão'; end if;
 if p_method is null or p_method not in ('pix','dinheiro','outro') then raise exception 'Forma inválida'; end if;
 update public.charges set paid_at=now(),payment_method=p_method where id=p_charge and paid_at is null;
 if not found then raise exception 'Cobrança inexistente ou já paga'; end if;
end; $$;
revoke all on function public.set_attendance(uuid,uuid,text,int),public.close_match(uuid),public.generate_monthly(date),public.pay_charge(uuid,text) from public,anon;
grant execute on function public.set_attendance(uuid,uuid,text,int),public.close_match(uuid),public.generate_monthly(date),public.pay_charge(uuid,text) to authenticated;
commit;
-- Após criar usuário em Authentication > Users, executar separadamente:
-- insert into public.admins(user_id) values ('UUID_DO_ADMIN');
-- Para vincular um jogador cadastrado a um usuário Auth:
-- update public.players set user_id='UUID_DO_USUARIO' where id='UUID_DO_JOGADOR';
