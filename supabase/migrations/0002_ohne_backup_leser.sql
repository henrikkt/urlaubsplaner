-- Die Server-Backups sind laut Entscheidung des Eigentümers vom 02.12.2026 entfallen.
-- Diese Migration entfernt die Leserolle `backup_leser` samt ihrer Regeln und Rechte.
-- Sie ist wiederholbar: Ein zweiter Lauf ändert nichts.
-- Kein `drop owned by`: Das darf der Nutzer `postgres` im Supabase-SQL-Editor nicht. Stattdessen werden genau
-- die Rechte entzogen, die 0001 vergeben hat.

drop policy if exists gruppen_backup on public.gruppen;
drop policy if exists mitglieder_backup on public.mitglieder;
drop policy if exists eintraege_backup on public.eintraege;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'backup_leser') then
    revoke select on public.gruppen, public.mitglieder, public.eintraege from backup_leser;
    revoke usage on schema public from backup_leser;
    begin
      drop role backup_leser;
    exception when dependent_objects_still_exist or insufficient_privilege then
      -- Rückfall: Hängt doch noch etwas an der Rolle, kann sie sich wenigstens nicht mehr anmelden.
      alter role backup_leser nologin;
      raise notice 'backup_leser konnte nicht gelöscht werden und ist jetzt ohne Login: %', sqlerrm;
    end;
  end if;
end $$;
