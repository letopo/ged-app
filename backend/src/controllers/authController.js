// backend/src/controllers/authController.js
import jwt from 'jsonwebtoken';
import { noterSecurite, identifiantMasque } from '../utils/journalSysteme.js';
import { canAccessSageBl } from './sageBlController.js';
import { Op } from 'sequelize';
import User from '../models/User.js';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import { fleetModuleFlags } from './vehicleController.js';

// Accès au module Parc véhicules (menu) : jamais bloquant pour la connexion
const fleetFlagsSafe = (user) => fleetModuleFlags(user).catch(() => ({ hasModule: false }));
// État de la caisse pharmacie : personnel de la pharmacie, caissières, comptables…
const canSeeCaisseSafe = async (user, tenantId) => {
  const { canAccessCaissePharmacie } = await import('./caissePharmacieController.js');
  return canAccessCaissePharmacie(user, tenantId).catch(() => false);
};
import { getTenantSettings } from '../utils/tenantSettings.js';
import { getActiveModuleKeys } from '../utils/tenantModules.js';
// Modules actifs du tenant (menus) ; illisibles → null : le menu reste tel quel,
// le serveur continue de couper les routes (middleware/requireModule.js)
const modulesSafe = (tenantId) => getActiveModuleKeys(tenantId).catch(() => null);
// Suivi des commandes fournisseurs : accès + services visibles (menu)
const commandesSafe = async (user) => {
  try {
    const { droitsCommandes } = await import('../utils/commandesFournisseurs.js');
    const d = await droitsCommandes(user);
    return { acces: d.acces, lectureTout: d.lectureTout };
  } catch { return { acces: false }; }
};
import { sendEmailOtp, EmailOtpError, maskEmail } from '../utils/emailOtp.js';
import { signSessionToken, revokeSessions, recordDeviceSession, revokeDeviceSession } from '../utils/sessionTokens.js';
import { describeDevice } from '../utils/deviceLabel.js';
import UserSession from '../models/UserSession.js';
import { setFileCookie } from '../utils/fileAccess.js';

// Durée de session réglée par tenant (Paramètres › Délais et session) : 7 j par
// défaut, 30 j avec « Rester connecté sur cet appareil » (sauf option désactivée).
// Chaque connexion (req) devient un appareil connecté ; `sid` : nouveau jeton
// pour un appareil déjà connu (changement de mot de passe…).
export const generateToken = async (user, { remember = false, req, sid } = {}) => {
  const { sessionMaxDays, rememberMeDays } = await getTenantSettings(user.tenantId);
  const rem = remember === true && rememberMeDays > 0;
  const days = rem ? rememberMeDays : sessionMaxDays;
  const deviceSid = await recordDeviceSession(user, { req, sid, remember: rem, days });
  return signSessionToken(user, `${days}d`, { remember: rem, sid: deviceSid });
};

export const register = async (req, res, next) => {
  try {
    const { email, password, firstName, lastName, username } = req.body;

    if (!email || !password || !username) {
      return res.status(400).json({ success: false, error: 'Email, mot de passe et nom d\'utilisateur sont requis' });
    }

    const existingUser = await User.findOne({
      where: {
        [Op.or]: [
          { email:    { [Op.iLike]: email    } },
          { username: { [Op.iLike]: username } },
        ]
      }
    });
    if (existingUser) {
      return res.status(409).json({ success: false, error: 'Email ou nom d\'utilisateur déjà utilisé.' });
    }

    // Le hachage est maintenant géré par le hook du modèle User.js.
    // Il suffit de passer le mot de passe en clair.
    // Le rôle est toujours 'user' : seul un admin peut attribuer un rôle via POST /api/users.
    const user = await User.create({
      email, password, firstName, lastName, username, role: 'user'
    });
    
    const token = await generateToken(user, { req });
    const userResult = user.toJSON();
    delete userResult.password;

    res.status(201).json({ success: true, message: 'Compte créé avec succès', token, user: userResult });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const remember = req.body.remember === true;

    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Identifiant et mot de passe requis' });
    }

    const user = await User.scope('withPassword').findOne({
      where: {
        tenantId: req.tenantId,
        [Op.or]: [
          { email:    { [Op.iLike]: username } },
          { username: { [Op.iLike]: username } },
        ]
      }
    });

    // Utilisation de la méthode comparePassword() du modèle
    if (!user || !(await user.comparePassword(password))) {
      // Journal système : compte visé (s'il existe), sinon l'identifiant masqué
      noterSecurite(req, 'LOGIN_FAILED', user
        ? { user, details: { motif: 'mot de passe incorrect' } }
        : { details: { motif: 'identifiant inconnu', identifiant: identifiantMasque(username) } });
      return res.status(401).json({ success: false, error: 'Identifiants invalides' });
    }

    if (!user.isActive) {
      noterSecurite(req, 'LOGIN_BLOCKED', { user, details: { motif: 'compte désactivé' } });
      return res.status(403).json({ success: false, error: 'Ce compte a été désactivé' });
    }

    // ── 2FA : si activée, émettre un token temporaire (5 min) ────────────────
    if (user.totpEnabled || user.emailOtpEnabled) {
      let maskedEmail;
      let notice;
      if (user.emailOtpEnabled) {
        // Code envoyé par e-mail. Envoi trop rapproché (nouvelle tentative de
        // connexion) : le code déjà envoyé reste valable, on le réutilise.
        const withOtp = await User.unscoped().findByPk(user.id);
        try {
          maskedEmail = await sendEmailOtp(withOtp, 'login');
        } catch (e) {
          if (!(e instanceof EmailOtpError)) throw e;
          if (e.status !== 429) return res.status(e.status).json({ success: false, error: e.message });
          maskedEmail = maskEmail(user.email);
          notice = 'Un code vous a été envoyé il y a moins d’une minute : utilisez-le.';
        }
      }
      const tempToken = jwt.sign(
        { id: user.id, type: '2fa_pending', ...(remember ? { rem: true } : {}) },
        process.env.JWT_SECRET,
        { expiresIn: user.emailOtpEnabled ? '10m' : '5m' }
      );
      return res.json({
        success: true,
        requires2FA: true,
        method: user.emailOtpEnabled ? 'email' : 'totp',
        maskedEmail,
        notice,
        tempToken,
        message: 'Code 2FA requis'
      });
    }

    await completeLogin(req, res, user, { remember });
  } catch (error) {
    next(error);
  }
};

/**
 * Fin d'une connexion réussie (mot de passe, ou empreinte / Face ID / code PIN
 * de l'appareil) : session, cookie des fichiers, profil, journal d'audit.
 */
export async function completeLogin(req, res, user, { remember = false, method = 'password' } = {}) {
  await user.update({ lastLogin: new Date() });
  const token = await generateToken(user, { remember, req });
  setFileCookie(req, res, token, jwt.decode(token));
  const userResult = user.toJSON();
  delete userResult.password;
  delete userResult.totpSecret;
  delete userResult.emailOtpHash;
  delete userResult.tokenVersion;
  userResult.postes = await getUserPosteCodes(user.id);
  userResult.canSeeSageBl = await canAccessSageBl(userResult, req.tenantId);
  userResult.canSeeCaissePharmacie = await canSeeCaisseSafe(userResult, req.tenantId);
  userResult.fleet = await fleetFlagsSafe(user);
  userResult.modules = await modulesSafe(req.tenantId);
  userResult.commandes = await commandesSafe(userResult);

  // Audit login
  const { AuditLog } = await import('../models/index.js');
  AuditLog.log(req, 'LOGIN', 'auth', user.id, { email: user.email, ...(method !== 'password' ? { method } : {}) });

  res.json({ success: true, message: 'Connexion réussie', token, user: userResult });
}

// ... gardez les autres fonctions (getProfile, updateProfile) telles quelles.
// Le reste du fichier est correct.

export const getProfile = async (req, res, next) => {
    try {
      const userObj = req.user?.toJSON ? req.user.toJSON() : { ...req.user };
      userObj.postes = await getUserPosteCodes(req.user.id); // ex: ['comptable']
      userObj.canSeeSageBl = await canAccessSageBl(userObj, req.tenantId);
      userObj.canSeeCaissePharmacie = await canSeeCaisseSafe(userObj, req.tenantId);
      userObj.fleet = await fleetFlagsSafe(req.user);
      userObj.modules = await modulesSafe(req.tenantId);
      userObj.commandes = await commandesSafe(userObj);
      res.json({ success: true, user: userObj });
    } catch (error) {
      next(error);
    }
};
  
// ── Nouveautés : notes déjà vues par l'utilisateur ────────────────────────────
// Lu depuis la base (et non le user en cache côté navigateur) pour qu'une note
// vue sur le PC ne réapparaisse pas sur le téléphone.
export const getReleaseNotesState = async (req, res, next) => {
    try {
        const user = await User.findByPk(req.user.id, { attributes: ['id', 'seenReleaseNotes', 'createdAt'] });
        if (!user) return res.status(404).json({ success: false, error: 'Utilisateur non trouvé' });
        res.json({ success: true, seen: user.seenReleaseNotes || [], createdAt: user.createdAt });
    } catch (error) {
        next(error);
    }
};

export const markReleaseNotesSeen = async (req, res, next) => {
    try {
        const ids = Array.isArray(req.body?.ids)
            ? req.body.ids.filter(id => typeof id === 'string' && id.length <= 100)
            : [];
        if (ids.length === 0) return res.status(400).json({ success: false, error: 'ids requis' });

        const user = await User.findByPk(req.user.id);
        if (!user) return res.status(404).json({ success: false, error: 'Utilisateur non trouvé' });

        const seen = Array.from(new Set([...(user.seenReleaseNotes || []), ...ids]));
        await user.update({ seenReleaseNotes: seen });
        res.json({ success: true, seen });
    } catch (error) {
        next(error);
    }
};

export const updateProfile = async (req, res, next) => {
    try {
        const { firstName, lastName, username, lang, currentPassword, newPassword } = req.body;

        // On doit récupérer l'utilisateur avec son mot de passe pour la comparaison
        const user = await User.scope('withPassword').findByPk(req.user.id);

        if (!user) {
            return res.status(404).json({ success: false, error: 'Utilisateur non trouvé' });
        }

        if (firstName !== undefined) user.firstName = firstName;
        if (lastName !== undefined) user.lastName = lastName;
        if (username !== undefined) user.username = username;
        if (lang !== undefined && ['fr', 'en', 'es', 'ar'].includes(lang)) user.lang = lang;
    
        // Changement de mot de passe
        if (newPassword) {
            if (!currentPassword) {
                return res.status(400).json({ success: false, error: 'Le mot de passe actuel est requis' });
            }
            if (!(await user.comparePassword(currentPassword))) {
                return res.status(401).json({ success: false, error: 'Mot de passe actuel incorrect' });
            }
            // Le hook `beforeSave` s'occupera de hacher le nouveau mot de passe
            user.password = newPassword;
            // Les autres sessions (autres appareils) sont révoquées ; un nouveau jeton est rendu
            await revokeSessions(user, { keepSid: req.session?.sid });
        }
    
        await user.save();
    
        const updatedUser = user.toJSON();
        delete updatedUser.password;
        delete updatedUser.tokenVersion;
    
        res.json({ success: true, message: 'Profil mis à jour', user: updatedUser, ...(newPassword ? { token: await generateToken(user, { remember: req.session?.rem === true, sid: req.session?.sid }) } : {}) });
    } catch (error) {
        next(error);
    }
};

// « Déconnecter mes autres appareils » : toutes les sessions du compte sont
// révoquées ; cet appareil reçoit un nouveau jeton (même durée qu'avant).
export const logoutOtherDevices = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.user.id);
    await revokeSessions(user, { keepSid: req.session?.sid });
    await user.save();
    const token = await generateToken(user, { remember: req.session?.rem === true, sid: req.session?.sid });
    setFileCookie(req, res, token, jwt.decode(token));
    const { AuditLog } = await import('../models/index.js');
    AuditLog.log(req, 'LOGOUT_OTHER_DEVICES', 'auth', user.id, {});
    res.json({ success: true, message: 'Vos autres appareils ont été déconnectés.', token });
  } catch (error) {
    next(error);
  }
};

// Appareils connectés du compte (Paramètres › Sécurité), le plus récent d'abord
export const listDeviceSessions = async (req, res, next) => {
  try {
    const rows = await UserSession.findAll({
      where: { userId: req.user.id, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
      order: [['lastSeenAt', 'DESC']],
    });
    const sessions = rows.map(r => ({
      id: r.id, ...describeDevice(r.userAgent), ip: r.ip, remember: r.remember,
      createdAt: r.createdAt, lastSeenAt: r.lastSeenAt, expiresAt: r.expiresAt,
      current: r.id === req.session?.sid,
    }));
    res.json({ success: true, sessions, currentKnown: Boolean(req.session?.sid) });
  } catch (error) {
    next(error);
  }
};

// Déconnecter un appareil (le sien uniquement)
export const revokeOneDeviceSession = async (req, res, next) => {
  try {
    const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id);
    if (!valid || !(await revokeDeviceSession(req.user.id, req.params.id))) {
      return res.status(404).json({ success: false, error: 'Appareil introuvable ou déjà déconnecté.' });
    }
    const { AuditLog } = await import('../models/index.js');
    AuditLog.log(req, 'LOGOUT_DEVICE', 'auth', req.user.id, { sessionId: req.params.id });
    res.json({ success: true, message: 'Appareil déconnecté.', current: req.params.id === req.session?.sid });
  } catch (error) {
    next(error);
  }
};

// Déconnexion : l'appareil quitte la liste (jeton facultatif, jamais d'erreur)
export const logout = async (req, res) => {
  res.clearCookie('ged_files', { path: '/api' });
  try {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded.sid && decoded.type === 'session') await revokeDeviceSession(decoded.id, decoded.sid);
    }
  } catch { /* jeton expiré ou invalide : rien à fermer */ }
  res.json({ success: true });
};
