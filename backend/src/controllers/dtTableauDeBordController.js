// Tableau de bord des demandes de travaux d'un service technique (25/12/2026)
import { calculerTableau, lignesTableau, peutVoirTableau, SERVICES_TECHNIQUES } from '../utils/dtTableauDeBord.js';

const PERIODES = { 30: 30, 90: 90, 365: 365 };

export const getTableauDeBordDT = async (req, res) => {
  try {
    const { serviceType } = req.params;
    if (!SERVICES_TECHNIQUES[serviceType]) return res.status(404).json({ success: false, message: 'Service inconnu.' });
    if (!(await peutVoirTableau(req.user, serviceType))) {
      return res.status(403).json({ success: false, message: 'Tableau de bord réservé au service et à la direction.' });
    }
    const jours = PERIODES[req.query.jours] || 30;
    const depuis = new Date(Date.now() - jours * 86400000);
    const tableau = calculerTableau(await lignesTableau(req.tenantId, serviceType), { depuis });
    res.json({ success: true, serviceType, jours, depuis, ...tableau });
  } catch (error) {
    console.error('❌ Tableau de bord DT :', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
};
