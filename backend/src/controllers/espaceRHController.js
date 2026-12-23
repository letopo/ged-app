// backend/src/controllers/espaceRHController.js — Module RH : l'Espace RH (24/12/2026)
import { accesRH, donneesEspaceRH } from '../utils/espaceRH.js';

// @route GET /api/rh/espace — tableau de bord du RH (poste rh, saisie du personnel, admins)
export const getEspace = async (req, res) => {
  try {
    const droits = await accesRH(req.user);
    if (!droits.acces) return res.status(403).json({ success: false, message: 'Espace réservé au RH, à la saisie du personnel et aux administrateurs.' });
    res.json({ success: true, ...(await donneesEspaceRH(req.tenantId, req.user, droits)) });
  } catch (err) {
    console.error('[Espace RH]', err.message);
    res.status(500).json({ success: false, message: 'Impossible de charger l’Espace RH.' });
  }
};
