// frontend/src/services/phpService.js - Module PHP

import api from './api';

// ============================================
// DONNÉES DE RÉFÉRENCE
// ============================================
export const phpReferenceAPI = {
  getInfirmeries: () => api.get('/php/reference/infirmeries'),
  getInfirmerieById: (id) => api.get(`/php/reference/infirmeries/${id}`),
  createInfirmerie: (data) => api.post('/php/reference/infirmeries', data),
  updateInfirmerie: (id, data) => api.put(`/php/reference/infirmeries/${id}`, data),

  getSecteurs: (params) => api.get('/php/reference/secteurs', { params }),
  createSecteur: (data) => api.post('/php/reference/secteurs', data),
  updateSecteur: (id, data) => api.put(`/php/reference/secteurs/${id}`, data),

  getServicesMedicaux: () => api.get('/php/reference/services-medicaux'),
};

// ============================================
// PATIENTS
// ============================================
export const phpPatientAPI = {
  getAll: (params) => api.get('/php/patients', { params }),
  getById: (id) => api.get(`/php/patients/${id}`),
  getHistorique: (id) => api.get(`/php/patients/${id}/historique`),
  searchByMatricule: (matricule) => api.get(`/php/patients/search/matricule/${matricule}`),
  create: (data) => api.post('/php/patients', data),
  update: (id, data) => api.put(`/php/patients/${id}`, data),
  delete: (id, mode = 'desactiver') => api.delete(`/php/patients/${id}?mode=${mode}`),
  genererBon: (id, data) => api.post(`/php/patients/${id}/bon`, data),
  // Comptes tiers Sage de l'agent (propositions par matricule + décisions)
  comptesSage: (id, refresh) => api.get(`/php/patients/${id}/comptes-sage`, { params: refresh ? { refresh: 1 } : {} }),
  decideComptesSage: (id, comptes, statut) => api.put(`/php/patients/${id}/comptes-sage`, { comptes, statut }),
  addCompteSage: (id, compte) => api.post(`/php/patients/${id}/comptes-sage`, { compte }),
  parcours: (id, months) => api.get(`/php/patients/${id}/parcours`, { params: { months } }),
  resetCompteSage: (id, compte) => api.delete(`/php/patients/${id}/comptes-sage/${encodeURIComponent(compte)}`),
  // Fiche(s) du DME liées : « c'est lui » / « ce n'est pas lui » / n° de dossier saisi
  liensDme: (id) => api.get(`/php/patients/${id}/dme`),
  decideLienDme: (id, body) => api.post(`/php/patients/${id}/dme`, body),
  resetLienDme: (id, dmePatientId) => api.delete(`/php/patients/${id}/dme/${dmePatientId}`),
  rechercheDme: (id) => api.get(`/php/patients/${id}/dme/recherche`),
  rapprochementDme: () => api.post('/php/patients/rapprochement-dme'),
  documentsDme: (id) => api.get(`/php/patients/${id}/documents-dme`),
  actualiserDocumentsDme: (id) => api.post(`/php/patients/${id}/documents-dme/actualiser`),
  documentDmePdf: (id, docId) => api.get(`/php/patients/${id}/documents-dme/${docId}/pdf`, { responseType: 'blob' }),
};

// ============================================
// CONSULTATIONS
// ============================================
export const phpConsultationAPI = {
  getAll: (params) => api.get('/php/consultations', { params }),
  create: (data) => api.post('/php/consultations', data),
  cloturer: (id, data) => api.put(`/php/consultations/${id}/cloturer`, data),
  // Suivi DME : étape + frise du jour des consultations affichées
  suiviDme: (date, ids) => api.get('/php/consultations/suivi-dme', { params: { date, ids: ids.join(',') } }),

  // Hospitalisations
  getHospitalisationsEnCours: () => api.get('/php/consultations/hospitalisations/en-cours'),
  cloturerHospitalisation: (id, data) => api.put(`/php/consultations/hospitalisations/${id}/cloturer`, data),

  // Repos
  getReposEnCours: () => api.get('/php/consultations/repos/en-cours'),
  prolongerRepos: (id, data) => api.put(`/php/consultations/repos/${id}/prolonger`, data),
  // Mise à jour avec le DME
  syncHospitalisationsDme: () => api.post('/php/consultations/hospitalisations/sync-dme'),
  cloturerHospitalisationsAnciennes: (joursMin = 30) => api.post('/php/consultations/hospitalisations/cloturer-anciennes', { joursMin }),
};

// ============================================
// STATISTIQUES
// ============================================
export const phpStatsAPI = {
  getDashboard: () => api.get('/php/stats/dashboard'),
  getStatsDuJour: () => api.get('/php/stats/jour'),
  getStatsMensuelles: (params) => api.get('/php/stats/mensuelles', { params }),
  getStatsTempsAttente: (params) => api.get('/php/stats/temps-attente', { params }),
  getRapportMensuel: (params) => api.get('/php/stats/rapport-mensuel', { params }),
  getRapportTrimestriel: (params) => api.get('/php/stats/rapport-trimestriel', { params }),
  getPathologies: (params) => api.get('/php/stats/pathologies', { params }),
  // Tableaux de l'Excel du Point Focal
  getTableauJour: (params) => api.get('/php/stats/tableau-jour', { params }),
  getIndicateurs: (params) => api.get('/php/stats/indicateurs', { params }),
  getActivite: (params) => api.get('/php/stats/activite', { params }),
  getIndicateursConfig: () => api.get('/php/stats/indicateurs/config'),
  saveIndicateursConfig: (data) => api.put('/php/stats/indicateurs/config', data),
};

// ============================================
// RENDEZ-VOUS
// ============================================
export const phpRendezVousAPI = {
  getAll: (params) => api.get('/php/rendez-vous', { params }),
  getToday: () => api.get('/php/rendez-vous/today'),
  // Rendez-vous lus dans le DME (patients inscrits en consultation PHP)
  getDme: (params) => api.get('/php/rendez-vous/dme', { params }),
  create: (data) => api.post('/php/rendez-vous', data),
  updateStatus: (id, data) => api.patch(`/php/rendez-vous/${id}/status`, data),
  delete: (id) => api.delete(`/php/rendez-vous/${id}`),
};

// ============================================
// FACTURES PRESTATAIRES (OCR / extraction IA)
// ============================================
export const phpFactureAPI = {
  getAll: () => api.get('/php/factures'),
  getById: (id) => api.get(`/php/factures/${id}`),
  // Import du scan + extraction IA en une fois (multipart).
  // Renvoie {documentId, fields, suggestedNumeroOrdre, dateReception, extractionError}
  extract: (file) => {
    const form = new FormData();
    form.append('file', file);
    return api.post('/php/factures/extract', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  reextract: (documentId) => api.post(`/php/factures/${documentId}/reextract`),
  create: (data) => api.post('/php/factures', data),
  update: (id, data) => api.put(`/php/factures/${id}`, data),
  delete: (id) => api.delete(`/php/factures/${id}`),
  exportCsvPath: '/php/factures/export.csv',
};

// ============================================
// FACTURES PATIENT PHP — import automatique depuis Sage (supervision)
// À ne pas confondre avec phpFactureAPI ci-dessus (factures FOURNISSEURS
// scannées par la secrétaire, module totalement différent).
// ============================================
export const sageFactureAPI = {
  list: (params) => api.get('/sage-factures', { params }),
  exportPaiement: (from, to) => api.get('/sage-factures/export-paiement', { params: { from, to }, responseType: 'blob' }),
};

// BL PHP en attente de facturation — lecture directe de Sage (backend sageBlController)
export const sageBlAPI = {
  summary: (refresh) => api.get('/sage-bl/summary', { params: refresh ? { refresh: 1 } : {} }),
  lines: (pieces) => api.get('/sage-bl/lines', { params: { pieces: pieces.join(',') } }),
  bpcFactures: (tiers, start, end) => api.get('/sage-bl/bpc-factures', { params: { tiers, start, end } }),
  controle: (days) => api.get('/sage-bl/controle', { params: { days } }),
  dme: (from, to) => api.get('/sage-bl/dme', { params: { from, to } }),
  // Ordonnances et bulletins signés du DME associés aux BL d'un patient
  documentsDme: (compte, nom, bls) => api.get('/sage-bl/documents-dme', { params: { compte, nom, bls: bls.map(b => [b.piece, b.date, b.service || ''].join('|')).join(';') } }),
  documentsDmePdf: (cles) => api.get('/sage-bl/documents-dme/pdf', { params: { docs: cles.join(',') }, responseType: 'blob' }),
  access: () => api.get('/sage-bl/access'),
  updateAccess: (postes) => api.put('/sage-bl/access', { postes }),
  factures: (from, to) => api.get('/sage-bl/factures', { params: { from, to } }),
  facturePdf: (piece) => api.get(`/sage-bl/factures/${encodeURIComponent(piece)}/pdf`, { responseType: 'blob' }),
  relevePdf: (date) => api.get(`/sage-bl/releve/${date}/pdf`, { responseType: 'blob' }),
  createReleve: (date, force) => api.post('/sage-bl/releve', { date, force }),
  // Facturation assistée d'un BPC
  preparations: (status) => api.get('/sage-bl/preparations', { params: { status } }),
  prepare: (data) => api.post('/sage-bl/preparations', data),
  checkPreparations: (ids) => api.post('/sage-bl/preparations/verifier', ids ? { ids } : {}),
  sendToSignature: (id, force) => api.post(`/sage-bl/preparations/${id}/signature`, { force }),
  cancelPreparation: (id, note) => api.post(`/sage-bl/preparations/${id}/annuler`, { note }),
};

// Import du classeur Excel du Point Focal (apply=false : simulation)
export const phpImportAPI = {
  importExcel: (file, apply = false) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post(`/php/import-excel${apply ? '?apply=1' : ''}`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 10 * 60 * 1000 });
  },
};

// ============================================
// REGISTRE DE PHARMACIE
// ============================================
export const phpPharmacieAPI = {
  getLignes: (params) => api.get('/php/pharmacie', { params }),
  getStats: (params) => api.get('/php/pharmacie/stats', { params }),
  getProduits: (q) => api.get('/php/pharmacie/produits', { params: { q } }),
  getConsultationsDuJour: (patientId, date) => api.get('/php/pharmacie/consultations', { params: { patientId, date } }),
  create: (data) => api.post('/php/pharmacie', data),
  update: (id, data) => api.put(`/php/pharmacie/${id}`, data),
  remove: (id) => api.delete(`/php/pharmacie/${id}`),
};

export default { phpReferenceAPI, phpPatientAPI, phpConsultationAPI, phpStatsAPI, phpRendezVousAPI, phpFactureAPI };

// État de la caisse de vente pharmacie (lecture Sage) — envoi en signature Caissière → Comptable
export const caissePharmacieAPI = {
  get: (from, to) => api.get('/caisse-pharmacie', { params: { from, to } }),
  pdf: (from, to) => api.get('/caisse-pharmacie/pdf', { params: { from, to }, responseType: 'blob' }),
  create: (data) => api.post('/caisse-pharmacie', data),
  // Caisse de permanence (séances jour / nuit)
  permanence: () => api.get('/caisse-pharmacie/permanence'),
  permanenceSeances: (from, to) => api.get('/caisse-pharmacie/permanence/seances', { params: { from, to } }),
  permanenceSeance: (id) => api.get(`/caisse-pharmacie/permanence/seances/${id}`),
  permanenceRecherche: (q) => api.get('/caisse-pharmacie/permanence/recherche', { params: { q } }),
  permanenceOuvrir: (data) => api.post('/caisse-pharmacie/permanence/seances', data),
  permanenceMouvement: (id, data) => api.post(`/caisse-pharmacie/permanence/seances/${id}/mouvements`, data),
  permanenceCloturer: (id, data) => api.post(`/caisse-pharmacie/permanence/seances/${id}/cloturer`, data),
  permanenceAnnuler: (id, motif) => api.post(`/caisse-pharmacie/permanence/mouvements/${id}/annuler`, { motif }),
  permanencePdf: (id) => api.get(`/caisse-pharmacie/permanence/seances/${id}/pdf`, { responseType: 'blob' }),
  permanenceSoumettre: (id, selections, extra = {}) => api.post(`/caisse-pharmacie/permanence/seances/${id}/soumettre`, { selections, ...extra }),
  permanenceGarder: (id, garder, motif) => api.post(`/caisse-pharmacie/permanence/seances/${id}/garder`, { garder, motif }),
  permanenceSupprimer: (id, motif) => api.delete(`/caisse-pharmacie/permanence/seances/${id}`, { data: { motif } }),
};

// Contrôle Sage : consultation Gescom + Compta (CCG, Contrôle interne)
export const controleSageAPI = {
  vue: (params) => api.get('/sage-controle/vue', { params, timeout: 120000 }),
  pieces: (params) => api.get('/sage-controle/pieces', { params, timeout: 60000 }),
  // Export Excel complet : toute la liste d'un coup (une année de BL PHP ≈ 15 s côté Sage)
  piecesTout: (params) => api.get('/sage-controle/pieces', { params: { ...params, tout: 1 }, timeout: 240000 }),
  piece: (sens, piece) => api.get(`/sage-controle/pieces/${sens}/${encodeURIComponent(piece)}`),
  ecritures: (code, params) => api.get(`/sage-controle/ecritures/${encodeURIComponent(code)}`, { params, timeout: 60000 }),
  aClasser: () => api.get('/sage-controle/a-classer', { timeout: 60000 }),
  saveComptes: (comptes) => api.put('/sage-controle/comptes', { comptes }),
};

// Suivi des pièces de caisse GED ↔ journal de caisse Sage (09/12/2026)
export const suiviPiecesCaisseAPI = {
  get: (params) => api.get('/sage-pieces-caisse', { params, timeout: 60000 }),
  lier: (documentId, ecNo) => api.post(`/sage-pieces-caisse/${documentId}/lien`, { ecNo }),
  lierEnLot: (liens) => api.post('/sage-pieces-caisse/liens', { liens }, { timeout: 60000 }),
  delier: (documentId) => api.delete(`/sage-pieces-caisse/${documentId}/lien`),
  fiche: (documentId) => api.get(`/sage-pieces-caisse/${documentId}`),
  pdf: (documentId) => api.get(`/sage-pieces-caisse/${documentId}/pdf`, { responseType: 'blob' }),
  ficheSage: (ecNo) => api.get(`/sage-pieces-caisse/sage/${ecNo}`, { timeout: 60000 }),
};

// Brouillard de caisse mensuel (15/12/2026)
export const brouillardCaisseAPI = {
  get: (annee, mois, { sage = false } = {}) => api.get('/brouillard-caisse', { params: { annee, mois, ...(sage ? { sage: 1 } : {}) }, timeout: 60000 }),
  liste: () => api.get('/brouillard-caisse/liste'),
  creer: (body) => api.post('/brouillard-caisse', body, { timeout: 60000 }),
  maj: (id, body) => api.put(`/brouillard-caisse/${id}`, body),
  ajouterLigne: (id, body) => api.post(`/brouillard-caisse/${id}/lignes`, body),
  modifierLigne: (ligneId, body) => api.put(`/brouillard-caisse/lignes/${ligneId}`, body),
  supprimerLigne: (ligneId) => api.delete(`/brouillard-caisse/lignes/${ligneId}`),
  piecesCaisse: (id, date) => api.get(`/brouillard-caisse/${id}/pieces-caisse`, { params: { date } }),
  actualiserSage: (id) => api.post(`/brouillard-caisse/${id}/sage`, {}, { timeout: 60000 }),
  pdf: (id) => api.get(`/brouillard-caisse/${id}/pdf`, { responseType: 'blob', timeout: 60000 }),
  circuit: (id) => api.get(`/brouillard-caisse/${id}/circuit`),
  jourPdf: (id, date, journal) => api.get(`/brouillard-caisse/${id}/jour/pdf`, { params: { date, journal }, responseType: 'blob', timeout: 60000 }),
  reglements: (id, date) => api.get(`/brouillard-caisse/${id}/reglements`, { params: date ? { date } : {}, timeout: 60000 }),
  soumettreJour: (id, body) => api.post(`/brouillard-caisse/${id}/jour/soumettre`, body, { timeout: 60000 }),
  soumettre: (id, body) => api.post(`/brouillard-caisse/${id}/soumettre`, body, { timeout: 60000 }),
  rouvrir: (id) => api.post(`/brouillard-caisse/${id}/rouvrir`),
  supprimer: (id) => api.delete(`/brouillard-caisse/${id}`),
  importer: (file, { appliquer = false, remplacer = false } = {}) => {
    const fd = new FormData();
    fd.append('file', file);
    // En-tête multipart obligatoire : l'instance api envoie du JSON par défaut
    return api.post('/brouillard-caisse/import', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: { ...(appliquer ? { appliquer: 1 } : {}), ...(remplacer ? { remplacer: 1 } : {}) }, timeout: 120000,
    });
  },
};

// Folio de caisse journalier de la caissière (→ signature DG → brouillard de la comptable)
// Finances › Ventes d'optique (lunettes) lues dans Sage
export const ventesOptiqueAPI = {
  etat: (du, au, refresh = false) => api.get('/ventes-optique', { params: { du, au, ...(refresh ? { refresh: 1 } : {}) } }),
  excel: (du, au) => api.get('/ventes-optique/excel', { params: { du, au }, responseType: 'blob', timeout: 180000 }),
};

export const caisseFolioAPI = {
  get: (date, { sage = false } = {}) => api.get('/caisse-folio', { params: { date, ...(sage ? { sage: 1 } : {}) } }),
  mois: (annee, mois) => api.get('/caisse-folio/mois', { params: { annee, mois } }),
  actualiserSage: (id) => api.post(`/caisse-folio/${id}/sage`),
  maj: (id, data) => api.put(`/caisse-folio/${id}`, data),
  ajouterLigne: (id, data) => api.post(`/caisse-folio/${id}/lignes`, data),
  modifierLigne: (ligneId, data) => api.put(`/caisse-folio/lignes/${ligneId}`, data),
  supprimerLigne: (ligneId) => api.delete(`/caisse-folio/lignes/${ligneId}`),
  piecesCaisse: (id) => api.get(`/caisse-folio/${id}/pieces-caisse`),
  pdf: (id) => api.get(`/caisse-folio/${id}/pdf`, { responseType: 'blob' }),
  relevePdf: (id) => api.get(`/caisse-folio/${id}/releve/pdf`, { responseType: 'blob' }),
  circuit: () => api.get('/caisse-folio/circuit'),
  soumettre: (id, data) => api.post(`/caisse-folio/${id}/soumettre`, data),
  rouvrir: (id) => api.post(`/caisse-folio/${id}/rouvrir`),
  supprimer: (id) => api.delete(`/caisse-folio/${id}`),
};


// Bons de commande fournisseurs préparés dans Sage → signature (12/11/2026)
// Demandes de remboursement des patients (factures négatives Sage → comptable)
export const remboursementsAPI = {
  factures: (q) => api.get('/remboursements/factures', { params: q ? { q } : {}, timeout: 60000 }),
  facture: (piece) => api.get(`/remboursements/factures/${encodeURIComponent(piece)}`),
  pdf: (piece, params) => api.get(`/remboursements/factures/${encodeURIComponent(piece)}/pdf`, { params, responseType: 'blob' }),
  envoyer: (piece, data) => api.post(`/remboursements/factures/${encodeURIComponent(piece)}`, data),
  demandes: () => api.get('/remboursements/demandes'),
};

export const bonsCommandeAPI = {
  list: (params) => api.get('/sage-bons-commande', { params }),
  get: (piece) => api.get(`/sage-bons-commande/${encodeURIComponent(piece)}`),
  pdf: (piece) => api.get(`/sage-bons-commande/${encodeURIComponent(piece)}/pdf`, { responseType: 'blob' }),
  send: (piece, data) => api.post(`/sage-bons-commande/${encodeURIComponent(piece)}`, data),
};
