-- Die Server-Backups sind laut Entscheidung des Eigentümers vom 02.12.2026 entfallen.
-- Diese Migration entfernt die Leserolle `backup_leser` samt ihrer Regeln und Rechte.
-- Sie ist wiederholbar: Ein zweiter Lauf ändert nichts.

drop policy if exists gruppen_backup on public.gruppen;
drop policy if exists mitglieder_backup on public.mitglieder;
drop policy if exists eintraege_backup on public.eintraege;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'backup_leser') then
    -- Entzieht alle übrigen Rechte der Rolle in dieser Datenbank, damit das Löschen nicht an Abhängigkeiten scheitert.
    drop owned by backup_leser;
    drop role backup_leser;
  end if;
end $$;
