-- Einrichtung der Gruppen und Mitglieder (einmalig, dann bei Bedarf wiederholbar).
--
-- NUR im Supabase-Dashboard ausführen (SQL Editor), und zwar mit den echten Adressen,
-- die dort anstelle der Platzhalter <EMAIL_1>, <EMAIL_2>, <TEST_EMAIL_1> und <TEST_EMAIL_2>
-- eingetragen werden. Die ausgefüllte Fassung NIE im Repo speichern.
--
-- Voraussetzung: Die vier Konten gibt es schon (Authentication -> Users -> Add user, Auto Confirm).
-- Das Skript legt jede Gruppe nur an, wenn es keine mit diesem Namen gibt, und trägt Mitglieder
-- nur ein, wenn sie noch fehlen. Ein zweiter Lauf ändert also nichts.

insert into public.gruppen (name)
select 'Wir' where not exists (select 1 from public.gruppen where name = 'Wir');

insert into public.gruppen (name)
select '__test__' where not exists (select 1 from public.gruppen where name = '__test__');

insert into public.mitglieder (gruppe_id, user_id, email)
select g.id, u.id, u.email
from public.gruppen g
join auth.users u on lower(u.email) in (lower('<EMAIL_1>'), lower('<EMAIL_2>'))
where g.name = 'Wir'
on conflict (gruppe_id, user_id) do nothing;

insert into public.mitglieder (gruppe_id, user_id, email)
select g.id, u.id, u.email
from public.gruppen g
join auth.users u on lower(u.email) in (lower('<TEST_EMAIL_1>'), lower('<TEST_EMAIL_2>'))
where g.name = '__test__'
on conflict (gruppe_id, user_id) do nothing;

-- Kontrolle: Gruppen mit ihren Mitgliedern
select g.name, m.email from public.gruppen g left join public.mitglieder m on m.gruppe_id = g.id order by g.name, m.email;
