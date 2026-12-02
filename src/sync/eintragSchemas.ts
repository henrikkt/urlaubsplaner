import { z } from 'zod';
import {
  besondererTagSchema,
  blockSchema,
  ferienSchema,
  feiertagSchema,
  personSchema,
  planFelder,
  statusSchema,
  varianteSchema,
} from '../lib/schema';
import type { EintragTyp } from './eintraege';

/**
 * Prüfung der `daten` eines aktiven Eintrags. Die Schemas entstehen aus den Teilschemas von
 * `lib/schema.ts`. Sie sind absichtlich nicht streng: Unbekannte Felder (neuere App-Stände) werden
 * ignoriert und beim Parsen entfernt. Die ID des Eintrags steht nicht in `daten`, siehe `eintragIdSchemas`.
 */
const pos = z.number().finite();

export const eintragSchemas = {
  plan: z.object({
    name: planFelder.name,
    bundesland: planFelder.bundesland,
    regionaleFeiertage: planFelder.regionaleFeiertage,
    planungsjahr: planFelder.planungsjahr,
    farbeGemeinsam: planFelder.farbeGemeinsam,
    variantenAktiv: z.boolean(),
  }),
  person: z.object({
    aktiv: z.boolean(),
    name: personSchema.shape.name,
    farbe: personSchema.shape.farbe,
    anspruch: personSchema.shape.anspruch,
    resturlaub: personSchema.shape.resturlaub,
    arbeitstage: personSchema.shape.arbeitstage,
    heiligabend: personSchema.shape.heiligabend,
    silvester: personSchema.shape.silvester,
  }),
  variante: z.object({
    name: varianteSchema.shape.name,
    beschreibung: varianteSchema.shape.beschreibung,
    startetLeer: varianteSchema.shape.startetLeer,
    pos,
  }),
  block: z
    .object({
      name: blockSchema.shape.name,
      variante: blockSchema.shape.variante,
      wer: blockSchema.shape.wer,
      von: blockSchema.shape.von,
      bis: blockSchema.shape.bis,
      notiz: blockSchema.shape.notiz,
      status_p1: statusSchema.nullable().optional(),
      status_p2: statusSchema.nullable().optional(),
      pos,
    })
    .refine((b) => b.bis >= b.von, { message: '„Bis“ liegt vor „Von“', path: ['bis'] }),
  besonderer_tag: z.object({
    datum: besondererTagSchema.shape.datum,
    name: besondererTagSchema.shape.name,
    jaehrlich: besondererTagSchema.shape.jaehrlich,
    symbol: besondererTagSchema.shape.symbol,
    pos,
  }),
  ferien: z.object({
    name: ferienSchema.shape.name,
    von: ferienSchema.shape.von,
    bis: ferienSchema.shape.bis,
    pos,
  }),
  feiertag: z.object({
    datum: feiertagSchema.shape.datum,
    name: feiertagSchema.shape.name,
    pos,
  }),
} satisfies Record<EintragTyp, z.ZodType>;

/** Erlaubte IDs je Eintragstyp (bei Personen nur p1/p2, bei Varianten nicht „Immer“/„Aus“) */
export const eintragIdSchemas: Record<EintragTyp, z.ZodType<string>> = {
  plan: planFelder.id,
  person: personSchema.shape.id,
  variante: varianteSchema.shape.id,
  block: blockSchema.shape.id,
  besonderer_tag: besondererTagSchema.shape.id,
  ferien: ferienSchema.shape.id,
  feiertag: planFelder.id,
};
