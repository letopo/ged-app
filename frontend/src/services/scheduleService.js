// frontend/src/services/scheduleService.js

import api from './api';

/**
 * Service pour gérer les plannings
 */
const scheduleService = {
  // ==================== SCHEDULES ====================
  
  /**
   * Récupérer tous les plannings avec filtres optionnels
   */
  getSchedules: async (filters = {}) => {
    const params = new URLSearchParams();
    
    if (filters.scheduleType) params.append('scheduleType', filters.scheduleType);
    if (filters.month) params.append('month', filters.month);
    if (filters.year) params.append('year', filters.year);
    if (filters.status) params.append('status', filters.status);
    if (filters.departmentId) params.append('departmentId', filters.departmentId);
    
    const response = await api.get(`/schedules?${params.toString()}`);
    return response.data;
  },
  
  /**
   * Récupérer un planning par ID avec toutes ses affectations
   */
  getScheduleById: async (id) => {
    const response = await api.get(`/schedules/${id}`);
    return response.data;
  },
  
  /**
   * Créer un nouveau planning
   */
  createSchedule: async (scheduleData) => {
    const response = await api.post('/schedules', scheduleData);
    return response.data;
  },
  
  /**
   * Ajouter/Mettre à jour des affectations en masse
   */
  bulkUpsertAssignments: async (scheduleId, assignments) => {
    const response = await api.post(`/schedules/${scheduleId}/assignments`, {
      assignments
    });
    return response.data;
  },
  
   updateScheduleAssignments: async (scheduleId, assignments) => {
    // On réutilise la même logique que bulkUpsertAssignments
    const response = await api.post(`/schedules/${scheduleId}/assignments`, {
      assignments
    });
    return response.data;
  },

  /**
   * Soumettre un planning pour validation
   */
  submitForValidation: async (scheduleId) => {
    const response = await api.post(`/schedules/${scheduleId}/submit`);
    return response.data;
  },

  /** Planning soumis que personne n'a signé (ou refusé) : peut-on le reprendre pour le corriger ? */
  peutReprendre: (schedule) => schedule?.status === 'rejected'
    || (!!schedule?.status?.startsWith('pending_') && !(schedule.validations || []).some((v) => v.status === 'approved')),

  /** Demande confirmation puis remet le planning en brouillon ; false si la personne renonce. */
  reprendre: async (schedule) => {
    if (!window.confirm(`Reprendre « ${schedule.title} » pour le modifier ?\n\nLe PDF déjà envoyé sera retiré : après la correction, il faudra soumettre de nouveau le planning.`)) return false;
    await api.post(`/schedules/${schedule.id}/reprendre`);
    return true;
  },
  
  /**
   * Valider ou rejeter un planning
   */
  validateSchedule: async (scheduleId, action, comments = '', rejectionReason = '') => {
    const response = await api.post(`/schedules/${scheduleId}/validate`, {
      action, // 'approve' | 'reject'
      comments,
      rejectionReason
    });
    return response.data;
  },
  
  /**
   * Récupérer l'historique des modifications
   */
  getScheduleChangesLog: async (scheduleId) => {
    const response = await api.get(`/schedules/${scheduleId}/changes-log`);
    return response.data;
  },
  
  /**
   * Supprimer un planning
   */
  deleteSchedule: async (scheduleId) => {
    const response = await api.delete(`/schedules/${scheduleId}`);
    return response.data;
  },
  
  // ==================== DEPARTMENTS ====================
  
  /**
   * Récupérer tous les départements
   */
  getDepartments: async (filters = {}) => {
    const params = new URLSearchParams();
    
    if (filters.type) params.append('type', filters.type);
    if (filters.isActive !== undefined) params.append('isActive', filters.isActive);
    
    const response = await api.get(`/departments?${params.toString()}`);
    return response.data;
  },
  
  /**
   * Récupérer un département par ID
   */
  getDepartmentById: async (id) => {
    const response = await api.get(`/departments/${id}`);
    return response.data;
  },
  
  /**
   * Créer un nouveau département
   */
  createDepartment: async (departmentData) => {
    const response = await api.post('/departments', departmentData);
    return response.data;
  },
  
  /**
   * Mettre à jour un département
   */
  updateDepartment: async (id, departmentData) => {
    const response = await api.put(`/departments/${id}`, departmentData);
    return response.data;
  },
  
  // ==================== SHIFT TYPES ====================
  
  /**
   * Récupérer tous les types de shifts
   */
  getShiftTypes: async (filters = {}) => {
    const params = new URLSearchParams();
    
    if (filters.isActive !== undefined) params.append('isActive', filters.isActive);
    if (filters.isWorkDay !== undefined) params.append('isWorkDay', filters.isWorkDay);
    
    const response = await api.get(`/shift-types?${params.toString()}`);
    return response.data;
  },
  
  /**
   * Récupérer un type de shift par ID
   */
  getShiftTypeById: async (id) => {
    const response = await api.get(`/shift-types/${id}`);
    return response.data;
  },
  
  /**
   * Créer un nouveau type de shift
   */
  createShiftType: async (shiftTypeData) => {
    const response = await api.post('/shift-types', shiftTypeData);
    return response.data;
  },
  
  /**
   * Mettre à jour un type de shift
   */
  updateShiftType: async (id, shiftTypeData) => {
    const response = await api.put(`/shift-types/${id}`, shiftTypeData);
    return response.data;
  },
  
  // ==================== HELPERS ====================
  
  // Types proposés à la création : l'administration n'a pas de programme (son
  // libellé reste connu pour afficher un éventuel ancien planning)
  getTypesACreer: () => Object.entries(scheduleService.getScheduleTypeLabels()).filter(([type]) => type !== 'administrative'),

  /**
   * Obtenir les labels des types de plannings
   */
  getScheduleTypeLabels: () => ({
    'administrative': 'Personnel Administratif',
    'paramedical_services': 'Paramédical - Services Hospitaliers',
    'paramedical_pharmacy': 'Paramédical - Services & Pharmacie',
    'majors': 'Programme des majors',
    'biomed_radio': 'Biomédical et Radiologie',
    'laboratory': 'Laboratoire',
    'medical_duties': 'Médecins - Astreintes et Consultations',
    'hospital_services_agents': 'Agents Services Hospitaliers',
    'general_services': 'Personnel Moyens Généraux',
    'emergency_reinforcement': 'Renforcement Opérationnel SAU',
    'weekend': 'Planning Weekend'
  }),
  
  /**
   * Obtenir les labels des statuts
   */
  getStatusLabels: () => ({
    'draft': 'Brouillon',
    'pending_dds': 'En attente DDS',
    'pending_medical': 'En attente Médecin Chef',
    'pending_dg': 'En attente DG',
    'pending_lab': 'En attente Coordonnateur des Laboratoires',
    'approved': 'Validé',
    'rejected': 'Rejeté',
    'archived': 'Archivé'
  }),
  
  /**
   * Obtenir la couleur du badge de statut
   */
  getStatusStyle: (status) => {
    const styles = {
      'draft':           { background: 'var(--surface-2)',    color: 'var(--fg-muted)'  },
      'pending_dds':     { background: 'var(--brand-soft)',   color: 'var(--brand)'     },
      'pending_medical': { background: 'rgba(139,92,246,0.12)', color: '#7c3aed'        },
      'pending_lab':     { background: 'var(--brand-soft)',   color: 'var(--brand)'     },
      'pending_dg':      { background: 'var(--warning-soft)', color: 'var(--warning)'   },
      'approved':        { background: 'var(--success-soft)', color: 'var(--success)'   },
      'rejected':        { background: 'var(--danger-soft)',  color: 'var(--danger)'    },
      'archived':        { background: 'var(--surface-2)',    color: 'var(--fg-subtle)' },
    };
    return styles[status] || { background: 'var(--surface-2)', color: 'var(--fg-muted)' };
  },
  
  /**
   * Générer les dates d'un mois
   */
  generateMonthDates: (year, month) => {
    const dates = [];
    const daysInMonth = new Date(year, month, 0).getDate();
    
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month - 1, day);
      dates.push({
        day,
        date: date.toISOString().split('T')[0],
        dayOfWeek: date.getDay(),
        dayName: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'][date.getDay()]
      });
    }
    
    return dates;
  },
  
  /**
   * Week-ends d'un mois : chaque samedi du mois et son dimanche (qui peut tomber
   * le mois suivant). Dates au format AAAA-MM-JJ, en heure locale.
   */
  weekendsOfMonth: (year, month) => {
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const out = [];
    const last = new Date(year, month, 0).getDate();
    for (let day = 1; day <= last; day++) {
      const sat = new Date(year, month - 1, day);
      if (sat.getDay() !== 6) continue;
      const sun = new Date(year, month - 1, day + 1);
      out.push({ startDate: ymd(sat), endDate: ymd(sun), label: scheduleService.formatWeekend(ymd(sat), ymd(sun)) });
    }
    return out;
  },

  /** « 21-22 novembre 2026 » ou « 31 octobre - 1er novembre 2026 » */
  formatWeekend: (startDate, endDate) => {
    const [y1, m1, d1] = startDate.split('-').map(Number);
    const [y2, m2, d2] = endDate.split('-').map(Number);
    const mois = (m) => scheduleService.getMonthName(m).toLowerCase();
    const jour = (d) => (d === 1 ? '1er' : String(d));
    if (m1 === m2 && y1 === y2) return `${jour(d1)}-${jour(d2)} ${mois(m1)} ${y1}`;
    return `${jour(d1)} ${mois(m1)}${y1 !== y2 ? ` ${y1}` : ''} - ${jour(d2)} ${mois(m2)} ${y2}`;
  },

  /** Planning du week-end limité à un week-end précis (samedi → dimanche) ? */
  isSingleWeekend: (schedule) => {
    if (schedule?.scheduleType !== 'weekend' || !schedule.startDate || !schedule.endDate) return false;
    const [y, m, d] = String(schedule.startDate).slice(0, 10).split('-').map(Number);
    const start = new Date(y, m - 1, d);
    const [y2, m2, d2] = String(schedule.endDate).slice(0, 10).split('-').map(Number);
    const days = Math.round((new Date(y2, m2 - 1, d2) - start) / 86400000);
    return start.getDay() === 6 && days >= 0 && days <= 1;
  },

  /**
   * Jours affichés par un planning (grille, aperçu, PDF). Planning du week-end :
   * seulement le samedi et le dimanche du week-end choisi, ou tous les samedis
   * et dimanches du mois pour les anciens plannings. Autres : tout le mois.
   * Même format que generateMonthDates (clé `date` des affectations).
   */
  generateScheduleDates: (schedule) => {
    if (!schedule) return [];
    if (schedule.scheduleType !== 'weekend') return scheduleService.generateMonthDates(schedule.year, schedule.month);
    if (scheduleService.isSingleWeekend(schedule)) {
      const [y, m, d] = String(schedule.startDate).slice(0, 10).split('-').map(Number);
      return [0, 1].map((k) => {
        const date = new Date(y, m - 1, d + k);
        return {
          day: date.getDate(),
          date: date.toISOString().split('T')[0],
          dayOfWeek: date.getDay(),
          dayName: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'][date.getDay()],
        };
      });
    }
    return scheduleService.generateMonthDates(schedule.year, schedule.month).filter((d) => d.dayOfWeek === 0 || d.dayOfWeek === 6);
  },

  /** Période lisible : « Week-end du 21-22 novembre 2026 » ou « Novembre 2026 » */
  getPeriodLabel: (schedule) => (scheduleService.isSingleWeekend(schedule)
    ? `Week-end du ${scheduleService.formatWeekend(String(schedule.startDate).slice(0, 10), String(schedule.endDate).slice(0, 10))}`
    : `${scheduleService.getMonthName(schedule.month)} ${schedule.year}`),

  /** Programme du week-end : enregistrer le tableau (brouillon uniquement) */
  saveProgramme: async (scheduleId, content) => {
    const response = await api.put(`/schedules/${scheduleId}/programme`, { content });
    return response.data;
  },

  /**
   * Programme du week-end : les 5 créneaux du modèle papier, à partir du samedi
   * (startDate) : vendredi nuit, samedi jour/nuit, dimanche jour/nuit.
   */
  programmeJours: (schedule) => {
    const [y, m, d] = String(schedule?.startDate || '').slice(0, 10).split('-').map(Number);
    if (!y) return { jours: [], du: '', au: '' };
    const fr = (k) => {
      const date = new Date(y, m - 1, d + k);
      return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
    };
    return {
      jours: [
        { nom: 'VENDREDI', date: fr(-1), creneaux: ['NUIT'] },
        { nom: 'SAMEDI', date: fr(0), creneaux: ['JOUR', 'NUIT'] },
        { nom: 'DIMANCHE', date: fr(1), creneaux: ['JOUR', 'NUIT'] },
      ],
      du: fr(-1),
      au: fr(1),
    };
  },

  /** Planning des médecins : enregistrer le tableau (brouillon uniquement) */
  saveTableauMedecins: async (scheduleId, tableau) => {
    const response = await api.put(`/schedules/${scheduleId}/tableau`, { tableau });
    return response.data;
  },

  /** Programme mensuel (majors) : enregistrer (brouillon uniquement) */
  saveMensuel: async (scheduleId, mensuel) => {
    const response = await api.put(`/schedules/${scheduleId}/mensuel`, { mensuel });
    return response.data;
  },

  /** Rotation du personnel paramédical : enregistrer (brouillon uniquement) */
  saveRotation: async (scheduleId, rotation) => {
    const response = await api.put(`/schedules/${scheduleId}/rotation`, { rotation });
    return response.data;
  },

  /** Jours du mois : { jour, lettre (D L M M J V S), weekEnd } (calendrier UTC, sans décalage) */
  joursDuMois: (annee, mois) => {
    const n = new Date(Date.UTC(annee, mois, 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => {
      const dow = new Date(Date.UTC(annee, mois - 1, i + 1)).getUTCDay();
      return { jour: i + 1, lettre: ['D', 'L', 'M', 'M', 'J', 'V', 'S'][dow], weekEnd: dow === 0 || dow === 6, dow };
    });
  },

  /** Périodes du mois (même règle que le serveur) : semaines lundi-vendredi, week-ends */
  periodesDuMois: (annee, mois) => {
    const out = [];
    for (const j of scheduleService.joursDuMois(annee, mois)) {
      const der = out[out.length - 1];
      if (!der || der.weekEnd !== j.weekEnd || (j.weekEnd && j.dow === 6)) out.push({ debut: j.jour, fin: j.jour, weekEnd: j.weekEnd });
      else der.fin = j.jour;
    }
    return out;
  },

  /**
   * Obtenir le nom du mois
   */
  getMonthName: (month) => {
    const months = [
      'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
      'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
    ];
    return months[month - 1];
  },

  /**
 * Supprimer un planning
 */
deleteSchedule: async (scheduleId) => {
  const response = await api.delete(`/schedules/${scheduleId}`);
  return response.data;
}

};

export default scheduleService;