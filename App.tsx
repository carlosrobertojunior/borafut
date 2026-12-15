import React, {useEffect, useState} from 'react';
import {Image, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import type {Session} from '@supabase/supabase-js';
import {supabase} from './src/supabase';
const colors = {
 navy: '#102747',
 white: '#ffffff',
 background: '#edf3fa',
 tint: '#dce8f6',
 border: '#bccde1',
 outline: '#657d9b',
 muted: '#405875',
};

const clubLogo = require('./assets/electro-peladeiros.png');
const appName = 'FUT-ELECTRO';

type Player={id:string;name:string;athlete_number?:number;birth_date?:string|null;kind:'mensalista'|'avulso';monthly_fee:number;active:boolean;user_id:string|null};
type Match={id:string;title:string;starts_at:string;location:string;capacity:number;guest_fee:number;status:string};
type Score = {player_id: string; name: string; match_id: string; goals: number};
type Attendance={match_id:string;player_id:string;status:string;goals:number};
type Charge={id:string;player_id:string;kind:string;amount:number;paid_at:string|null;reference_month:string|null;match_id:string|null};
const money=(n:number)=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const saturdayLabel = (value: Date) => new Intl.DateTimeFormat('pt-BR', {
 weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Fortaleza',
}).format(value);
const fortalezaOffset = 3 * 60 * 60 * 1000;

const monthNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;};
function Button({label,onPress,secondary=false,disabled=false}:{label:string;onPress:()=>void;secondary?:boolean;disabled?:boolean}){return <TouchableOpacity disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary,disabled&&{opacity:.45}]}><Text style={[s.buttonText,secondary&&s.secondaryText]}>{label}</Text></TouchableOpacity>}
function Field({label,value,onChangeText,secureTextEntry=false}:{label:string;value:string;onChangeText:(v:string)=>void;secureTextEntry?:boolean}){return <View><Text style={s.muted}>{label}</Text><TextInput autoCapitalize="none" value={value} onChangeText={onChangeText} secureTextEntry={secureTextEntry} style={s.input} placeholderTextColor={colors.muted}/></View>}
function BirthDateField({value, today, onChange}: {value: string; today: string; onChange: (date: string) => void}) {
 const [open, setOpen] = useState(false);
 const [year, setYear] = useState(today.slice(0, 4));
 const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);
 const validYear = /^\d{4}$/.test(year) && Number(year) >= 1000 && Number(year) <= Number(today.slice(0, 4));
 const first = validYear ? new Date(Date.UTC(Number(year), month, 1)) : null;
 const offset = first?.getUTCDay() ?? 0;
 const length = first ? new Date(Date.UTC(Number(year), month + 1, 0)).getUTCDate() : 0;
 function shiftMonth(delta: number) {
  const next = new Date(Date.UTC(Number(year), month + delta, 1));
  setYear(String(next.getUTCFullYear()));
  setMonth(next.getUTCMonth());
 }
 return <View style={s.card}>
  <Text style={s.muted}>Data de nascimento</Text>
  <Button secondary label={value ? value.split('-').reverse().join('/') : 'Escolher data de nascimento'}
   onPress={() => {
    const initial = value || today;
    setYear(initial.slice(0, 4));
    setMonth(Number(initial.slice(5, 7)) - 1);
    setOpen(!open);
   }}/>
  {open && <>
   <Field label="Ano de nascimento (AAAA)" value={year} onChangeText={setYear}/>
   <View style={s.row}>
    <Button secondary disabled={!validYear} label="‹" onPress={() => shiftMonth(-1)}/>
    <Text style={s.heading}>{new Date(Date.UTC(2000, month, 1)).toLocaleDateString('pt-BR', {
     month: 'long', timeZone: 'UTC',
    })}</Text>
    <Button secondary disabled={!validYear} label="›" onPress={() => shiftMonth(1)}/>
   </View>
   <View style={s.calendarGrid}>
    {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, index) => (
     <Text key={index} style={s.calendarDayLabel}>{day}</Text>
    ))}
    {Array.from({length: offset + length}, (_, index) => {
     const day = index - offset + 1;
     if (day < 1) return <View key={index} style={s.calendarCell}/>;
     const key = new Date(Date.UTC(Number(year), month, day)).toISOString().slice(0, 10);
     return <View key={index} style={s.calendarCell}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Nascimento: ${key}`}
       accessibilityState={{selected: key === value, disabled: key > today}}
       disabled={key > today} style={[s.calendarDay, key === value && s.secondary, key > today && {opacity: 0.35}]}
       onPress={() => {onChange(key); setOpen(false);}}>
       <Text style={s.text}>{day}</Text>
      </TouchableOpacity>
     </View>;
    })}
   </View>
   {!!value && <Button secondary label="Remover data de nascimento" onPress={() => {onChange(''); setOpen(false);}}/>}
  </>}
 </View>;
}

export default function App(){
 const [session,setSession]=useState<Session|null>(null),[ready,setReady]=useState(false),[admin,setAdmin]=useState(false),[busy,setBusy]=useState(false);
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[tab,setTab]=useState('Presença');
 const [players,setPlayers]=useState<Player[]>([]),[matches,setMatches]=useState<Match[]>([]),[attendance,setAttendance]=useState<Attendance[]>([]),[charges,setCharges]=useState<Charge[]>([]);
 const [fee,setFee]=useState('50');
 const [capacity,setCapacity]=useState('20'),[guestFee,setGuestFee]=useState('15'),[month,setMonth]=useState(monthNow()),[method,setMethod]=useState('pix');
 const [showMonthPicker, setShowMonthPicker] = useState(false);
 const [pickerYear, setPickerYear] = useState(() => Number(monthNow().slice(0, 4)));
 const [loginMode, setLoginMode] = useState<'atleta' | 'admin' | null>(null);
 const [firstName, setFirstName] = useState('');
 const [birthDate, setBirthDate] = useState('');
 const [memberSaveFeedback, setMemberSaveFeedback] = useState('');
 const [lastName, setLastName] = useState('');
 const [editingAthlete, setEditingAthlete] = useState('');
 const [guestMonthlyAmount, setGuestMonthlyAmount] = useState('');
 const [guestName, setGuestName] = useState('');
 const [showPresenceCalendar, setShowPresenceCalendar] = useState(false);
 const [calendarMonth, setCalendarMonth] = useState(() => {
  const local = new Date(Date.now() - fortalezaOffset);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1));
 });
 const [scheduledDate, setScheduledDate] = useState('');
 const [scheduleClock, setScheduleClock] = useState(Date.now);
 useEffect(() => {
  const timer = setInterval(() => setScheduleClock(Date.now()), 30000);
  return () => clearInterval(timer);
 }, []);
 const [showGuestMatchSetup, setShowGuestMatchSetup] = useState(false);
 const [guestChargeFeedback, setGuestChargeFeedback] = useState('');
 const [paymentTarget, setPaymentTarget] = useState('');
 const [chargeAmount, setChargeAmount] = useState('');
 const [editingCharge, setEditingCharge] = useState('');
 const [deleteTarget, setDeleteTarget] = useState('');
 const [showMenu, setShowMenu] = useState(false);
 const [publicAttendance, setPublicAttendance] = useState(false);
 const [publicRanking, setPublicRanking] = useState<{id: string; name: string; goals: number}[] | null>(null);
 const [uncheckWithGoals, setUncheckWithGoals] = useState('');
 const [issuedKey, setIssuedKey] = useState<{playerId: string; value: string} | null>(null);
 const [operationError, setOperationError] = useState('');
 const [goals,setGoals]=useState<Record<string,string>>({});
 useEffect(() => {
  // A sessão persistida pode depender da rede para renovar o token.
  // Se ela demorar, libere a tela de login e continue ouvindo a sessão.
  const startupTimeout = setTimeout(() => setReady(true), 8000);
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
   clearTimeout(startupTimeout);
   setSession(nextSession);
   setReady(true);
  });
  return () => {
   clearTimeout(startupTimeout);
   subscription.unsubscribe();
  };
 }, []);
 async function loadPublicAttendance() {
  const {data, error} = await supabase.rpc('public_presence');
  if (error) {
   if (error.code === 'PGRST202') throw new Error('A lista sem chave ainda não foi ativada no Supabase.');
   throw error;
  }
  setPlayers(data.players.map((player: Pick<Player, 'id' | 'name'> & Partial<Pick<Player, 'kind'>>): Player => ({
   ...player, kind: player.kind ?? 'mensalista', active: true, monthly_fee: 0, user_id: null,
  })));
  setMatches(data.matches.map((game: Pick<Match, 'id' | 'starts_at'>): Match => ({
   ...game, title: '', status: 'open', capacity: 0, guest_fee: 0, location: '',
  })));
  setAttendance(data.attendance.map((entry: Omit<Attendance, 'goals'>): Attendance => ({...entry, goals: 0})));
  setPublicRanking(data.ranking ?? null);
 }
 async function load() {
  if (publicAttendance && !session) return loadPublicAttendance();
  const [role, playerRows, matchRows, attendanceRows, chargeRows] = await Promise.all([
   supabase.rpc('is_admin'),
   supabase.from('players').select('*').order('name'),
   supabase.from('matches').select('*').order('starts_at', {ascending: true}),
   supabase.from('attendance').select('*'),
   supabase.from('charges').select('*').order('created_at', {ascending: false}),
  ]);
  setAdmin(!role.error && role.data === true);
  if (!playerRows.error) setPlayers(playerRows.data ?? []);
  if (!matchRows.error) setMatches(matchRows.data ?? []);
  if (!attendanceRows.error) setAttendance(attendanceRows.data ?? []);
  if (!chargeRows.error) setCharges(chargeRows.data ?? []);
  if (role.error) throw new Error(`Não foi possível verificar a permissão: ${role.error.message}`);
  if (playerRows.error) throw new Error(`Não foi possível carregar os atletas: ${playerRows.error.message}`);
  const dataError = [playerRows, matchRows, attendanceRows, chargeRows].find(result => result.error)?.error;
  if (dataError) throw dataError;
 }
 function message(e:unknown){return e instanceof Error?e.message:typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e)}
 async function run(fn:()=>Promise<void>,reload=true){if(busy)return;setBusy(true);setOperationError('');try{await fn();if(reload)await load()}catch(e){setOperationError(message(e))}finally{setBusy(false)}}
 useEffect(()=>{setAdmin(false);setPlayers([]);setMatches([]);setAttendance([]);setCharges([]);setGoals({});setTab('Presença');setOperationError('');if(session)load().catch(e=>setOperationError(message(e)));},[session?.user.id]);
 async function rpc(fn:string,args:Record<string,unknown>){const {error}=await supabase.rpc(fn,args);if(error)throw error;}
 const me = session ? players.find(player => player.user_id === session.user.id) : undefined;
 const localToday = new Date(scheduleClock - fortalezaOffset).toISOString().slice(0, 10);
 const newMatchDate = scheduledDate ? new Date(`${scheduledDate}T08:00:00-03:00`) : null;
 const dateKey = (startsAt: string) => new Date(Date.parse(startsAt) - fortalezaOffset).toISOString().slice(0, 10);
 const nextOpenMatch = matches.reduce<Match | undefined>((next, game) => {
  if (game.status !== 'open' || Date.parse(game.starts_at) < scheduleClock) return next;
  return !next || Date.parse(game.starts_at) < Date.parse(next.starts_at) ? game : next;
 }, undefined);
 const calendarMatch = scheduledDate
  ? matches.find(game => dateKey(game.starts_at) === scheduledDate)
  : nextOpenMatch ?? matches.find(game => game.status === 'open' && dateKey(game.starts_at) === localToday);
 const displayedDate = calendarMatch ? new Date(calendarMatch.starts_at) : newMatchDate;
 const historyMatch = calendarMatch && (dateKey(calendarMatch.starts_at) < localToday || calendarMatch.status === 'closed') ? calendarMatch : undefined;
 const todayMatch = calendarMatch && dateKey(calendarMatch.starts_at) === localToday && !historyMatch;
 const match = calendarMatch;
 const calendarYear = calendarMonth.getUTCFullYear();
 const calendarMonthIndex = calendarMonth.getUTCMonth();
 const monthLength = new Date(Date.UTC(calendarYear, calendarMonthIndex + 1, 0)).getUTCDate();
 const calendarCells = Array.from({length: calendarMonth.getUTCDay() + monthLength},
  (_, index) => index - calendarMonth.getUTCDay() + 1);
 const calendarDatesWithMatches = new Set(matches.map(game => dateKey(game.starts_at)));
 const canCreateSelectedDate = !!newMatchDate && scheduledDate >= localToday && !calendarMatch;
 const rows=attendance.filter(a=>a.match_id===match?.id), pname=(id:string)=>players.find(p=>p.id===id)?.name||'Jogador';
 const monthlyCharges = charges.filter(charge => charge.kind === 'monthly');
 const monthlyReference = month.trim();
 const monthlyTotal = monthlyCharges
  .filter(charge => charge.reference_month === monthlyReference)
  .reduce((cents, charge) => cents + Math.round(Number(charge.amount) * 100), 0) / 100;
 const playersById = new Map(players.map(player => [player.id, player]));
 const monthlyMembers = players.filter(player => player.active && player.kind === 'mensalista');
 const unbilledMembers = monthlyMembers.filter(player =>
  !monthlyCharges.some(charge => charge.player_id === player.id && charge.reference_month === month.trim()));
 const memberPaymentKey = (id: string) => `member:${id}:${month.trim()}`;
 const pendingPayment = monthlyCharges.find(charge => charge.id === paymentTarget && !charge.paid_at);
 const unbilledPayment = unbilledMembers.find(player =>
  memberPaymentKey(player.id) === paymentTarget && player.monthly_fee > 0);
 const memberCharges = monthlyCharges.filter(charge => playersById.get(charge.player_id)?.kind === 'mensalista');
 const otherMonthlyCharges = monthlyCharges.filter(charge => playersById.get(charge.player_id)?.kind !== 'mensalista');
 const scores: Score[] = attendance
  .filter(entry => entry.status === 'present' && entry.goals > 0 && playersById.has(entry.player_id))
  .map(entry => ({...entry, name: pname(entry.player_id)}));
 const privateRanking = [...new Map([
  ...players.filter(player => player.kind === 'mensalista').map(player => [player.id, player.name] as const),
  ...scores.map(score => [score.player_id, score.name] as const),
 ])].map(([id, name]) => ({
  id, name, goals: scores.filter(score => score.player_id === id).reduce((total, score) => total + score.goals, 0),
 })).sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name, 'pt-BR'));
 const rank = publicAttendance && !session ? publicRanking ?? [] : privateRanking;
 const presencePlayers = players.filter(player => {
  const entry = rows.find(row => row.player_id === player.id);
  if (historyMatch) return entry?.status === 'present';
  if (player.kind === 'avulso') return admin ? !!entry : entry?.status === 'confirmed' || entry?.status === 'present';
  return player.active || !!entry;
 }).sort((a, b) => {
  if (a.kind !== b.kind) return a.kind === 'mensalista' ? -1 : 1;
  return a.name.localeCompare(b.name, 'pt-BR');
 });

 async function openCalendarMatch(day: Date) {
  const startsAt = day.toISOString();
  if (dateKey(startsAt) < localToday) throw new Error('Escolha hoje ou uma data futura.');
  const slots = Number(capacity);
  const fee = Number(guestFee.trim().replace(',', '.'));
  if (!Number.isInteger(slots) || slots < 1 || !guestFee.trim() || !Number.isFinite(fee) || fee < 0) {
   throw new Error('Informe o número de vagas e o valor do avulso.');
  }
  const dayStart = Date.parse(`${dateKey(startsAt)}T00:00:00-03:00`);
  const {data: existing, error: lookupError} = await supabase.from('matches').select('*')
   .gte('starts_at', new Date(dayStart).toISOString())
   .lt('starts_at', new Date(dayStart + 86400000).toISOString())
   .order('starts_at').limit(1).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) {
   if (existing.status !== 'open') throw new Error('Já há uma partida encerrada nesta data.');
   setMatches(previous => [...previous.filter(game => game.id !== existing.id), existing]);
   return existing as Match;
  }
  const {data, error} = await supabase.from('matches').insert({
   title: 'Futebol da semana', location: 'A definir',
   capacity: slots, guest_fee: fee, starts_at: startsAt,
  }).select('*').single();
  if (error) throw error;
  setMatches(previous => [...previous.filter(game => game.id !== data.id), data]);
  return data as Match;
 }

 function mark(id: string, status: string, goals = 0) {
  if (!match) return;
  const matchId = match.id;
  if (publicAttendance && !session) {
   if (status !== 'confirmed' && status !== 'cancelled') return;
   return run(() => rpc('set_public_confirmation', {
    p_match: matchId, p_player: id, p_confirmed: status === 'confirmed',
   }));
  }
  return run(async () => {
   await rpc('set_attendance', {p_match: matchId, p_player: id, p_status: status, p_goals: goals});
   if (status === 'cancelled') {
    setUncheckWithGoals('');
    setGoals(previous => {
     const next = {...previous};
     delete next[`${matchId}:${id}`];
     return next;
    });
   }
  });
 }
 function resetAthleteForm() {
  setEditingAthlete('');
  setFirstName('');
  setBirthDate('');
  setLastName('');
  setFee('50');
 }

 async function saveAthlete() {
  setMemberSaveFeedback('');
  if (!firstName.trim() || !lastName.trim()) throw new Error('Informe o primeiro e o último nome.');
  const value = Number(fee.replace(',', '.'));
  if (!Number.isFinite(value) || value < 0) throw new Error('Informe um valor válido.');
  if (editingAthlete) {
   const {data, error} = await supabase.from('players')
    .update({
     name: `${firstName.trim()} ${lastName.trim()}`, monthly_fee: value,
     ...(birthDate || playersById.get(editingAthlete)?.birth_date ? {birth_date: birthDate || null} : {}),
    })
    .eq('id', editingAthlete).select('*').maybeSingle();
   if (error) {
    if (error.code === 'PGRST204' || error.code === '42703') {
     throw new Error('A data de nascimento ainda não foi habilitada no Supabase. Aplique a migração athlete-keys.sql e tente novamente.');
    }
    throw error;
   }
   if (!data) throw new Error('Nenhum cadastro foi gravado. Confira se o mensalista existe e se sua conta tem permissão para editar.');
   setPlayers(previous => previous.map(player => player.id === data.id ? data : player));
   setMemberSaveFeedback('Alterações salvas.');
  } else {
   const fields = {p_first: firstName.trim(), p_last: lastName.trim(), p_fee: value};
   const {data, error} = birthDate
    ? await supabase.rpc('register_member_with_birthday', {...fields, p_birth_date: birthDate})
    : await supabase.rpc('register_athlete', {...fields, p_kind: 'mensalista'});
   if (error) throw error;
   setIssuedKey(data);
  }
  resetAthleteForm();
 }

 function deleteButton(id: string, label: string, action: () => Promise<void>) {
  if (deleteTarget !== id) {
   return <Button secondary disabled={busy} label={label} onPress={() => setDeleteTarget(id)}/>;
  }
  return <View style={s.wrap}>
   <Button disabled={busy} label="Confirmar exclusão" onPress={() => run(async () => {
    await action();
    setDeleteTarget('');
   })}/>
   <Button secondary disabled={busy} label="Cancelar" onPress={() => setDeleteTarget('')}/>
  </View>;
 }

 if (!session && !publicAttendance) return (
  <SafeAreaView style={s.root}>
   <ScrollView contentContainerStyle={[s.body, s.home]} keyboardShouldPersistTaps="handled">
    <Image source={clubLogo} resizeMode="contain"
     style={loginMode ? s.loginLogo : s.homeLogo} accessibilityLabel="Logo Electro Peladeiros"/>
    <Text accessibilityRole="header" style={[s.brand, s.centerText]}>{appName}</Text>
    {!loginMode && <View style={s.accessButtons}>
     <View style={s.accessButton}><Button secondary label="Administrador" onPress={() => setLoginMode('admin')}/></View>
     <View style={s.accessButton}><Button secondary label="Acesso do atleta" onPress={() => setLoginMode('atleta')}/></View>
    </View>}
    {loginMode ? (
     <View style={[s.card, s.homeForm]}>
      <Text accessibilityRole="header" style={[s.heading, s.centerText]}>
       {loginMode === 'admin' ? 'Área administrativa' : 'Lista de Presença'}
      </Text>
      {loginMode === 'admin' && <>
       <Field label="E-mail" value={email} onChangeText={setEmail}/>
       <Field label="Senha" value={password} onChangeText={setPassword} secureTextEntry/>
      </>}
      {!!operationError && <Text accessibilityRole="alert" style={s.text}>{operationError}</Text>}
      {loginMode === 'atleta' ? <Button disabled={busy || !ready} label="Confirmar" onPress={() => {
       setScheduledDate('');
       setShowPresenceCalendar(false);
       setTab('Presença');
       setPublicAttendance(true);
       setLoginMode(null);
       run(loadPublicAttendance, false);
      }}/> : <Button disabled={busy} label={busy ? 'Entrando…' : 'Entrar'}
       onPress={() => run(async () => {
        const {error} = await supabase.auth.signInWithPassword({email: email.trim(), password});
        if (error) throw error;
        setPassword('');
        setLoginMode(null);
        setShowMenu(false);
       }, false)}/>}
      <Button secondary disabled={busy} label="Voltar" onPress={() => {
       setLoginMode(null);
       setPassword('');
       setOperationError('');
      }}/>
     </View>
    ) : !ready && <Text style={[s.muted, s.centerText]}>Verificando sessão…</Text>}
   </ScrollView>
  </SafeAreaView>
 );
 return (
  <SafeAreaView style={s.root}>
   <View style={s.header}>
    <View style={s.brandHeader}>
     <View style={s.brandLockup}>
      <Image source={clubLogo} resizeMode="contain"
       style={s.headerLogo} accessible={false}/>
      <Text accessibilityRole="header" style={[s.brand, s.headerBrand]} numberOfLines={1}
       adjustsFontSizeToFit>{appName}</Text>
     </View>
     <View style={s.headerMenu}>
      <Button secondary label="Menu" onPress={() => setShowMenu(!showMenu)}/>
     </View>
    </View>
    {showMenu && <>
     <Text style={s.muted}>{admin ? 'Perfil: administrador' : 'Perfil: usuário · atleta'}</Text>
     <Button secondary disabled={busy} label="Sair" onPress={() => run(async () => {
      setIssuedKey(null);
      if (publicAttendance && !session) {
       setPublicAttendance(false);
       setPublicRanking(null);
       setShowMenu(false);
       setPlayers([]);
       setMatches([]);
       setAttendance([]);
       setCharges([]);
       setTab('Presença');
       return;
      }
      const {error} = await supabase.auth.signOut();
      if (error) throw error;
     }, false)}/>
    <View accessibilityRole="list" style={s.menuList}>
     {(publicAttendance && !session ? ['Presença', 'Artilharia'] : ['Presença', 'Artilharia', 'Mensalidades', ...(admin ? ['Atletas'] : [])]).map(item => (
      <TouchableOpacity key={item} accessibilityRole="button" accessibilityState={{selected: tab === item}}
       onPress={() => {
        if (item === 'Presença') {
         setScheduledDate('');
         setShowPresenceCalendar(false);
         setShowGuestMatchSetup(false);
        }
        setTab(item);
        setShowMenu(false);
        setDeleteTarget('');
       }} style={s.menuOption}>
       <Text style={s.text}>{item === 'Presença' ? 'Lista de Presença' : item === 'Atletas' ? 'Cadastrar Mensalista' : item}</Text>
       {tab === item && <Text style={s.text}>✓</Text>}
      </TouchableOpacity>
     ))}
    </View>
    </>}
   </View>
   <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
    <View style={s.row}>
     <Text style={[s.muted, s.tableName]}>{admin ? 'Administrador' : publicAttendance && !session ? 'Marque sua presença na linha do seu nome.' : me?.name || 'Conta sem vínculo de atleta ou permissão de administrador'}</Text>
     <Button secondary disabled={busy} label={busy ? 'Processando…' : 'Atualizar'} onPress={() => run(async () => {})}/>
    </View>

 {tab !== 'Atletas' && !!operationError && <Text accessibilityRole="alert" style={s.text}>{operationError}</Text>}
 {tab === 'Atletas' && admin && <>
  <Text style={s.heading}>{editingAthlete ? 'Editar mensalista' : 'Cadastrar mensalista'}</Text>
  <View style={s.card}>
   <Field label="Primeiro nome" value={firstName} onChangeText={setFirstName}/>
   <Field label="Último nome" value={lastName} onChangeText={setLastName}/>
   <BirthDateField key={editingAthlete} value={birthDate} today={localToday} onChange={setBirthDate}/>
   <Field label="Mensalidade (R$)" value={fee} onChangeText={setFee}/>
   <Button disabled={busy} label={editingAthlete ? 'Salvar alterações' : 'Cadastrar'} onPress={() => run(saveAthlete)}/>
   {!!operationError && <Text accessibilityRole="alert" style={s.text}>{operationError}</Text>}
   {!operationError && !!memberSaveFeedback && <Text accessibilityRole="alert" style={s.text}>{memberSaveFeedback}</Text>}
   {!!editingAthlete && <Button secondary label="Cancelar edição" onPress={resetAthleteForm}/>}
  </View>
  {players.filter(p => p.kind === 'mensalista').map(p => <View key={p.id} style={s.card}>
   <Text style={s.heading}>{p.athlete_number == null ? p.name : `Nº ${p.athlete_number} · ${p.name}`}</Text>
   <Text style={s.muted}>Perfil: atleta · {p.kind} · {p.active ? 'Ativo' : 'Inativo'}</Text>
   <View style={s.wrap}>
    <Button secondary disabled={busy} label="Editar atleta" onPress={() => {
     const [first, ...last] = p.name.trim().split(/\s+/);
     setFirstName(first);
     setMemberSaveFeedback('');
     setOperationError('');
     setBirthDate(p.birth_date ?? '');
     setLastName(last.join(' '));
     setFee(String(p.monthly_fee));
     setEditingAthlete(p.id);
    }}/>
    <Button secondary disabled={busy} label={p.active ? 'Inativar' : 'Reativar'} onPress={() => run(async () => {
     const {error} = await supabase.from('players').update({active: !p.active}).eq('id', p.id);
     if (error) throw error;
    })}/>
    {deleteButton(p.id, 'Excluir atleta', () => rpc('delete_athlete', {p_player: p.id}))}
   </View>
 {issuedKey?.playerId === p.id && <View style={s.inner}>
  <Text style={s.muted}>Copie e envie a chave somente para este atleta.</Text>
  <Text selectable style={s.text}>{issuedKey.value}</Text>
  <Button secondary label="Ocultar chave" onPress={() => setIssuedKey(null)}/>
 </View>}
  </View>)}
 </>}
 {tab === 'Presença' && <>
 <View style={s.card}>
  <Button secondary label="Calendário" onPress={() => setShowPresenceCalendar(!showPresenceCalendar)}/>
  {showPresenceCalendar && <>
   <View style={s.row}>
    <Button secondary label="‹" onPress={() => setCalendarMonth(new Date(Date.UTC(calendarYear, calendarMonthIndex - 1, 1)))}/>
    <Text accessibilityRole="header" style={s.heading}>
     {calendarMonth.toLocaleDateString('pt-BR', {month: 'long', year: 'numeric', timeZone: 'UTC'})}
    </Text>
    <Button secondary label="›" onPress={() => setCalendarMonth(new Date(Date.UTC(calendarYear, calendarMonthIndex + 1, 1)))}/>
   </View>
   <View style={s.calendarGrid}>
    {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, index) => (
     <Text key={index} style={s.calendarDayLabel}>{day}</Text>
    ))}
    {calendarCells.map(day => {
     if (day < 1) return <View key={day} style={s.calendarCell}/>;
     const key = new Date(Date.UTC(calendarYear, calendarMonthIndex, day)).toISOString().slice(0, 10);
     const picked = key === (scheduledDate || (calendarMatch && dateKey(calendarMatch.starts_at)));
     return (
      <View key={day} style={s.calendarCell}>
       <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Data ${key}`}
        accessibilityState={{selected: picked}}
        onPress={() => {
         setScheduledDate(key);
         setOperationError('');
         setShowGuestMatchSetup(false);
         setShowPresenceCalendar(false);
        }} style={[s.calendarDay, picked && s.button]}>
        <Text style={picked ? s.buttonText : s.text}>{day}</Text>
        {calendarDatesWithMatches.has(key) && <Text style={picked ? s.buttonText : s.muted}>·</Text>}
       </TouchableOpacity>
      </View>
     );
    })}
   </View>
  </>}
 </View>
 <Text accessibilityRole="header" style={s.heading}>
  {historyMatch ? 'Histórico da partida' : todayMatch ? 'Partida de hoje' : 'Próxima partida'}
 </Text>
 <View style={s.card}>
  {displayedDate ? <>
   <Text style={s.heading}>{saturdayLabel(displayedDate)}</Text>
   <Text style={s.text}>{match ? new Date(match.starts_at).toLocaleTimeString('pt-BR', {
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza',
   }) : '08:00'}h</Text>
   {admin && canCreateSelectedDate && newMatchDate && <Button disabled={busy} label="Cadastrar partida nesta data"
    onPress={() => run(async () => {await openCalendarMatch(newMatchDate);})}/>}
   {!match && <Text style={s.muted}></Text>}
  </> : <Text style={s.muted}>{publicAttendance ? 'Nenhuma partida aberta para confirmação.' : 'Escolha uma data no calendário.'}</Text>}
 </View>
 {(admin || (publicAttendance && !session)) && <View style={s.card}>
  <Text accessibilityRole="header" style={s.heading}>Adicionar avulso</Text>
  <Field label="Nome do avulso" value={guestName} onChangeText={setGuestName}/>
  {!match && <Text style={s.muted}>{admin
   ? 'Escolha a data da partida no Calendário.' : 'Selecione uma partida aberta no Calendário.'}</Text>}
  {historyMatch && <Text style={s.muted}>Escolha uma partida aberta para adicionar o avulso.</Text>}
  {!match && canCreateSelectedDate && showGuestMatchSetup && <>
   <Text style={s.muted}>Data da partida</Text>
   <Text style={s.text}>{newMatchDate && saturdayLabel(newMatchDate)} · 08:00h</Text>
   <Field label="Número de vagas" value={capacity} onChangeText={setCapacity}/>
   <Field label="Valor do avulso (R$)" value={guestFee} onChangeText={setGuestFee}/>
  </>}
  <Button disabled={busy || !guestName.trim() || !!historyMatch || (!match && (!admin || !canCreateSelectedDate)) ||
   (!admin && !!match && Date.parse(match.starts_at) <= scheduleClock)}
   label={admin && !match && showGuestMatchSetup ? 'Abrir partida e confirmar' : 'Adicionar e confirmar'}
   onPress={() => {
    if (admin && !match && !showGuestMatchSetup) {
     setShowGuestMatchSetup(true);
     return;
    }
    run(async () => {
     let matchId = match?.id;
     if (admin && !matchId) {
      if (!newMatchDate) throw new Error('Escolha a data da partida no calendário.');
      matchId = (await openCalendarMatch(newMatchDate)).id;
     }
     if (!matchId) return;
     await rpc(admin ? 'add_guest_to_match' : 'add_public_guest', {p_match: matchId, p_name: guestName.trim()});
     setGuestName('');
     setShowGuestMatchSetup(false);
    });
  }}/>
 </View>}
 <View style={s.card}>
    <View style={s.tableRow}>
     <Text style={[s.text, s.tableName]}>Primeiro nome</Text>
     <Text style={s.presenceColumn}>Presença</Text>
     <Text style={s.kindColumn}>Modalidade</Text>
     {!publicAttendance && <Text style={[s.text, s.presenceGoals]}>Gols</Text>}
    </View>
    {presencePlayers.length === 0 && <Text style={s.muted}>{historyMatch ? 'Nenhum participante registrado.' : 'Nenhum jogador disponível.'}</Text>}
    {presencePlayers.map(player => {
     const birthday = player.kind === 'mensalista' && player.birth_date?.slice(5, 7) === localToday.slice(5, 7)
      ? player.birth_date.slice(5).split('-').reverse().join('/') : '';
     const entry = rows.find(row => row.player_id === player.id);
     const checked = entry?.status === 'confirmed' || entry?.status === 'present';
     const awaitingResult = !entry || entry.status === 'confirmed' || entry.status === 'cancelled';
     const canConfirmOwn = player.id === me?.id && !!match && Date.now() < Date.parse(match.starts_at);
     const canConfirmByName = publicAttendance && !session && player.kind === 'mensalista' &&
      !!match && Date.now() < Date.parse(match.starts_at);
     const canConfirm = !historyMatch && match?.status === 'open' &&
      (admin ? player.active || checked : awaitingResult && player.active && (canConfirmOwn || canConfirmByName));
     const goalKey = `${match?.id}:${player.id}`;
     const goalDraft = goals[goalKey] ?? String(entry?.goals ?? 0);
     const validGoals = /^\d+$/.test(goalDraft.trim()) && Number(goalDraft) <= 2147483647;
     const canEditGoals = admin && !historyMatch && match?.status === 'open' &&
      (entry?.status === 'present' || player.active);
     return (
      <View key={player.id} style={s.inner}>
       <View style={s.tableRow}>
        <View style={s.tableName}>
         <View style={s.birthdayName}>
         <Text style={s.text}>{historyMatch || publicAttendance ? player.name : player.name.trim().split(/\s+/)[0]}</Text>
         {!!birthday && <Text style={s.text} accessible={false}>🎁</Text>}
         </View>
         {!!birthday && <Text style={s.muted}>Aniversário: {birthday}</Text>}
        </View>
        <View style={s.presenceCell}>
         <TouchableOpacity
          accessibilityRole="checkbox"
          accessibilityLabel={`Presença de ${player.name}`}
          accessibilityState={{checked, disabled: busy || !canConfirm}}
          disabled={busy || !canConfirm}
          onPress={() => {
           if (admin && checked && (entry?.goals ?? 0) > 0) {
            setUncheckWithGoals(goalKey);
           } else {
            mark(player.id, checked ? 'cancelled' : 'confirmed');
           }
          }}
          style={s.checkbox}
         >
          <Text style={s.checkboxMark}>{checked ? '✓' : ''}</Text>
         </TouchableOpacity>
        </View>
        <Text style={s.kindColumn}>{player.kind === 'mensalista' ? 'Mensalista' : 'Avulso'}</Text>
        {!publicAttendance && <View style={s.presenceGoals}>
         {canEditGoals ? <>
          <TextInput
           accessibilityLabel={`Gols de ${player.name}`}
           keyboardType="number-pad"
           value={goalDraft}
           onChangeText={value => setGoals(previous => ({...previous, [goalKey]: value}))}
           style={s.goalInput}
          />
          <Button secondary disabled={busy || !validGoals} label="Salvar"
           onPress={() => mark(player.id, 'present', Number(goalDraft))}/>
         </> : <Text style={s.text}>{entry?.goals ?? '—'}</Text>}
        </View>}
       </View>
       {admin && canConfirm && checked && uncheckWithGoals === goalKey && <>
        <Text style={s.muted}>Desmarcar a presença vai zerar os gols deste jogador nesta partida.</Text>
        <View style={s.wrap}>
         <Button disabled={busy} label="Desmarcar e zerar gols" onPress={() => mark(player.id, 'cancelled')}/>
         <Button secondary disabled={busy} label="Cancelar" onPress={() => setUncheckWithGoals('')}/>
        </View>
       </>}
       {admin && !historyMatch && match?.status === 'open' && player.kind === 'avulso' && entry && <>
        {deleteTarget === goalKey && entry.goals > 0 &&
         <Text style={s.muted}>Os gols deste avulso nesta partida também serão removidos.</Text>}
        <View style={s.wrap}>
         {deleteButton(goalKey, 'Remover avulso da lista', async () => {
          const {error} = await supabase.rpc('remove_guest_from_match', {p_match: match.id, p_player: player.id});
          if (error?.code === 'PGRST202') {
           throw new Error('A remoção ainda não foi ativada no Supabase. Execute a versão atualizada de athlete-keys.sql.');
          }
          if (error) throw error;
          setUncheckWithGoals('');
          setGoals(previous => {
           const next = {...previous};
           delete next[goalKey];
           return next;
          });
         })}
        </View>
        {deleteTarget === goalKey && !!operationError &&
         <Text accessibilityRole="alert" style={s.text}>{operationError}</Text>}
       </>}
      </View>
     );
    })}
 </View></>}
 {tab === 'Mensalidades' && <>
  <Text style={s.heading}>Mensalidades</Text>
  <View style={s.card}>
   <Text accessibilityRole="header" style={s.heading}>Valor mês</Text>
   <Text style={s.brand}>{money(monthlyTotal)}</Text>
   <Text style={s.muted}>Cobranças lançadas</Text>
   <Button secondary label={`Competência: ${monthlyReference.slice(0, 7).split('-').reverse().join('/')}`}
    onPress={() => {
     setPickerYear(Number(monthlyReference.slice(0, 4)));
     setShowMonthPicker(!showMonthPicker);
    }}/>
   {showMonthPicker && <>
    <View style={s.row}>
     <Button secondary label="Ano anterior" onPress={() => setPickerYear(year => year - 1)}/>
     <Text style={s.heading}>{pickerYear}</Text>
     <Button secondary label="Próximo ano" onPress={() => setPickerYear(year => year + 1)}/>
    </View>
    <View style={s.calendarGrid}>
     {Array.from({length: 12}, (_, index) => {
      const reference = `${pickerYear}-${String(index + 1).padStart(2, '0')}-01`;
      const label = new Date(Date.UTC(pickerYear, index, 1)).toLocaleDateString('pt-BR', {month: 'short', timeZone: 'UTC'});
      return <View style={s.monthCell} key={reference}>
       <Button label={label} secondary={reference !== monthlyReference} onPress={() => {
        setMonth(reference);
        setGuestChargeFeedback('');
        setPaymentTarget('');
        setShowMonthPicker(false);
       }}/>
      </View>;
     })}
    </View>
   </>}
  </View>
  {admin && <View style={s.card}>
   <Text style={s.heading}>Gerar valor avulso</Text>
   <Text style={s.muted}>Gera uma cobrança pendente por avulso ativo na competência selecionada.</Text>
   <Text style={s.muted}>Competência: {monthlyReference.slice(0, 7).split('-').reverse().join('/')}</Text>
   <Field label="Valor por atleta avulso (R$)" value={guestMonthlyAmount} onChangeText={value => {
    setGuestMonthlyAmount(value);
    setGuestChargeFeedback('');
   }}/>
   <Button disabled={busy} label="Gerar Valor Avulso" onPress={() => run(async () => {
    setGuestChargeFeedback('');
    const amount = Number(guestMonthlyAmount.trim().replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0.01) throw new Error('Informe um valor positivo.');
    const {data, error} = await supabase.rpc('generate_guest_monthly_charges', {
     p_month: month.trim(), p_amount: amount,
    });
    if (error) throw error;
    setGuestChargeFeedback(data === 0
     ? 'Nenhuma nova cobrança: não há avulsos ativos sem cobrança nesta competência.'
     : `Cobranças avulsas geradas: ${data}.`);
   })}/>
   {!!guestChargeFeedback && <Text accessibilityRole="alert" style={s.text}>{guestChargeFeedback}</Text>}
   <Text style={s.text}>Forma de pagamento</Text>
   <View style={s.wrap}>
    <Button secondary={method !== 'pix'} label="PIX" onPress={() => setMethod('pix')}/>
    <Button secondary={method !== 'dinheiro'} label="Dinheiro" onPress={() => setMethod('dinheiro')}/>
   </View>
  </View>}
  {[{title: 'Mensalista', entries: memberCharges, unbilled: unbilledMembers},
    ...(otherMonthlyCharges.length ? [{title: 'Avulsos e outros', entries: otherMonthlyCharges, unbilled: []}] : []),
  ].map(section => <View key={section.title} style={s.card}>
   <Text accessibilityRole="header" style={s.heading}>{section.title}</Text>
   <View style={s.tableRow}>
    <Text style={[s.text, s.tableName]}>Jogador / mês</Text>
    <Text style={[s.text, s.monthlyKindColumn]}>Modalidade</Text>
    <Text style={[s.text, s.monthlyValueColumn, s.rightText]}>Valor / situação</Text>
   </View>
   {!section.entries.length && !section.unbilled.length &&
    <Text style={s.muted}>Nenhum mensalista disponível.</Text>}
   {section.unbilled.map(player => {
    const target = memberPaymentKey(player.id);
    const selectable = admin && player.monthly_fee > 0;
    return (
     <TouchableOpacity key={player.id} disabled={!selectable || busy}
      accessibilityRole={selectable ? 'radio' : undefined}
      accessibilityState={selectable ? {checked: paymentTarget === target, disabled: busy} : undefined}
      onPress={() => setPaymentTarget(target)}
      style={[s.tableRow, s.inner, selectable && paymentTarget === target && s.secondary]}>
      <View style={s.tableName}>
       <Text style={s.text}>{player.name}</Text>
       <Text style={s.muted}>{month.trim().slice(0, 7).split('-').reverse().join('/')}</Text>
      </View>
      <Text style={[s.text, s.monthlyKindColumn]}>Mensalista</Text>
      <View style={[s.tableValue, s.monthlyValueColumn]}>
       <Text style={s.text}>{money(player.monthly_fee)}</Text>
       <Text style={[s.muted, s.rightText]}>Não lançada</Text>
      </View>
     </TouchableOpacity>
    );
   })}
   {section.entries.map(c => {
    const playerKind = playersById.get(c.player_id)?.kind;
    const modality = playerKind === 'mensalista' ? 'Mensalista' : playerKind === 'avulso' ? 'Avulso' : '—';
    return (
    <View key={c.id} style={s.inner}>
     <TouchableOpacity disabled={!admin || !!c.paid_at || busy}
      accessibilityRole={admin && !c.paid_at ? 'radio' : undefined}
      accessibilityState={admin && !c.paid_at ? {checked: paymentTarget === c.id, disabled: busy} : undefined}
      onPress={() => setPaymentTarget(c.id)}
      style={[s.tableRow, admin && !c.paid_at && paymentTarget === c.id && s.secondary]}>
      <View style={s.tableName}>
       <Text style={s.text}>{pname(c.player_id)}</Text>
       <Text style={s.muted}>{c.reference_month?.slice(0, 7).split('-').reverse().join('/')}</Text>
      </View>
      <Text style={[s.text, s.monthlyKindColumn]}>{modality}</Text>
      <View style={[s.tableValue, s.monthlyValueColumn]}>
       <Text style={s.text}>{money(c.amount)}</Text>
       <Text style={s.muted}>{c.paid_at ? 'Pago' : 'Pendente'}</Text>
      </View>
     </TouchableOpacity>
     {admin && !c.paid_at && <View style={s.wrap}>
      <Button secondary disabled={busy} label="Editar valor" onPress={() => {
       setEditingCharge(c.id); setChargeAmount(String(c.amount));
      }}/>
      {deleteButton(c.id, 'Excluir mensalidade', () => rpc('delete_monthly_charge', {p_charge: c.id}))}
     </View>}
     {admin && !c.paid_at && editingCharge === c.id && <>
      <Field label="Novo valor (R$)" value={chargeAmount} onChangeText={setChargeAmount}/>
      <Button disabled={busy} label="Salvar valor" onPress={() => run(async () => {
       const amount = Number(chargeAmount.trim().replace(',', '.'));
       if (!Number.isFinite(amount) || amount < 0.01) throw new Error('Informe um valor positivo.');
       await rpc('save_monthly_charge', {
        p_charge: c.id, p_player: null, p_month: null, p_amount: amount,
       });
       setEditingCharge('');
       setChargeAmount('');
      })}/>
      <Button secondary label="Cancelar edição" onPress={() => setEditingCharge('')}/>
     </>}
    </View>
    );
   })}
  </View>)}
  {admin && <View style={s.card}>
   <Text style={s.muted}>{pendingPayment
    ? `${pname(pendingPayment.player_id)} · ${money(pendingPayment.amount)}`
    : unbilledPayment ? `${unbilledPayment.name} · ${money(unbilledPayment.monthly_fee)}`
     : 'Selecione a cobrança ou o mensalista na tabela.'}</Text>
   <Button label="Registrar recebimento" disabled={busy || (!pendingPayment && !unbilledPayment)}
    onPress={() => run(async () => {
     if (pendingPayment) {
      await rpc('pay_charge', {p_charge: pendingPayment.id, p_method: method});
     } else if (unbilledPayment) {
      await rpc('receive_unbilled_member', {
       p_player: unbilledPayment.id, p_month: month.trim(), p_method: method,
      });
     } else {
      return;
     }
     setPaymentTarget('');
    })}/>
  </View>}
 </>}
 {tab === 'Artilharia' && <View style={s.card}>
  <Text accessibilityRole="header" style={s.heading}>Artilharia</Text>
  <View style={s.tableRow}>
   <Text style={[s.heading, s.tableName]}>Jogador</Text>
   <Text style={s.heading}>Total de gols</Text>
  </View>
  {!rank.length && <Text style={s.muted}>{publicAttendance && publicRanking === null
   ? 'A artilharia pública ainda não está disponível. Atualize os dados após aplicar a migração.'
   : 'Nenhum jogador disponível.'}</Text>}
  {rank.map(player => (
   <View key={player.id} style={[s.tableRow, s.inner]}>
    <Text style={[s.text, s.tableName]}>{player.name}</Text>
    <Text style={s.text}>{player.goals}</Text>
   </View>
  ))}
 </View>}
   </ScrollView>
  </SafeAreaView>
 );
}
const s = StyleSheet.create({
 root: {flex: 1, backgroundColor: colors.background, paddingTop: 24},
 header: {backgroundColor: colors.white, paddingHorizontal: 18, paddingVertical: 12, gap: 12, borderBottomWidth: 1, borderColor: colors.border},
 body: {padding: 18, gap: 14, paddingBottom: 60},
 menuList: {borderWidth: 1, borderColor: colors.border, borderRadius: 8},
 menuOption: {padding: 12, flexDirection: 'row', justifyContent: 'space-between'},
 calendarGrid: {flexDirection: 'row', flexWrap: 'wrap'},
 monthCell: {width: '25%', padding: 3},
 birthdayName: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4},
 calendarCell: {width: '14.2857%', padding: 2},
 calendarDay: {minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 8},
 calendarDayLabel: {width: '14.2857%', textAlign: 'center', color: colors.muted},
 home: {flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24, gap: 12},
 loginLogo: {width: 80, height: 80},
 homeLogo: {width: 144, height: 144},
 homeForm: {width: '100%', maxWidth: 420},
 centerText: {textAlign: 'center'},
 accessButtons: {width: '100%', maxWidth: 360, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8},
 accessButton: {flexBasis: 150, flexGrow: 1, flexShrink: 1},
 brand: {fontSize: 32, fontWeight: '900', color: colors.navy},
 headerBrand: {fontSize: 20, flexShrink: 1},
 brandHeader: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 58},
 brandLockup: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4},
 headerLogo: {width: 42, height: 42},
 headerMenu: {position: 'absolute', right: 0, top: 2},
 heading: {fontSize: 18, fontWeight: '700', color: colors.navy},
 text: {fontSize: 15, color: colors.navy},
 muted: {fontSize: 13, color: colors.muted},
 card: {backgroundColor: colors.white, padding: 15, borderRadius: 12, gap: 10, borderWidth: 1, borderColor: colors.border},
 inner: {paddingVertical: 10, gap: 8, borderTopWidth: 1, borderColor: colors.border},
 input: {backgroundColor: colors.white, borderWidth: 1, borderColor: colors.outline, borderRadius: 8, padding: 12, color: colors.navy, marginTop: 5},
 button: {backgroundColor: colors.navy, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, alignItems: 'center'},
 secondary: {backgroundColor: colors.tint},
 buttonText: {color: colors.white, fontWeight: '700'},
 secondaryText: {color: colors.navy},
 row: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10},
 wrap: {flexDirection: 'row', flexWrap: 'wrap', gap: 7},
 tableRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
 tableName: {flex: 1},
 tableValue: {alignItems: 'flex-end'},
 monthlyKindColumn: {width: 80},
 monthlyValueColumn: {width: 92},
 rightText: {textAlign: 'right'},
 presenceColumn: {width: 72, textAlign: 'center', color: colors.navy},
 presenceCell: {width: 72, alignItems: 'center'},
 kindColumn: {width: 84, textAlign: 'right', color: colors.navy},
 presenceGoals: {width: 64, textAlign: 'center', alignItems: 'stretch', gap: 4},
 goalInput: {backgroundColor: colors.white, borderWidth: 1, borderColor: colors.outline, borderRadius: 6, padding: 6, textAlign: 'center', color: colors.navy},
 checkbox: {backgroundColor: colors.white, width: 32, height: 32, borderWidth: 1, borderColor: colors.outline, borderRadius: 4, alignItems: 'center', justifyContent: 'center'},
 checkboxMark: {color: colors.navy, fontSize: 20, fontWeight: '700'},
});
