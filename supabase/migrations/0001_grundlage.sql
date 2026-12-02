-- Grundlage für den gemeinsamen Plan: Tabellen, Zugriffsregeln (RLS) und Sync-Funktionen.
-- Läuft unverändert auf Supabase (Rollen anon/authenticated, Schema auth und die Publication
-- supabase_realtime gibt es dort schon) und in den PGlite-Tests (supabase/tests/pglite-geruest.ts).
-- Sicherheit hängt allein an RLS und an der security-definer-Funktion sync_schreiben.

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

create table public.gruppen (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  erstellt_am timestamptz not null default now()
);

create table public.mitglieder (
  gruppe_id uuid not null references public.gruppen (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  rolle text not null default 'mitglied',
  primary key (gruppe_id, user_id)
);

create sequence public.eintraege_seq;

create table public.eintraege (
  gruppe_id uuid not null references public.gruppen (id) on delete cascade,
  plan_id text not null,
  typ text not null check (typ in ('plan', 'person', 'variante', 'block', 'besonderer_tag', 'ferien', 'feiertag')),
  id text not null,
  daten jsonb not null default '{}'::jsonb,
  zeiten jsonb not null default '{}'::jsonb,
  geloescht text,
  geaendert_von uuid references auth.users (id) on delete set null,
  seq bigint not null default nextval('public.eintraege_seq'),
  primary key (gruppe_id, plan_id, typ, id),
  check (octet_length(daten::text) + octet_length(zeiten::text) <= 16384)
);

create index eintraege_gruppe_seq_idx on public.eintraege (gruppe_id, seq);
create index mitglieder_user_idx on public.mitglieder (user_id);

-- ---------------------------------------------------------------------------
-- Rechte: Supabase vergibt auf neue Tabellen, Sequenzen und Funktionen im Schema public
-- automatisch Rechte an anon und authenticated (und Postgres an PUBLIC). Alles wird hier
-- ausdrücklich entzogen und nur das Nötige wieder vergeben.
-- ---------------------------------------------------------------------------

revoke all on public.gruppen, public.mitglieder, public.eintraege from public, anon, authenticated;
revoke all on sequence public.eintraege_seq from public, anon, authenticated;

alter table public.gruppen enable row level security;
alter table public.mitglieder enable row level security;
alter table public.eintraege enable row level security;

-- ---------------------------------------------------------------------------
-- Hilfsfunktion für die Regeln
-- ---------------------------------------------------------------------------

create function public.ist_mitglied(g uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.mitglieder m where m.gruppe_id = g and m.user_id = auth.uid()
  )
$$;

revoke all on function public.ist_mitglied(uuid) from public, anon, authenticated;
grant execute on function public.ist_mitglied(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Regeln: nur Lesen, nur für Mitglieder. Keine Regel für INSERT, UPDATE, DELETE.
-- ---------------------------------------------------------------------------

grant select on public.gruppen, public.mitglieder, public.eintraege to authenticated;

create policy gruppen_lesen on public.gruppen
  for select to authenticated using (public.ist_mitglied(id));
create policy mitglieder_lesen on public.mitglieder
  for select to authenticated using (public.ist_mitglied(gruppe_id));
create policy eintraege_lesen on public.eintraege
  for select to authenticated using (public.ist_mitglied(gruppe_id));

-- ---------------------------------------------------------------------------
-- Leserolle für das tägliche Backup (Kennwort setzt der Eigentümer im Dashboard, nicht hier)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'backup_leser') then
    create role backup_leser login;
  end if;
end $$;

grant usage on schema public to backup_leser;
grant select on public.gruppen, public.mitglieder, public.eintraege to backup_leser;

create policy gruppen_backup on public.gruppen for select to backup_leser using (true);
create policy mitglieder_backup on public.mitglieder for select to backup_leser using (true);
create policy eintraege_backup on public.eintraege for select to backup_leser using (true);

-- ---------------------------------------------------------------------------
-- ping: Serverzeit in ms (hält das Projekt aktiv, erlaubt für anon)
-- ---------------------------------------------------------------------------

create function public.ping() returns bigint
language sql stable set search_path = ''
as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

revoke all on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- meine_gruppe: die (eine) Gruppe des Aufrufers mit ihren Mitgliedern
-- ---------------------------------------------------------------------------

create function public.meine_gruppe() returns table (gruppe_id uuid, name text, mitglieder jsonb)
language sql stable security definer set search_path = ''
as $$
  select
    g.id,
    g.name,
    (
      select coalesce(
        jsonb_agg(jsonb_build_object('user_id', m2.user_id, 'email', m2.email) order by m2.email, m2.user_id),
        '[]'::jsonb
      )
      from public.mitglieder m2
      where m2.gruppe_id = g.id
    )
  from public.gruppen g
  join public.mitglieder m on m.gruppe_id = g.id and m.user_id = auth.uid()
  order by g.erstellt_am, g.id
  limit 1
$$;

revoke all on function public.meine_gruppe() from public, anon, authenticated;
grant execute on function public.meine_gruppe() to authenticated;

-- ---------------------------------------------------------------------------
-- sync_schreiben: einziger Schreibweg für eintraege.
-- Regel fürs Zusammenführen wie in src/sync/zusammenfuehren.ts:
--  - nur Felder mit Zeitstempel in zeiten zählen, fehlt der Wert in daten, wird jsonb null gespeichert
--  - das Feld wird übernommen, wenn es noch keinen Zeitstempel hat oder der neue größer ist (Textvergleich)
--  - geloescht = der größere von beiden, Gelöschtes bleibt gelöscht, unbekannte Felder bleiben
-- ---------------------------------------------------------------------------

create function public.sync_schreiben(aenderungen jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c_hlc constant text := '^\d{13}:\d{4}:[a-z0-9]{8}$';
  c_typen constant text[] := array['plan', 'person', 'variante', 'block', 'besonderer_tag', 'ferien', 'feiertag'];
  v_uid uuid := auth.uid();
  v_jetzt bigint := (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_grenze bigint := v_jetzt + 86400000;
  v_abgelehnt jsonb := '[]'::jsonb;
  v_seq_max bigint := 0;
  v_n int;
  v_i int;
  v_e jsonb;
  v_grund text;
  v_gruppe uuid;
  v_plan text;
  v_typ text;
  v_id text;
  v_daten jsonb;
  v_zeiten jsonb;
  v_del text;
  v_alt public.eintraege%rowtype;
  v_vorhanden boolean;
  v_neu_daten jsonb;
  v_neu_zeiten jsonb;
  v_neu_del text;
  v_feld text;
  v_zeit text;
  v_alt_zeit text;
  v_seq bigint;
begin
  if v_uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  if aenderungen is null or jsonb_typeof(aenderungen) <> 'array' then
    raise exception 'aenderungen muss eine Liste sein';
  end if;
  v_n := jsonb_array_length(aenderungen);
  if v_n > 500 then
    raise exception 'Höchstens 500 Änderungen pro Aufruf';
  end if;

  for v_i in 0 .. v_n - 1 loop
    v_e := aenderungen -> v_i;
    v_grund := null;
    v_gruppe := null;

    if jsonb_typeof(v_e) is distinct from 'object' then
      v_grund := 'Änderung ist kein Objekt';
    else
      begin
        v_gruppe := (v_e ->> 'gruppe_id')::uuid;
      exception when others then
        v_gruppe := null;
      end;
      v_typ := v_e ->> 'typ';
      v_daten := v_e -> 'daten';
      v_zeiten := v_e -> 'zeiten';
      v_del := case when jsonb_typeof(v_e -> 'geloescht') = 'string' then v_e ->> 'geloescht' else null end;

      if v_gruppe is null or not exists (
        select 1 from public.mitglieder m where m.gruppe_id = v_gruppe and m.user_id = v_uid
      ) then
        v_grund := 'Kein Mitglied dieser Gruppe';
      elsif jsonb_typeof(v_e -> 'typ') is distinct from 'string' or v_typ <> all (c_typen) then
        v_grund := 'Unbekannter Typ';
      elsif jsonb_typeof(v_e -> 'plan_id') is distinct from 'string'
        or char_length(v_e ->> 'plan_id') not between 1 and 100 then
        v_grund := 'plan_id ist leer oder zu lang';
      elsif jsonb_typeof(v_e -> 'id') is distinct from 'string'
        or char_length(v_e ->> 'id') not between 1 and 100 then
        v_grund := 'id ist leer oder zu lang';
      elsif jsonb_typeof(v_daten) is distinct from 'object' then
        v_grund := 'daten ist kein Objekt';
      elsif jsonb_typeof(v_zeiten) is distinct from 'object' then
        v_grund := 'zeiten ist kein Objekt';
      elsif jsonb_typeof(v_e -> 'geloescht') not in ('string', 'null') and v_e ? 'geloescht' then
        v_grund := 'Ungültiger Zeitstempel (geloescht)';
      elsif v_del is not null and v_del !~ c_hlc then
        v_grund := 'Ungültiger Zeitstempel (geloescht)';
      elsif exists (
        select 1 from jsonb_each(v_zeiten) kv
        where jsonb_typeof(kv.value) <> 'string' or (kv.value #>> '{}') !~ c_hlc
      ) then
        v_grund := 'Ungültiger Zeitstempel in zeiten';
      elsif (v_del is not null and substr(v_del, 1, 13)::bigint > v_grenze)
        or exists (
          select 1 from jsonb_each_text(v_zeiten) kv where substr(kv.value, 1, 13)::bigint > v_grenze
        ) then
        v_grund := 'Zeitstempel liegt mehr als 24 Stunden in der Zukunft';
      end if;
    end if;

    if v_grund is not null then
      v_abgelehnt := v_abgelehnt || jsonb_build_array(jsonb_build_object('index', v_i, 'grund', v_grund));
      continue;
    end if;

    v_plan := v_e ->> 'plan_id';
    v_id := v_e ->> 'id';

    -- Schreibungen pro Gruppe hintereinander ordnen (lückenlose seq für den Abruf)
    perform pg_advisory_xact_lock(hashtext(v_gruppe::text));

    select * into v_alt from public.eintraege x
      where x.gruppe_id = v_gruppe and x.plan_id = v_plan and x.typ = v_typ and x.id = v_id;
    v_vorhanden := found;

    v_neu_daten := case when v_vorhanden then v_alt.daten else '{}'::jsonb end;
    v_neu_zeiten := case when v_vorhanden then v_alt.zeiten else '{}'::jsonb end;

    for v_feld, v_zeit in select kv.key, kv.value from jsonb_each_text(v_zeiten) kv loop
      v_alt_zeit := v_neu_zeiten ->> v_feld;
      if v_alt_zeit is null or (v_zeit collate "C") > (v_alt_zeit collate "C") then
        v_neu_daten := jsonb_set(v_neu_daten, array[v_feld], coalesce(v_daten -> v_feld, 'null'::jsonb), true);
        v_neu_zeiten := jsonb_set(v_neu_zeiten, array[v_feld], to_jsonb(v_zeit), true);
      end if;
    end loop;

    v_neu_del := case
      when v_vorhanden and v_alt.geloescht is not null and v_del is not null then
        case when (v_alt.geloescht collate "C") >= (v_del collate "C") then v_alt.geloescht else v_del end
      when v_vorhanden and v_alt.geloescht is not null then v_alt.geloescht
      else v_del
    end;

    if octet_length(v_neu_daten::text) + octet_length(v_neu_zeiten::text) > 16384 then
      v_abgelehnt := v_abgelehnt || jsonb_build_array(
        jsonb_build_object('index', v_i, 'grund', 'Eintrag ist zu groß (Größe über 16 KB)')
      );
      continue;
    end if;

    if not v_vorhanden then
      v_seq := nextval('public.eintraege_seq');
      insert into public.eintraege (gruppe_id, plan_id, typ, id, daten, zeiten, geloescht, geaendert_von, seq)
      values (v_gruppe, v_plan, v_typ, v_id, v_neu_daten, v_neu_zeiten, v_neu_del, v_uid, v_seq);
      v_seq_max := greatest(v_seq_max, v_seq);
    elsif v_neu_daten is distinct from v_alt.daten
      or v_neu_zeiten is distinct from v_alt.zeiten
      or v_neu_del is distinct from v_alt.geloescht then
      v_seq := nextval('public.eintraege_seq');
      update public.eintraege x
        set daten = v_neu_daten, zeiten = v_neu_zeiten, geloescht = v_neu_del,
            geaendert_von = v_uid, seq = v_seq
        where x.gruppe_id = v_gruppe and x.plan_id = v_plan and x.typ = v_typ and x.id = v_id;
      v_seq_max := greatest(v_seq_max, v_seq);
    end if;
  end loop;

  return jsonb_build_object('serverzeit', v_jetzt, 'abgelehnt', v_abgelehnt, 'seq_max', v_seq_max);
end
$$;

revoke all on function public.sync_schreiben(jsonb) from public, anon, authenticated;
grant execute on function public.sync_schreiben(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- konto_loeschen: eigene Mitgliedschaft entfernen, leere Gruppe samt Einträgen löschen,
-- dann das Konto selbst
-- ---------------------------------------------------------------------------

create function public.konto_loeschen() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_gruppen uuid[];
begin
  if v_uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  select array_agg(m.gruppe_id) into v_gruppen from public.mitglieder m where m.user_id = v_uid;
  delete from public.mitglieder where user_id = v_uid;
  delete from public.gruppen g
    where g.id = any (coalesce(v_gruppen, '{}'::uuid[]))
      and not exists (select 1 from public.mitglieder m where m.gruppe_id = g.id);
  delete from auth.users where id = v_uid;
end
$$;

revoke all on function public.konto_loeschen() from public, anon, authenticated;
grant execute on function public.konto_loeschen() to authenticated;

-- ---------------------------------------------------------------------------
-- testgruppe_leeren: löscht die Einträge der eigenen Gruppe namens __test__ (für die E2E-Tests)
-- ---------------------------------------------------------------------------

create function public.testgruppe_leeren() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_gruppen uuid[];
begin
  if v_uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  select array_agg(g.id) into v_gruppen
    from public.gruppen g
    join public.mitglieder m on m.gruppe_id = g.id and m.user_id = v_uid
    where g.name = '__test__';
  if v_gruppen is null then
    raise exception 'Keine Testgruppe vorhanden';
  end if;
  delete from public.eintraege where gruppe_id = any (v_gruppen);
end
$$;

revoke all on function public.testgruppe_leeren() from public, anon, authenticated;
grant execute on function public.testgruppe_leeren() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.eintraege;
