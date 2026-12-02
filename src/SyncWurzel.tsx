// Wird erst nach der Anmeldung nachgeladen: holt den Supabase-Client, baut den Transport und
// startet den Sync-Modus. Liegt in einer eigenen Datei, damit das Gast-Paket ohne Supabase auskommt.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { holeSupabase } from './konto/supabase';
import { useSyncPlan } from './hooks/useSyncPlan';
import type { PlanZustand } from './hooks/usePlan';
import { supabaseTransport } from './sync/supabaseTransport';
import type { SyncTransport } from './sync/transport';

interface Props {
  userId: string;
  gruppeId: string;
  abmelden?: () => Promise<void> | void;
  laden: ReactNode;
  kinder: (zustand: PlanZustand) => ReactNode;
}

function Verbunden({ userId, gruppeId, transport, abmelden, kinder }: Omit<Props, 'laden'> & { transport: SyncTransport }) {
  return <>{kinder(useSyncPlan({ userId, gruppeId, transport, abmelden }))}</>;
}

export default function SyncWurzel({ userId, gruppeId, abmelden, laden, kinder }: Props) {
  const [sb, setSb] = useState<Awaited<ReturnType<typeof holeSupabase>> | null>(null);
  useEffect(() => {
    let weg = false;
    void holeSupabase().then((c) => !weg && setSb(c));
    return () => {
      weg = true;
    };
  }, []);
  // Der Transport muss stabil bleiben, sonst öffnet useSyncPlan bei jedem Render neu
  const transport = useMemo(() => (sb ? supabaseTransport(sb) : null), [sb]);
  if (!transport) return <>{laden}</>;
  return <Verbunden userId={userId} gruppeId={gruppeId} transport={transport} abmelden={abmelden} kinder={kinder} />;
}
