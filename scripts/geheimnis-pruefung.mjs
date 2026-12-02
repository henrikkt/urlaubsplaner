// Sucht in den versionierten Dateien nach Schlüsseln und Zugangsdaten.
// Das Repo ist öffentlich: Treffer brechen mit Exit 1 ab.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MUSTER = [
  { name: 'jwt', regex: /eyJ[A-Za-z0-9_-]{7,}\.eyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}/, mindestLaenge: 100 },
  { name: 'sb_secret', regex: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'service_role', regex: /service_role/, nurUnter: 'src/' },
  { name: 'datenbank-url', regex: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/ },
  { name: 'age-schluessel', regex: /AGE-SECRET-KEY-1[A-Z0-9]{10,}/ },
  { name: 'privater-schluessel', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const BINAER = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|gz)$/i;

/** @param {{ pfad: string; inhalt: string }[]} dateien */
export function findeGeheimnisse(dateien) {
  const treffer = [];
  for (const { pfad, inhalt } of dateien) {
    const zeilen = inhalt.split(/\r?\n/);
    zeilen.forEach((text, i) => {
      for (const m of MUSTER) {
        if (m.nurUnter && !pfad.split(String.fromCharCode(92)).join('/').startsWith(m.nurUnter)) continue;
        const fund = m.regex.exec(text);
        if (!fund) continue;
        if (m.mindestLaenge && fund[0].length < m.mindestLaenge) continue;
        treffer.push({ pfad, zeile: i + 1, muster: m.name });
      }
    });
  }
  return treffer;
}

function main() {
  const liste = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((p) => p && p !== 'package-lock.json' && !BINAER.test(p));
  const dateien = liste.map((pfad) => ({ pfad, inhalt: readFileSync(pfad, 'utf8') }));
  const treffer = findeGeheimnisse(dateien);
  for (const t of treffer) console.error(`${t.pfad}:${t.zeile}  ${t.muster}`);
  if (treffer.length > 0) {
    console.error(`${treffer.length} möglicher Fund. Bitte entfernen.`);
    process.exit(1);
  }
  console.log(`Keine Geheimnisse gefunden (${dateien.length} Dateien geprüft).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
