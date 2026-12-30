// backend/src/utils/lectureDocument.js — texte d'un document de la GED, lu à la
// demande pour « Assistance » : texte du PDF s'il en a un, sinon reconnaissance
// (tesseract) des premières pages. Presque aucun document n'a de texte en base.
// Le résultat est gardé en mémoire tant que le fichier ne change pas.
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { resolveStoredFile } from './storedFiles.js';

export const MAX_PAGES = 4;
const MAX_CACHE = 50;
const cache = new Map();

const run = (cmd, args, timeout) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, OMP_THREAD_LIMIT: '2' } },
    (err, stdout) => (err ? reject(err) : resolve(stdout)));
});
const propre = (t) => String(t || '').replace(/\f/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const lettres = (t) => (t.match(/[a-zà-ÿ0-9]/gi) || []).length;
const ocr = async (image) => propre(await run('tesseract', [image, 'stdout', '-l', 'fra+eng', '--psm', '4'], 60_000));

async function lirePdf(src) {
  const info = await run('pdfinfo', [src], 15_000).catch(() => '');
  const pages = Number(info.match(/^Pages:\s+(\d+)/m)?.[1]) || 1;
  const n = Math.min(pages, MAX_PAGES);
  const textes = [];
  const dossier = await fs.mkdtemp(path.join(os.tmpdir(), 'ged-lecture-'));
  try {
    // Page par page : un PDF peut mêler un formulaire (texte) et un scan (image)
    for (let i = 1; i <= n; i += 1) {
      let t = propre(await run('pdftotext', ['-f', String(i), '-l', String(i), '-layout', src, '-'], 20_000).catch(() => ''));
      if (lettres(t) < 150) {
        const base = path.join(dossier, `p${i}`);
        await run('pdftoppm', ['-f', String(i), '-l', String(i), '-singlefile', '-r', '300', '-gray', src, base], 60_000);
        const lu = await ocr(`${base}.pgm`);
        await fs.unlink(`${base}.pgm`).catch(() => {});
        if (lettres(lu) > lettres(t)) t = lu;
      }
      if (t) textes.push(t);
    }
  } finally {
    await fs.rm(dossier, { recursive: true, force: true });
  }
  return { texte: textes.join('\n\n'), partiel: pages > n };
}

/** { texte, partiel } ; texte vide si le document ne peut pas être lu. */
export async function lireDocument(doc) {
  const enBase = propre(doc.extractedText);
  if (lettres(enBase) >= 20) return { texte: enBase, partiel: false };
  let src;
  let stat;
  try { src = resolveStoredFile(doc.filePath); stat = await fs.stat(src); } catch { return { texte: '', partiel: false }; }
  const cle = crypto.createHash('sha1').update(`${doc.id}|${doc.filePath}|${stat.size}|${stat.mtimeMs}`).digest('hex');
  if (cache.has(cle)) return cache.get(cle);
  let r = { texte: '', partiel: false };
  try {
    if (/\.pdf$/i.test(src)) r = await lirePdf(src);
    else if (/\.(jpe?g|png|webp|tiff?)$/i.test(src)) r = { texte: await ocr(src), partiel: false };
  } catch (e) {
    console.warn(`Assistance : lecture impossible du document ${doc.id} (${e.code || e.name})`);
    return r;
  }
  cache.set(cle, r);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  return r;
}
