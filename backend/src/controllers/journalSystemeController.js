// backend/src/controllers/journalSystemeController.js
// Page « Journal système » (super-admin) : erreurs du serveur et événements de sécurité.
import { Op, fn, col, literal } from 'sequelize';
import { JournalSysteme, AuditLog } from '../models/index.js';
import { describeDevice } from '../utils/deviceLabel.js';
import { ACTIONS_SECURITE, CONSERVATION_JOURS, vider } from '../utils/journalSysteme.js';

const ECHECS = ['LOGIN_FAILED', 'LOGIN_BLOCKED', 'LOGIN_2FA_FAILED', 'LOGIN_RATE_LIMITED'];
const page = (req) => {
  const p = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limite = Math.min(200, Math.max(10, parseInt(req.query.limite, 10) || 50));
  return { p, limite, offset: (p - 1) * limite };
};
const periode = (req) => {
  const w = {};
  if (req.query.du) w[Op.gte] = new Date(`${req.query.du}T00:00:00`);
  if (req.query.au) w[Op.lte] = new Date(`${req.query.au}T23:59:59`);
  return Object.getOwnPropertySymbols(w).length ? w : null;
};
const handle = (f) => (req, res) => f(req, res).catch((err) => {
  console.error('Journal système :', err);
  res.status(500).json({ success: false, message: 'Impossible de lire le journal système.' });
});

// GET /api/journal-systeme/resume — compteurs sur 24 h et 7 jours
export const getResume = handle(async (req, res) => {
  await vider();
  const j1 = new Date(Date.now() - 24 * 3600 * 1000);
  const j7 = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const compterErreurs = async (niveau, depuis) => (await JournalSysteme.sum('occurrences', { where: { niveau, dernierAt: { [Op.gte]: depuis } } })) || 0;
  const compterSecu = (action, depuis) => AuditLog.count({ where: { action, createdAt: { [Op.gte]: depuis } } });
  const [e1, e7, w1, w7, ok1, ok7, ko1, ko7, r1, r7] = await Promise.all([
    compterErreurs('error', j1), compterErreurs('error', j7), compterErreurs('warn', j1), compterErreurs('warn', j7),
    compterSecu('LOGIN', j1), compterSecu('LOGIN', j7), compterSecu(ECHECS, j1), compterSecu(ECHECS, j7),
    compterSecu('ACCESS_DENIED', j1), compterSecu('ACCESS_DENIED', j7),
  ]);
  // À surveiller : adresses avec au moins 5 connexions échouées sur 24 h
  const suspects = await AuditLog.findAll({
    attributes: ['ipAddress', [fn('COUNT', col('id')), 'n'], [fn('MAX', col('created_at')), 'dernier']],
    where: { action: ECHECS, createdAt: { [Op.gte]: j1 } },
    group: ['ipAddress'],
    having: literal('COUNT(id) >= 5'),
    order: [[literal('n'), 'DESC']],
    limit: 10,
    raw: true,
  });
  res.json({
    success: true,
    conservationJours: CONSERVATION_JOURS,
    erreurs: { h24: e1, j7: e7 }, avertissements: { h24: w1, j7: w7 },
    connexions: { h24: ok1, j7: ok7 }, echecs: { h24: ko1, j7: ko7 }, refus: { h24: r1, j7: r7 },
    suspects: suspects.map((s) => ({ ip: s.ipAddress, n: Number(s.n), dernier: s.dernier })),
  });
});

// GET /api/journal-systeme/erreurs?niveau=error|warn&q=&du=&au=&page=
export const getErreurs = handle(async (req, res) => {
  await vider();
  const { p, limite, offset } = page(req);
  const where = {};
  if (['error', 'warn'].includes(req.query.niveau)) where.niveau = req.query.niveau;
  if (req.query.q) where.message = { [Op.iLike]: `%${String(req.query.q).slice(0, 100)}%` };
  const per = periode(req); if (per) where.dernierAt = per;
  const { rows, count } = await JournalSysteme.findAndCountAll({ where, order: [['dernierAt', 'DESC']], limit: limite, offset });
  res.json({
    success: true, total: count, page: p, pages: Math.ceil(count / limite),
    lignes: rows.map((r) => ({ id: r.id, niveau: r.niveau, message: r.message, occurrences: r.occurrences, premier: r.createdAt, dernier: r.dernierAt })),
  });
});

// GET /api/journal-systeme/securite?type=echecs|refus|connexions|comptes&q=&du=&au=&page=
const TYPES = {
  echecs: ECHECS,
  refus: ['ACCESS_DENIED'],
  connexions: ['LOGIN', 'LOGOUT_DEVICE', 'LOGOUT_OTHER_DEVICES'],
  comptes: ['PASSKEY_ADDED', 'PASSKEY_REMOVED', '2FA_RESET_BY_ADMIN', 'ROLE_CHANGED'],
};
export const getSecurite = handle(async (req, res) => {
  const { p, limite, offset } = page(req);
  const where = { action: TYPES[req.query.type] || ACTIONS_SECURITE };
  if (req.query.q) {
    const q = `%${String(req.query.q).slice(0, 100)}%`;
    where[Op.or] = [{ userName: { [Op.iLike]: q } }, { userEmail: { [Op.iLike]: q } }, { ipAddress: { [Op.iLike]: q } }];
  }
  const per = periode(req); if (per) where.createdAt = per;
  const { rows, count } = await AuditLog.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: limite, offset });
  res.json({
    success: true, total: count, page: p, pages: Math.ceil(count / limite),
    lignes: rows.map((r) => ({
      id: r.id, action: r.action, date: r.createdAt, utilisateur: r.userName || r.userEmail || null,
      ip: r.ipAddress, appareil: (() => { const d = describeDevice(r.userAgent); return [d.browser, d.os].filter(Boolean).join(' · ') || null; })(), details: r.details,
    })),
  });
});
