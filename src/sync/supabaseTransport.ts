// Echter Transport über Supabase: Schreiben per `sync_schreiben`, Holen per Abfrage auf `eintraege`,
// Hinweise „es gibt Neues“ per Realtime. Fehler werden auf `TransportFehler` abgebildet.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Eintrag } from './eintraege';
import { TransportFehler, type SchreibAntwort, type SyncTransport } from './transport';

const istObjekt = (w: unknown): w is Record<string, unknown> => typeof w === 'object' && w !== null && !Array.isArray(w);

/** Bildet einen Fehler (und den HTTP-Status der Antwort, falls bekannt) auf die Art des Transportfehlers ab */
export function zuTransportFehler(fehler: unknown, status?: number | null): TransportFehler {
  if (fehler instanceof TransportFehler) return fehler;
  const f = istObjekt(fehler) ? fehler : {};
  const text = typeof f.message === 'string' && f.message !== '' ? f.message : fehler instanceof Error ? fehler.message : 'Unbekannter Fehler';
  const code = typeof f.code === 'string' ? f.code : '';
  const name = typeof f.name === 'string' ? f.name : fehler instanceof Error ? fehler.name : '';
  const st = typeof status === 'number' ? status : typeof f.status === 'number' ? f.status : undefined;

  if (st === 401 || code === 'PGRST301' || /\bJWT\b/i.test(text)) return new TransportFehler('anmeldung', text);
  const netz =
    fehler instanceof TypeError ||
    /FetchError/i.test(name) ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(text) ||
    st === 0 ||
    (st === undefined && code === '');
  return new TransportFehler(netz ? 'offline' : 'server', text);
}

function zuZahl(w: unknown): number | null {
  const n = typeof w === 'string' && /^-?\d+$/.test(w.trim()) ? Number(w) : w;
  return typeof n === 'number' && Number.isSafeInteger(n) ? n : null;
}

function pruefeAntwort(d: unknown): SchreibAntwort {
  if (!istObjekt(d)) throw new TransportFehler('server', 'Ungültige Antwort von sync_schreiben');
  const serverzeit = zuZahl(d.serverzeit);
  const seqMax = zuZahl(d.seq_max);
  if (serverzeit === null || seqMax === null || !Array.isArray(d.abgelehnt)) {
    throw new TransportFehler('server', 'Ungültige Antwort von sync_schreiben');
  }
  const abgelehnt = d.abgelehnt.map((a: unknown) => {
    const index = istObjekt(a) ? zuZahl(a.index) : null;
    if (!istObjekt(a) || index === null || typeof a.grund !== 'string') {
      throw new TransportFehler('server', 'Ungültige Antwort von sync_schreiben');
    }
    return { index, grund: a.grund };
  });
  return { serverzeit, abgelehnt, seq_max: seqMax };
}

function pruefeZeile(z: unknown): Eintrag & { seq: number } {
  const seq = istObjekt(z) ? zuZahl(z.seq) : null;
  if (
    !istObjekt(z) ||
    seq === null ||
    typeof z.plan_id !== 'string' ||
    typeof z.typ !== 'string' ||
    typeof z.id !== 'string' ||
    !istObjekt(z.daten) ||
    !istObjekt(z.zeiten) ||
    !(z.geloescht === null || typeof z.geloescht === 'string')
  ) {
    throw new TransportFehler('server', 'Ungültige Zeile von eintraege');
  }
  return {
    plan_id: z.plan_id,
    typ: z.typ as Eintrag['typ'],
    id: z.id,
    daten: z.daten,
    zeiten: z.zeiten as Eintrag['zeiten'],
    geloescht: z.geloescht,
    seq,
  };
}

/** Pro Client genau eine Anmeldungs-Überwachung, die Realtime das neue Token gibt */
const ueberwacht = new WeakSet<object>();
function ueberwacheToken(sb: SupabaseClient): void {
  if (ueberwacht.has(sb)) return;
  ueberwacht.add(sb);
  sb.auth.onAuthStateChange((ereignis, sitzung) => {
    if ((ereignis === 'TOKEN_REFRESHED' || ereignis === 'SIGNED_IN') && sitzung?.access_token) {
      sb.realtime.setAuth(sitzung.access_token);
    }
  });
}

export function supabaseTransport(sb: SupabaseClient): SyncTransport {
  ueberwacheToken(sb);
  return {
    async schreibe(s) {
      let res;
      try {
        res = await sb.rpc('sync_schreiben', { aenderungen: s });
      } catch (e) {
        throw zuTransportFehler(e);
      }
      if (res.error) throw zuTransportFehler(res.error, res.status);
      return pruefeAntwort(res.data);
    },

    async hole(gruppeId, nachSeq, limit) {
      let res;
      try {
        res = await sb
          .from('eintraege')
          .select('plan_id,typ,id,daten,zeiten,geloescht,seq')
          .eq('gruppe_id', gruppeId)
          .gt('seq', nachSeq)
          .order('seq', { ascending: true })
          .limit(limit);
      } catch (e) {
        throw zuTransportFehler(e);
      }
      if (res.error) throw zuTransportFehler(res.error, res.status);
      if (!Array.isArray(res.data)) throw new TransportFehler('server', 'Ungültige Antwort von eintraege');
      return res.data.map(pruefeZeile);
    },

    beiAenderung(gruppeId, fn) {
      // Sobald das Abo steht, einmal nachfragen: Änderungen während des Anmeldens kommen sonst nicht an.
      // Bei CHANNEL_ERROR / TIMED_OUT bleibt es still, der 60-s-Takt des Motors holt dann nach.
      // (supabase-js ruft realtime.setAuth selbst auf; unser Handler oben ist nur eine zusätzliche Absicherung.)
      const kanal = sb
        .channel(`eintraege-${gruppeId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'eintraege', filter: `gruppe_id=eq.${gruppeId}` }, () => fn())
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') fn();
        });
      return () => {
        void sb.removeChannel(kanal);
      };
    },
  };
}
