// backend/src/controllers/dossierPersonnelController.js — Module RH, étape 2 :
// la liste du personnel et la fiche de chaque agent (24/12/2026)
import { Op } from 'sequelize';
import { Employee, Service } from '../models/index.js';
import {
  droitsPersonnel, ficheVisible, changementsAutorises, noterHistorique, historique, documentsAgent,
  alertesAgent, duree, TYPES_AGENT, TYPES_CONTRAT, PIECES,
} from '../utils/dossierPersonnel.js';
import { absencesPeriode, soldesConges, anneeCourante, TYPES_ABSENCE } from '../utils/absences.js';
import { listeEcheances } from '../utils/echeances.js';

const erreur = (res, err, quoi) => {
  console.error(`[Dossier du personnel] ${quoi} :`, err.message);
  res.status(500).json({ success: false, message: `Impossible de ${quoi}.` });
};

// @route GET /api/rh/personnel — liste (RH, saisie du personnel, coordonnateur des soins)
export const listePersonnel = async (req, res) => {
  try {
    const droits = await droitsPersonnel(req.user);
    if (!droits.liste) return res.status(403).json({ success: false, message: 'Liste réservée au RH, à la saisie du personnel et au coordonnateur des soins.' });
    const { q, serviceId, type, inactifs } = req.query;
    const where = inactifs === '1' ? {} : { isActive: true };
    if (serviceId) where.serviceId = serviceId;
    if (type === 'non_renseigne') where.typeAgent = null;
    else if (type) where.typeAgent = type;
    if (q && String(q).trim()) {
      const like = `%${String(q).trim()}%`;
      where[Op.or] = [{ firstName: { [Op.iLike]: like } }, { lastName: { [Op.iLike]: like } }, { matricule: { [Op.iLike]: like } }, { fonction: { [Op.iLike]: like } }];
    }
    const rows = await Employee.findAll({
      where, include: [{ model: Service, as: 'service', attributes: ['id', 'name'] }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']], limit: 2000,
    });
    const agents = rows.map((r) => {
      const e = r.toJSON();
      const a = {
        id: e.id, nom: e.lastName, prenom: e.firstName, service: e.service?.name || null, serviceId: e.serviceId,
        fonction: e.fonction, typeAgent: e.typeAgent, categorie: e.categorie, isActive: e.isActive,
      };
      if (droits.fiche) a.matricule = e.matricule;
      if (droits.complet) {
        a.anciennete = duree(e.dateEntree);
        a.contratType = e.contratType;
        a.alertes = alertesAgent(e).filter((x) => x.niveau !== 'info').length;
      }
      return a;
    });
    const services = await Service.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']] });
    res.json({ success: true, droits, agents, services, types: TYPES_AGENT });
  } catch (err) { erreur(res, err, 'charger la liste du personnel'); }
};

// @route GET /api/rh/personnel/:id — fiche d'un agent (RH : tout ; saisie : identité et poste)
export const getFiche = async (req, res) => {
  try {
    const droits = await droitsPersonnel(req.user);
    if (!droits.fiche) return res.status(403).json({ success: false, message: 'Fiche réservée au RH et à la saisie du personnel.' });
    const employee = await Employee.findByPk(req.params.id, { include: [{ model: Service, as: 'service', attributes: ['id', 'name'] }] });
    if (!employee) return res.status(404).json({ success: false, message: 'Agent introuvable.' });
    const out = { success: true, droits, fiche: ficheVisible(employee, droits) };
    if (droits.complet) {
      const annee = anneeCourante();
      let solde;
      [out.documents, out.historique, solde, out.absences] = await Promise.all([
        documentsAgent(req.tenantId, employee), historique(req.tenantId, employee.id),
        soldesConges(req.tenantId, annee, { employeeId: employee.id }),
        absencesPeriode(req.tenantId, { du: `${annee - 1}-01-01`, au: `${annee + 1}-12-31`, employeeId: employee.id }),
      ]);
      out.conges = { annee, regles: solde.regles, solde: solde.agents[0] || null, types: TYPES_ABSENCE };
      const ech = await listeEcheances(req.tenantId, { horizon: 3650, employeeId: employee.id });
      out.echeances = { liste: ech.echeances, sansVisite: ech.sansVisite.length > 0, regles: ech.regles };
    }
    const services = await Service.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']] });
    out.references = { services, types: TYPES_AGENT, contrats: TYPES_CONTRAT, pieces: PIECES.map(({ code, libelle }) => ({ code, libelle })) };
    res.json(out);
  } catch (err) { erreur(res, err, 'charger la fiche'); }
};

// @route PUT /api/rh/personnel/:id — modifier les rubriques autorisées
export const modifierFiche = async (req, res) => {
  try {
    const droits = await droitsPersonnel(req.user);
    if (!droits.fiche) return res.status(403).json({ success: false, message: 'Modification réservée au RH et à la saisie du personnel.' });
    const employee = await Employee.findByPk(req.params.id);
    if (!employee) return res.status(404).json({ success: false, message: 'Agent introuvable.' });

    const { champs, dossier, modifies } = changementsAutorises(employee.toJSON(), req.body || {}, droits);
    if (!modifies.length) return res.json({ success: true, message: 'Aucun changement.', modifies });

    if (champs.firstName === null || champs.lastName === null) return res.status(400).json({ success: false, message: 'Le nom et le prénom sont obligatoires.' });
    if ('matricule' in champs) {
      if (!champs.matricule) return res.status(400).json({ success: false, message: 'Le matricule est obligatoire.' });
      const pris = await Employee.findOne({ where: { matricule: champs.matricule, id: { [Op.ne]: employee.id } } });
      if (pris) return res.status(409).json({ success: false, message: 'Ce matricule est déjà utilisé par un autre agent.' });
    }
    if ('serviceId' in champs) {
      if (!champs.serviceId || !(await Service.findByPk(champs.serviceId))) return res.status(400).json({ success: false, message: 'Service introuvable.' });
    }

    await employee.update({ ...champs, dossier });
    await noterHistorique({ tenantId: req.tenantId, employeeId: employee.id, userId: req.user.id, action: 'modification', details: { champs: modifies } });
    const fresh = await Employee.findByPk(employee.id, { include: [{ model: Service, as: 'service', attributes: ['id', 'name'] }] });
    res.json({ success: true, message: 'Fiche enregistrée.', modifies, fiche: ficheVisible(fresh, droits) });
  } catch (err) { erreur(res, err, 'enregistrer la fiche'); }
};
