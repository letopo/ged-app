// frontend/src/services/api.js - VERSION STRICTE COMPLÈTE + FIX

import axios from 'axios';
import { io } from 'socket.io-client';
import { handleUnauthorized, SESSION_RENEWED_EVENT } from '../utils/authSession';

// Détection Electron : utiliser l'URL configurée par l'utilisateur
const getApiBaseUrl = () => {
  if (window.electronAPI?.isElectron && window.electronAPI?.serverUrl) {
    return `${window.electronAPI.serverUrl}/api`
  }
  return import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
}

// Base URL pour les fichiers statiques (uploads, signatures…)
// En navigateur : '/api' (Nginx proxy)
// En Electron  : 'http://serverUrl/api' (URL absolue nécessaire depuis file://)
export const getFileBaseUrl = () => {
  if (window.electronAPI?.serverUrl) {
    return `${window.electronAPI.serverUrl}/api`
  }
  return import.meta.env.VITE_API_URL || ''
}

const api = axios.create({
  baseURL: getApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Session expirée ou jeton invalide : AuthContext déconnecte et renvoie au login.
// Mot de passe changé ou « Déconnecter mes autres appareils » : le serveur
// révoque les anciennes sessions et rend un nouveau jeton à cet appareil.
api.interceptors.response.use(
  (response) => {
    const token = response.data?.token;
    if (token && /\/reset-password$|\/auth\/profile$|\/auth\/logout-others$/.test(response.config?.url || '')) {
      try { localStorage.setItem('token', token); } catch { /* stockage indisponible */ }
      window.dispatchEvent(new CustomEvent(SESSION_RENEWED_EVENT, { detail: token }));
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 401) handleUnauthorized(error);
    return Promise.reject(error);
  }
);

// ============================================
// ✅ GESTION SOCKET.IO AVEC DÉTECTION DEV/PROD
// ============================================
let socket = null;

/**
 * Détermine l'URL Socket.IO selon l'environnement
 */
const getSocketUrl = () => {
  // Electron : utiliser l'URL serveur configurée
  if (window.electronAPI?.isElectron && window.electronAPI?.serverUrl) {
    return window.electronAPI.serverUrl
  }
  // En production (via Docker/Nginx), utiliser l'origine actuelle
  if (import.meta.env.PROD) {
    return window.location.origin;
  }
  // En développement
  return import.meta.env.VITE_SOCKET_URL || 'http://localhost:3000';
};

/**
 * Initialise la connexion Socket.IO
 */
export const initializeSocket = () => {
  const token = localStorage.getItem('token');
  
  if (!token) {
    console.warn('⚠️ Impossible d\'initialiser Socket.IO - Pas de token');
    return null;
  }

  if (socket && socket.connected) {
    console.log('✅ Socket.IO déjà connecté');
    return socket;
  }

  const socketUrl = getSocketUrl();
  
  console.log('🔌 Connexion Socket.IO vers:', socketUrl);
  console.log('🌍 Environnement:', import.meta.env.MODE);
  
  socket = io(socketUrl, {
    auth: {
      token: token
    },
    path: '/socket.io',
    transports: import.meta.env.PROD ? ['polling', 'websocket'] : ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: 5,
    upgrade: true,
    rememberUpgrade: true,
    // ✅ En dev, permettre les connexions cross-origin
    withCredentials: import.meta.env.DEV,
    // ✅ AJOUTER ces 3 lignes
    timeout: 10000,
    autoConnect: true,
    forceNew: false,
    timestampRequests: false
  });

  socket.on('connect', () => {
    console.log('✅ Socket.IO connecté:', socket.id);
    console.log('📡 Transport utilisé:', socket.io.engine.transport.name);
  });

  socket.on('disconnect', (reason) => {
    console.log('🔌 Socket.IO déconnecté:', reason);
  });

  socket.on('connect_error', (error) => {
  console.error('❌ Erreur connexion Socket.IO:', error.message);
  console.error('📍 URL tentée:', socketUrl);
  console.error('🔧 Transport actuel:', socket?.io?.engine?.transport?.name || 'aucun');
  console.error('📋 Transports disponibles:', socket.io.opts.transports);
  
  if (import.meta.env.PROD) {
    console.error('💡 Vérifiez que Nginx proxie correctement /socket.io/');
    console.error('💡 Tentative avec polling en fallback...');
  }
  });

  socket.io.engine.on('upgrade', (transport) => {
    console.log('⬆️ Upgrade vers:', transport.name);
  });
  socket.io.engine.on('upgradeError', (error) => {
  console.warn('⚠️ Échec upgrade WebSocket:', error.message);
  console.log('📡 Reste en polling (fonctionnel)');
});

  return socket;
};

/**
 * Déconnecte Socket.IO
 */
export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
    console.log('🔌 Socket.IO déconnecté manuellement');
  }
};

/**
 * Récupère l'instance Socket.IO
 */
export const getSocket = () => socket;

/**
 * Écoute les notifications de nouvelles tâches
 */
export const onNewTask = (callback) => {
  if (!socket) {
    console.warn('⚠️ Socket.IO non initialisé');
    return;
  }
  socket.on('task_assigned', callback);
};

/**
 * Écoute les mises à jour de tâches
 */
export const onTaskUpdate = (callback) => {
  if (!socket) {
    console.warn('⚠️ Socket.IO non initialisé');
    return;
  }
  socket.on('task_updated', callback);
};

/**
 * Arrête d'écouter les événements
 */
export const offSocketEvent = (eventName, callback) => {
  if (!socket) return;
  socket.off(eventName, callback);
};

/**
 * Écoute les changements de droits d'accès pour l'utilisateur courant
 */
export const onRightsChanged = (callback) => {
  if (!socket) return;
  socket.on('rights_changed', callback);
};

// ============================================
// API pour l'Authentification
// ============================================
// Nouveautés rédigées depuis l'application (page Nouveautés, admins)
export const releaseNotesAPI = {
  list:      () => api.get('/release-notes'),
  listAdmin: () => api.get('/release-notes/admin'),
  create:    (data) => api.post('/release-notes', data),
  update:    (id, data) => api.put(`/release-notes/${id}`, data),
  remove:    (id) => api.delete(`/release-notes/${id}`),
};

export const authAPI = {
  login: (credentials) => api.post('/auth/login', credentials),
  register: (userData) => api.post('/auth/register', userData),
  getProfile: () => api.get('/auth/profile'),
  updateProfile: (data) => api.put('/auth/profile', data),
  logoutOtherDevices: () => api.post('/auth/logout-others'),
  getDeviceSessions: () => api.get('/auth/sessions'),
  revokeDeviceSession: (id) => api.delete(`/auth/sessions/${id}`),
  // Connexion sans mot de passe (empreinte, Face ID, code PIN)
  passkeyLoginOptions: () => api.post('/auth/passkeys/login/options'),
  passkeyLoginVerify: (data) => api.post('/auth/passkeys/login/verify', data),
  getPasskeys: () => api.get('/auth/passkeys'),
  passkeyRegisterOptions: () => api.post('/auth/passkeys/register/options'),
  passkeyRegisterVerify: (data) => api.post('/auth/passkeys/register/verify', data),
  deletePasskey: (id) => api.delete(`/auth/passkeys/${id}`),
  getReleaseNotes: () => api.get('/auth/release-notes'),
  markReleaseNotesSeen: (ids) => api.post('/auth/release-notes/seen', { ids }),
};

// ============================================
// API pour les Documents
// ============================================
// Programme opératoire de la semaine (rempli par tous les services)
export const blocAPI = {
  me: () => api.get('/bloc/me'),
  week: (weekStart) => api.get(`/bloc/semaines/${weekStart}`),
  add: (weekStart, data) => api.post(`/bloc/semaines/${weekStart}/interventions`, data),
  update: (id, data) => api.put(`/bloc/interventions/${id}`, data),
  remove: (id) => api.delete(`/bloc/interventions/${id}`),
  setStatus: (weekStart, status, documentId) => api.post(`/bloc/semaines/${weekStart}/statut`, { status, documentId }),
  updateServices: (services) => api.put('/bloc/services', { services }),
};

// Parc véhicules (ambulances RO SAU)
export const vehiclesAPI = {
  me: () => api.get('/vehicles/me'),
  settings: () => api.get('/vehicles/settings'),
  updateSettings: (data) => api.put('/vehicles/settings', data),
  list: (params) => api.get('/vehicles', { params }),
  options: (type = 'ambulance') => api.get('/vehicles/options', { params: { type } }),
  myPending: () => api.get('/vehicles/my-pending'),
  byDocument: (documentId) => api.get(`/vehicles/by-document/${documentId}`),
  create: (data) => api.post('/vehicles', data),
  update: (id, data) => api.put(`/vehicles/${id}`, data),
  setStatus: (id, status, reason) => api.patch(`/vehicles/${id}/status`, { status, reason }),
  state: (id) => api.get(`/vehicles/${id}/state`),
  templates: () => api.get('/vehicles/templates'),
  updateTemplate: (id, data) => api.put(`/vehicles/templates/${id}`, data),
  uploadPhoto: (file) => { const fd = new FormData(); fd.append('file', file, file.name || 'photo.jpg'); return api.post('/vehicles/check-photos', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); },
  submitCheck: (id, data) => api.post(`/vehicles/${id}/checks`, data),
  missions: (params) => api.get('/vehicles/missions', { params }),
  check: (id) => api.get(`/vehicles/checks/${id}`),
  checkPdf: (id) => api.get(`/vehicles/checks/${id}/pdf`, { responseType: 'blob' }),
  cancelMission: (id) => api.post(`/vehicles/missions/${id}/cancel`),
  // Inventaire hebdomadaire des ambulances
  inventoryState: (id) => api.get(`/vehicles/${id}/inventory`),
  submitInventory: (id, data) => api.post(`/vehicles/${id}/inventory`, data),
  inventories: (week) => api.get('/vehicles/inventories', { params: week ? { week } : {} }),
  inventoryPdf: (iid) => api.get(`/vehicles/inventories/${iid}/pdf`, { responseType: 'blob' }),
  // Manques ouverts : À commander → Commandé → Réarmé
  // Prise de poste du matin (ambulances + oxygène)
  shiftState: () => api.get('/vehicles/shift'),
  // Oxygène : carte, consommation, commandes (Biomédical)
  oxygen: () => api.get('/vehicles/oxygen'),
  orderOxygen: (data) => api.post('/vehicles/oxygen/orders', data),
  receiveOxygen: (id, quantity) => api.post(`/vehicles/oxygen/orders/${id}/receive`, quantity === undefined ? {} : { quantity }),
  cancelOxygen: (id, reason) => api.post(`/vehicles/oxygen/orders/${id}/cancel`, { reason }),
  submitShift: (data) => api.post('/vehicles/shift', data),
  shiftPdf: (sid) => api.get(`/vehicles/shift/${sid}/pdf`, { responseType: 'blob' }),
  shortages: () => api.get('/vehicles/shortages'),
  orderShortages: (ids, note) => api.post('/vehicles/shortages/order', { ids, note }),
  setShortageStatus: (sid, status, note) => api.post(`/vehicles/shortages/${sid}/status`, { status, note }),
  restock: (vehicleId, lines) => api.post(`/vehicles/${vehicleId}/restock`, { lines }),
  // Étape 3 : suivi du parc
  overview: () => api.get('/vehicles/overview'),
  details: (id) => api.get(`/vehicles/${id}/details`),
  uploadAttachment: (file) => { const fd = new FormData(); fd.append('file', file, file.name || 'piece.jpg'); return api.post('/vehicles/attachments', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); },
  createDeadline: (id, data) => api.post(`/vehicles/${id}/deadlines`, data),
  updateDeadline: (id, did, data) => api.put(`/vehicles/${id}/deadlines/${did}`, data),
  deleteDeadline: (id, did) => api.delete(`/vehicles/${id}/deadlines/${did}`),
  completeDeadline: (id, did, data) => api.post(`/vehicles/${id}/deadlines/${did}/done`, data),
  addFuel: (id, data) => api.post(`/vehicles/${id}/fuel`, data),
  deleteFuel: (id, fid) => api.delete(`/vehicles/${id}/fuel/${fid}`),
  createMaintenance: (id, data) => api.post(`/vehicles/${id}/maintenances`, data),
  updateMaintenance: (id, mid, data) => api.put(`/vehicles/${id}/maintenances/${mid}`, data),
  deleteMaintenance: (id, mid) => api.delete(`/vehicles/${id}/maintenances/${mid}`),
};

export const documentsAPI = {
  // Bon de prise en charge du personnel (bon A5 dessiné par le serveur)
  createBonPriseEnCharge: (data) => api.post('/documents/bon-prise-en-charge', data),
  getAll: (params) => api.get('/documents', { params }),
  getById: (id) => api.get(`/documents/${id}`),
  getCategories: () => api.get('/documents/categories'),
  getSignataires: () => api.get('/documents/signataires'),
  getVisibilityContext: () => api.get('/documents/visibility-context'),
  upload: (formData, onUploadProgress) => api.post('/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress,
  }),
  // Ajoute les pages d'un autre document de la GED (avant / après)
  addPageFromDocument: (documentId, sourceDocumentId, position) => api.post(`/documents/${documentId}/add-page`, { sourceDocumentId, position }),
  addPage: (documentId, formData) => api.post(`/documents/${documentId}/add-page`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  delete: (documentId) => api.delete(`/documents/${documentId}`),
  // Pièce de caisse : peut-elle encore être corrigée (personne ne l'a validée) ?
  getPieceDeCaisseModification: (documentId) => api.get(`/documents/${documentId}/piece-de-caisse/modification`),
  modifierPieceDeCaisse: (documentId, formData) => api.put(`/documents/${documentId}/piece-de-caisse`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  updateMetadata: (documentId, data) => api.patch(`/documents/${documentId}/metadata`, data),
  getValidatedOrdreMission: () => api.get('/documents/ordres-mission/valides'),
  getValidatedForPC: () => api.get('/documents/valides-pour-pc'),
  getPieceDeCaisseHistory: (params = {}) => api.get('/documents/piece-de-caisse-history', { params }),
  getValidatedDemandesTravaux: () => api.get('/documents/demandes-travaux/valides'),
  getNextNumero: (category) => api.get(`/documents/next-numero?category=${encodeURIComponent(category)}`),
  getArchives: () => api.get('/documents/archives'),
  searchArchivesContent: (q) => api.get('/documents/archives/content-search', { params: { q } }),
  getRecentDecisions: (days = 7) => api.get('/documents/recent-decisions', { params: { days } }),
  // Transmission d'un document validé à d'autres utilisateurs
  getTransmissionRecipients: (q = '') => api.get('/documents/transmission-recipients', { params: { q } }),
  transmit: (id, data) => api.post(`/documents/${id}/transmit`, data),
  getReceived: () => api.get('/documents/transmissions/received'),
  markTransmissionRead: (tid) => api.post(`/documents/transmissions/${tid}/read`),
  getTransmissions: (id) => api.get(`/documents/${id}/transmissions`),
  getChain: (id) => api.get(`/documents/${id}/chain`),
  // Signature manuscrite (patient au guichet)
  signManually: (id, data) => api.post(`/documents/${id}/manual-signature`, data),
  getManualSignature: (id) => api.get(`/documents/${id}/manual-signature`),
  // Signature sur une tablette du guichet (lien / QR code, ou borne connectée)
  createSignatureRequest: (id, data) => api.post(`/documents/${id}/signature-requests`, data),
  getSignatureRequest: (token) => api.get(`/documents/signature-requests/${token}`),
  sendSignatureRequest: (token, kioskId) => api.post(`/documents/signature-requests/${token}/send`, { kioskId }),
  cancelSignatureRequest: (token) => api.delete(`/documents/signature-requests/${token}`),
  getSignatureKiosks: () => api.get('/documents/signature-kiosks'),
  archive: (id) => api.patch(`/documents/${id}/archive`),
  unarchive: (id) => api.patch(`/documents/${id}/unarchive`),
  // OnlyOffice
  getOnlyOfficeConfig: (documentId) => api.get(`/onlyoffice/config/${documentId}`),
};

// ============================================
// API pour les Listes (Services & Motifs)
// ============================================
export const listsAPI = {
  getServices: () => api.get('/lists/services'),
  getServicesWithMembers: () => api.get('/lists/services/with-members'),
  createService: (data) => api.post('/lists/services', data),
  updateService: (serviceId, data) => api.put(`/lists/services/${serviceId}`, data),
  deleteService: (serviceId) => api.delete(`/lists/services/${serviceId}`),
  
  getMotifs: (type) => api.get(`/lists/motifs?type=${type}`),
  createMotif: (data) => api.post('/lists/motifs', data),
  updateMotif: (motifId, data) => api.put(`/lists/motifs/${motifId}`, data),
  deleteMotif: (motifId) => api.delete(`/lists/motifs/${motifId}`),
};

// ============================================
// API pour les Services et Membres
// ============================================
export const servicesAPI = {
  getAll: () => api.get('/lists/services'),
  getServicesWithMembers: () => api.get('/lists/services/with-members'),
  getById: (serviceId) => api.get(`/lists/services/${serviceId}`),
  createService: (data) => api.post('/lists/services', data),
  updateService: (serviceId, data) => api.put(`/lists/services/${serviceId}`, data),
  deleteService: (serviceId) => api.delete(`/lists/services/${serviceId}`),
  
  getServiceMembers: (serviceId) => api.get(`/lists/services/${serviceId}/members`),
  addMember: (serviceId, data) => api.post(`/lists/services/${serviceId}/members`, data),
  updateMember: (serviceId, memberId, data) => api.put(`/lists/services/${serviceId}/members/${memberId}`, data),
  removeMember: (serviceId, memberId) => api.delete(`/lists/services/${serviceId}/members/${memberId}`),
  
  getChefDeService: (serviceId) => api.get(`/lists/services/${serviceId}/chef`),
};

// ============================================
// API pour les Utilisateurs
// ============================================
export const usersAPI = {
  getAll: () => api.get('/users'),
  getById: (userId) => api.get(`/users/${userId}`),
  getMyService: () => api.get('/users/me/service'),
  create: (userData) => api.post('/users', userData),
  update: (userId, data) => api.put(`/users/${userId}`, data),
  delete: (userId) => api.delete(`/users/${userId}`),
  resetPassword: (userId, newPassword) => api.post(`/users/${userId}/reset-password`, { newPassword }),
  reset2FA: (userId) => api.post(`/users/${userId}/reset-2fa`),
  uploadSignature: (userId, formData) => api.post(`/users/${userId}/signature`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  uploadStamp: (userId, formData) => api.post(`/users/${userId}/stamp`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  updateStampSize: (userId, data) => api.put(`/users/${userId}/stamp-size`, data),
  getProfile: () => api.get('/users/profile'),
  setAbsence: (userId, isAbsent) => api.put(`/users/${userId}/absence`, { isAbsent }),
};

// ============================================
// API pour le Workflow
// ============================================
export const workflowAPI = {
  create: (workflowData) => api.post('/workflows', workflowData),
  // Titres possibles des signataires (postes, sinon fonctions) : { [userId]: { name, options } }
  getSignerTitles: (userIds) => api.get('/workflows/signer-titles', { params: { ids: userIds.join(',') } }),
  getFlowStats: (params) => api.get('/workflows/flow-stats', { params }),
  submitWorkflow: (workflowData) => api.post('/workflows', workflowData),
  // Aperçu du circuit d'un ordre de mission (postes + titulaires + choix requis)
  getOrdreMissionPreview: (documentId) => api.get(`/workflows/document/${documentId}/ordre-mission-preview`),
  getPieceDeCaisseChainPreview: (documentId) => api.get(`/workflows/document/${documentId}/piece-de-caisse-preview`),
  getPosteChainPreview: (documentId) => api.get(`/workflows/document/${documentId}/poste-chain-preview`),
  
  // ✅ AJOUT IMPORTANT : La fonction qui manquait
  submitForValidation: (documentId, validatorIds) => api.post('/workflows', { documentId, validatorIds }),

  getMyTasks: (status = 'all', { page = 1, limit = 20 } = {}) =>
    api.get(`/workflows/my-tasks?status=${status}&page=${page}&limit=${limit}`),
  validateTask: (taskId, data) => api.put(`/workflows/${taskId}/validate`, data),
  getDocumentWorkflow: (documentId) => api.get(`/workflows/document/${documentId}`),
  getValidators: () => api.get('/workflows/validators'),
  bulkValidate: (data) => api.post('/workflows/bulk-validate', data),
  reassignTask: (taskId, newValidatorId) => api.put(`/workflows/${taskId}/reassign`, { newValidatorId }),
  prendreTache: (taskId) => api.post(`/workflows/${taskId}/prendre`),
  reprendreTache: (taskId) => api.post(`/workflows/${taskId}/reprise`),
  equipementsDT: () => api.get('/workflows/dt/equipements'),
  corrigerEquipementsDT: (documentId, body) => api.put(`/workflows/dt/${documentId}/equipements`, body),
  confirmationsDT: () => api.get('/workflows/dt/confirmations'),
  confirmerTravauxDT: (documentId, body) => api.post(`/workflows/dt/${documentId}/confirmation`, body),
  nouveauRapportDT: (documentId, body) => api.post(`/workflows/dt/${documentId}/rapport`, body),
  getComments: (documentId) => api.get(`/workflows/document/${documentId}/comments`),
  addComment: (documentId, text) => api.post(`/workflows/document/${documentId}/comments`, { text }),
  relancerValidation: (documentId, motif) => api.post(`/workflows/document/${documentId}/relancer`, { motif }),
};

// ============================================
// API pour les Notifications
// ============================================
export const notificationsAPI = {
  checkNewTasks: (timestamp) => api.get(`/notifications/new-tasks-check?since=${timestamp}`),
};

// ============================================
// API pour le Calendrier
// ============================================
export const calendarAPI = {
  getPermissions: (startDate, endDate) => {
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    return api.get(`/calendar/permissions?${params.toString()}`);
  },
};

// ============================================
// API pour les Employés (RH)
// ============================================
export const employeesAPI = {
  getAll: (params = {}) => api.get('/employees', { params }),
  getById: (employeeId) => api.get(`/employees/${employeeId}`),
  create: (employeeData) => api.post('/employees', employeeData),
  update: (employeeId, data) => api.put(`/employees/${employeeId}`, data),
  delete: (employeeId) => api.delete(`/employees/${employeeId}`),
  getByService: (serviceId) => api.get(`/employees/service/${serviceId}`),
  getMissionCandidates: (params = {}) => api.get('/employees/mission-candidates', { params }),
  getServicesWithEmployees: () => api.get('/employees/services/with-employees'),
  exportCSV: () => api.get('/employees/export/csv', {
    responseType: 'blob'
  }),
  importCSV: (formData) => api.post('/employees/import/csv', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
};

// ✅ API Jours fériés
export const holidaysAPI = {
  getHolidays: (year) => api.get('/holidays', { params: { year } }),
  checkHoliday: (date) => api.get('/holidays/check', { params: { date } })
};

// ============================================
// ✅ API pour les Tickets (Système de files d'attente)
// ============================================
export const ticketAPI = {
  createTicket: (data) => api.post('/tickets', data),
  getQueue: (queueType) => api.get(`/tickets/queue/${queueType}`),
  getQueuePositions: (queueType) => api.get(`/tickets/positions/${queueType}`),
  getStatistics: (params = {}) => api.get('/tickets/statistics', { params }),
  assignToPosition: (data) => api.post('/tickets/positions/assign', data),
  unassignFromPosition: (positionId) => api.post(`/tickets/positions/${positionId}/unassign`),
  callNextPatient: (data) => api.post('/tickets/call-next', data),
  startTreatment: (ticketId) => api.post(`/tickets/${ticketId}/start`),
  transferToCaisse: (ticketId, data) => api.post(`/tickets/${ticketId}/transfer-to-caisse`, data),
  completeTicket: (ticketId, data) => api.post(`/tickets/${ticketId}/complete`, data),
  cancelTicket: (ticketId, data) => api.post(`/tickets/${ticketId}/cancel`, data),
};

// ============================================
// ✅ FONCTIONS SOCKET.IO POUR TICKETS
// ============================================
export const joinQueue = (queueType) => {
  if (!socket) return;
  socket.emit('join_queue', queueType);
};
export const leaveQueue = (queueType) => {
  if (!socket) return;
  socket.emit('leave_queue', queueType);
};
export const joinPosition = (queueType, positionNumber) => {
  if (!socket) return;
  socket.emit('join_position', { queueType, positionNumber });
};
export const leavePosition = (queueType, positionNumber) => {
  if (!socket) return;
  socket.emit('leave_position', { queueType, positionNumber });
};
export const onTicketCreated = (callback) => {
  if (!socket) return;
  socket.on('ticket_created', callback);
};
export const onTicketCalled = (callback) => {
  if (!socket) return;
  socket.on('ticket_called', callback);
};
export const onTicketCompleted = (callback) => {
  if (!socket) return;
  socket.on('ticket_completed', callback);
};
export const onQueueUpdate = (callback) => {
  if (!socket) return;
  socket.on('queue_update', callback);
};
export const onPositionUpdate = (callback) => {
  if (!socket) return;
  socket.on('position_update', callback);
};

// ============================================
// API Trello (Suivi Technique)
// ============================================
export const trelloAPI = {
  getBoard: (serviceType) => api.get(`/trello/board/${serviceType}`),
  tableauDeBord: (serviceType, jours) => api.get(`/trello/tableau-de-bord/${serviceType}`, { params: { jours } }),
  reglerTableau: (serviceType, data) => api.put(`/trello/board/${serviceType}`, data),
  archives: (serviceType) => api.get(`/trello/board/${serviceType}/archives`),
  creerListe: (serviceType, name) => api.post(`/trello/board/${serviceType}/lists`, { name }),
  modifierListe: (listId, data) => api.put(`/trello/lists/${listId}`, data),
  trierListe: (listId, par) => api.put(`/trello/lists/${listId}/trier`, { par }),
  archiverCartes: (listId) => api.post(`/trello/lists/${listId}/archiver-cartes`),
  historique: (cardId) => api.get(`/trello/cards/${cardId}/activity`),
  createCard: (data) => api.post('/trello/cards', data),
  moveCard: (cardId, data) => api.put(`/trello/cards/${cardId}/move`, data),
  updateCard: (cardId, data) => api.put(`/trello/cards/${cardId}`, data),
  addComment: (cardId, data) => api.post(`/trello/cards/${cardId}/comments`, data),
  updateComment: (commentId, data) => api.put(`/trello/comments/${commentId}`, data),
  deleteComment: (commentId) => api.delete(`/trello/comments/${commentId}`),
  addAttachment: (cardId, formData) => api.post(`/trello/cards/${cardId}/attachments`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  syncLegacyDocs: () => api.post('/trello/sync'),
  deleteAttachment: (cardId, attachmentId) => api.delete(`/trello/cards/${cardId}/attachments/${attachmentId}`),
  getAssignees: (serviceType) => api.get(`/trello/assignees/${serviceType}`),
};

// ============================================
// API Factures (Module Invoice)
// ============================================
export const invoiceAPI = {
  getBoard: (startDate, endDate) => {
    let query = '/invoices/board';
    if (startDate && endDate) {
        query += `?startDate=${startDate}&endDate=${endDate}`;
    }
    return api.get(query);
},
  createFolder: (name, parentId) => api.post('/invoices/folders', { name, parentId }),
  updateFolder: (id, name) => api.put(`/invoices/folders/${id}`, { name }),
  deleteFolder: (id) => api.delete(`/invoices/folders/${id}`),
  moveDocument: (documentId, targetFolderId) => api.post('/invoices/move-document', { documentId, targetFolderId }),
};

// ============================================
// API pour les Demandes d'Achat
// ============================================
export const demandeAchatAPI = {
  create: (formData) => api.post('/demande-achat', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  getAll: (params) => api.get('/demande-achat', { params }),
  getById: (id) => api.get(`/demande-achat/${id}`),
  update: (id, formData) => api.put(`/demande-achat/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  updateStatus: (id, newStatus) => api.patch(`/demande-achat/${id}/status`, { newStatus }),
  delete: (id) => api.delete(`/demande-achat/${id}`),
};

// ============================================
// API pour le GMAO (Maintenance Préventive)
// ============================================
export const gmaoAPI = {
  // Équipements
  getEquipements: (params) => api.get('/gmao/equipements', { params }),
  createEquipement: (data) => api.post('/gmao/equipements', data),
  updateEquipement: (id, data) => api.put(`/gmao/equipements/${id}`, data),
  deleteEquipement: (id) => api.delete(`/gmao/equipements/${id}`),
  // Plans
  getPlans: (params) => api.get('/gmao/plans', { params }),
  createPlan: (data) => api.post('/gmao/plans', data),
  updatePlan: (id, data) => api.put(`/gmao/plans/${id}`, data),
  deletePlan: (id) => api.delete(`/gmao/plans/${id}`),
  // Calendar
  getCalendar: (year) => api.get(`/gmao/calendar/${year}`),
  // Stats
  getStats: () => api.get('/gmao/stats'),
  // Interventions
  getInterventions: (params) => api.get('/gmao/interventions', { params }),
  getTodayInterventions: () => api.get('/gmao/interventions/today'),
  createIntervention: (data) => api.post('/gmao/interventions', data),
  updateIntervention: (id, data) => api.put(`/gmao/interventions/${id}`, data),
  deleteIntervention: (id) => api.delete(`/gmao/interventions/${id}`),
  completeIntervention: (id, data) => api.patch(`/gmao/interventions/${id}/complete`, data),
  generatePreventiveInterventions: (data) => api.post('/gmao/interventions/generate', data),
  getAnalytics: () => api.get('/gmao/analytics'),
  getRapportEquipement: (equipementId) => api.get(`/gmao/rapport/${equipementId}`),
  // Phase 4 — Contrats
  getContrats: (params) => api.get('/gmao/contrats', { params }),
  createContrat: (data) => api.post('/gmao/contrats', data),
  updateContrat: (id, data) => api.put(`/gmao/contrats/${id}`, data),
  deleteContrat: (id) => api.delete(`/gmao/contrats/${id}`),
  // Phase 4 — Pièces
  getPieces: (params) => api.get('/gmao/pieces', { params }),
  createPiece: (data) => api.post('/gmao/pieces', data),
  updatePiece: (id, data) => api.put(`/gmao/pieces/${id}`, data),
  deletePiece: (id) => api.delete(`/gmao/pieces/${id}`),
  getMouvements: (params) => api.get('/gmao/pieces/mouvements', { params }),
  createMouvement: (data) => api.post('/gmao/pieces/mouvements', data),
  // Phase 4 — Acquisitions
  getAcquisitions: (params) => api.get('/gmao/acquisitions', { params }),
  createAcquisition: (data) => api.post('/gmao/acquisitions', data),
  updateAcquisition: (id, data) => api.put(`/gmao/acquisitions/${id}`, data),
  deleteAcquisition: (id) => api.delete(`/gmao/acquisitions/${id}`),
  // Phase 4 — Budget
  getBudget: (annee) => api.get('/gmao/budget', { params: { annee } }),
  createBudgetLigne: (data) => api.post('/gmao/budget/lignes', data),
  deleteBudgetLigne: (id) => api.delete(`/gmao/budget/lignes/${id}`),
  createBudgetDepense: (data) => api.post('/gmao/budget/depenses', data),
  deleteBudgetDepense: (id) => api.delete(`/gmao/budget/depenses/${id}`),
  migrateBudget: (data) => api.post('/gmao/budget/migrate', data),
};

// ============================================
// API pour les Permissions de Templates
// ============================================
export const templatePermissionsAPI = {
  getAll: () => api.get('/template-permissions'),
  getMyTemplates: () => api.get('/template-permissions/my-templates'),
  upsert: (data) => api.post('/template-permissions', data),
  update: (id, data) => api.put(`/template-permissions/${id}`, data),
  seed: () => api.post('/template-permissions/seed'),
  getUsers: () => api.get('/template-permissions/users'),
};

// ============================================
// API pour les Preferences de Notifications
// ============================================
export const notificationPrefsAPI = {
  get: () => api.get('/notification-preferences/me'),
  update: (data) => api.put('/notification-preferences/me', data),
};

// ============================================
// API pour le Journal d'audit
// ============================================
export const auditLogAPI = {
  getAll: (params) => api.get('/audit-logs', { params }),
};

// ============================================
// API pour les Statistiques avancées
// ============================================
export const statisticsAPI = {
  get: (params) => api.get('/documents/statistics', { params }),
};

// ============================================
// API pour le Branding du Tenant
// ============================================
export const tenantBrandingAPI = {
  get: () => api.get('/tenant/branding'),
  update: (data) => api.put('/tenant/branding', data),
  uploadLogo: (formData) => api.post('/tenant/branding/logo', formData),
};

// ============================================
// API pour les Modeles de Workflow
// ============================================
export const workflowTemplatesAPI = {
  getAll: () => api.get('/workflow-templates'),
  create: (data) => api.post('/workflow-templates', data),
  update: (id, data) => api.put(`/workflow-templates/${id}`, data),
  delete: (id) => api.delete(`/workflow-templates/${id}`),
  seed: () => api.post('/workflow-templates/seed'),
};

// ============================================
// ✅ API Form Builder
// ============================================
export const formsAPI = {
  getAll:      (params)      => api.get('/forms', { params }),
  getById:     (id)          => api.get(`/forms/${id}`),
  create:      (data)        => api.post('/forms', data),
  update:      (id, data)    => api.put(`/forms/${id}`, data),
  delete:      (id)          => api.delete(`/forms/${id}`),
  duplicate:   (id)          => api.post(`/forms/${id}/duplicate`),
  publish:     (id)          => api.patch(`/forms/${id}/publish`),
  unpublish:   (id)          => api.patch(`/forms/${id}/unpublish`),
  archive:     (id)          => api.patch(`/forms/${id}/archive`),
  getPermissions: (id)       => api.get(`/forms/${id}/permissions`),
  setPermissions: (id, perms)=> api.put(`/forms/${id}/permissions`, { permissions: perms }),
  getStats:    (id)          => api.get(`/forms/${id}/stats`),
  submitResponse:       (id, data)           => api.post(`/forms/${id}/responses`, { data }),
  getResponses:         (id, params)         => api.get(`/forms/${id}/responses`, { params }),
  getResponseById:      (id, rid)            => api.get(`/forms/${id}/responses/${rid}`),
  updateResponseStatus: (id, rid, status)    => api.patch(`/forms/${id}/responses/${rid}/status`, { status }),
  approveStep:          (id, rid, comment)   => api.post(`/forms/${id}/responses/${rid}/approve`, { comment }),
  rejectStep:           (id, rid, comment)   => api.post(`/forms/${id}/responses/${rid}/reject`, { comment }),
  getPendingApprovals:  ()                   => api.get('/forms/responses/pending'),
};

// Postes organisationnels assignables (comptable, DG, DDS…)
export const missionMealAPI = {
  get: () => api.get('/mission-meal-rates'),
  upsertRate: (data) => api.post('/mission-meal-rates/rates', data),
  deleteRate: (id) => api.delete(`/mission-meal-rates/rates/${id}`),
  updateThresholds: (data) => api.put('/mission-meal-rates/thresholds', data),
  calculate: (data) => api.post('/mission-meal-rates/calculate', data),
};

export const postesAPI = {
  getAll:              ()                          => api.get('/postes'),
  getOrdreMissionTypes:()                          => api.get('/postes/ordre-mission-types'),
  create:              (code, label, description)  => api.post('/postes', { code, label, description }),
  assignHolder:        (code, userId)              => api.post(`/postes/${code}/holders`, { userId }),
  removeHolder:        (code, userId)              => api.delete(`/postes/${code}/holders/${userId}`),
};

// Paramètres › Messagerie : tenant courant, ou un tenant précis pour le superadmin
const mailSettingsUrl = (tenantId) => (tenantId ? `/super-admin/tenants/${tenantId}/mail-settings` : '/mail-settings');
export const mailSettingsAPI = {
  get:  (tenantId)       => api.get(mailSettingsUrl(tenantId)),
  save: (data, tenantId) => api.put(mailSettingsUrl(tenantId), data),
  test: (data, tenantId) => api.post(`${mailSettingsUrl(tenantId)}/test`, data),
};

// Paramètres › IA · OCR ('ai') et › Intégrations ('sage') : tenant courant,
// ou un tenant précis pour le superadmin
const integrationUrl = (kind, tenantId) => (tenantId ? `/super-admin/tenants/${tenantId}/integrations/${kind}` : `/integrations/${kind}`);
export const integrationsAPI = {
  get:     (kind, tenantId)       => api.get(integrationUrl(kind, tenantId)),
  save:    (kind, data, tenantId) => api.put(integrationUrl(kind, tenantId), data),
  test:    (kind, data, tenantId) => api.post(`${integrationUrl(kind, tenantId)}/test`, data),
  preview: (data, tenantId)       => api.post(`${integrationUrl('sage', tenantId)}/preview`, data),
  facturePdf: (data)              => api.post('/integrations/sage/facture-pdf', data, { responseType: 'blob' }),
  sync:    (tenantId)             => api.post(`${integrationUrl('sage', tenantId)}/sync`),
};

// Paramètres › Modules : tenant courant, ou un tenant précis pour le superadmin
const modulesUrl = (tenantId) => (tenantId ? `/super-admin/tenants/${tenantId}/modules` : '/modules');
export const modulesAPI = {
  get: (tenantId)            => api.get(modulesUrl(tenantId)),
  set: (key, data, tenantId) => api.put(`${modulesUrl(tenantId)}/${key}`, data),
};

// Paramètres › Confidentialité (administrateurs)
export const categoryAccessAPI = {
  get:  ()      => api.get('/category-access-rules'),
  save: (rules) => api.put('/category-access-rules', { rules }),
};

// Paramètres › Délais et session (lecture : tout utilisateur connecté)
export const tenantSettingsAPI = {
  get:  ()     => api.get('/tenant-settings'),
  save: (data) => api.put('/tenant-settings', data),
};

// État du serveur (alerte sauvegarde : administrateurs ; panneau : superadministrateur)
export const systemAPI = {
  getBackupStatus: () => api.get('/system/backup-status'),
  getServerHealth: () => api.get('/system/server-health'),
  getBackupLog:    (day) => api.get(`/system/server-health/journal/${day}`),
  saveThresholds:  (data) => api.put('/system/server-health/seuils', data),
};

// Salle de contrôle (super-admin) : chiffres du tableau de bord 3D
export const salleControleAPI = {
  chiffres: () => api.get('/salle-controle/chiffres'),
};

// Journal système (super-admin) : erreurs du serveur et événements de sécurité
export const journalSystemeAPI = {
  resume:   () => api.get('/journal-systeme/resume'),
  erreurs:  (params) => api.get('/journal-systeme/erreurs', { params }),
  securite: (params) => api.get('/journal-systeme/securite', { params }),
};

// Module RH : Espace RH (tableau de bord du RH)
export const espaceRHAPI = {
  espace: () => api.get('/rh/espace'),
  personnel: (params) => api.get('/rh/personnel', { params }),
  fiche: (id) => api.get(`/rh/personnel/${id}`),
  modifier: (id, data) => api.put(`/rh/personnel/${id}`, data),
  absences: (params) => api.get('/rh/absences', { params }),
  compterJours: (du, au) => api.get('/rh/absences/jours', { params: { du, au } }),
  creerAbsence: (data) => api.post('/rh/absences', data),
  modifierAbsence: (id, data) => api.put(`/rh/absences/${id}`, data),
  supprimerAbsence: (id) => api.delete(`/rh/absences/${id}`),
  soldes: (params) => api.get('/rh/conges', { params }),
  regles: () => api.get('/rh/conges/regles'),
  modifierRegles: (data) => api.put('/rh/conges/regles', data),
  echeances: (params) => api.get('/rh/echeances', { params }),
  reglesEcheances: () => api.get('/rh/echeances/regles'),
  modifierReglesEcheances: (data) => api.put('/rh/echeances/regles', data),
  renouvelerContrat: (id, data) => api.post(`/rh/echeances/contrat/${id}`, data),
  decisionEssai: (id, data) => api.post(`/rh/echeances/essai/${id}`, data),
  envoyerRecap: () => api.post('/rh/echeances/recap'),
};

// Suivi des commandes fournisseurs (par service)
const CF = '/commandes-fournisseurs';
export const commandesAPI = {
  droits:        () => api.get(`${CF}/droits`),
  liste:         (serviceId, params) => api.get(`${CF}/services/${serviceId}/commandes`, { params }),
  detail:        (id) => api.get(`${CF}/commandes/${id}`),
  creer:         (serviceId, data) => api.post(`${CF}/services/${serviceId}/commandes`, data),
  modifier:      (id, data) => api.put(`${CF}/commandes/${id}`, data),
  supprimer:     (id) => api.delete(`${CF}/commandes/${id}`),
  ajouter:       (id, type, data) => api.post(`${CF}/commandes/${id}/${type}`, data),
  modifierElt:   (id, type, eltId, data) => api.put(`${CF}/commandes/${id}/${type}/${eltId}`, data),
  supprimerElt:  (id, type, eltId) => api.delete(`${CF}/commandes/${id}/${type}/${eltId}`),
  fournisseurs:  () => api.get(`${CF}/fournisseurs`),
  enregistrerFournisseur: (data) => (data.id ? api.put(`${CF}/fournisseurs/${data.id}`, data) : api.post(`${CF}/fournisseurs`, data)),
  acces:         () => api.get(`${CF}/acces`),
  setAcces:      (serviceId, data) => api.put(`${CF}/acces/${serviceId}`, data),
  verifierSageService:  (serviceId, reporter = false) => api.post(`${CF}/services/${serviceId}/sage/verifier`, { reporter }, { timeout: 180000 }),
  verifierSageCommande: (id) => api.post(`${CF}/commandes/${id}/sage/verifier`, {}, { timeout: 120000 }),
  chercherFournisseurSage: (q) => api.get(`${CF}/fournisseurs/sage`, { params: { q }, timeout: 60000 }),
  exporter:      (serviceId, params) => api.get(`${CF}/services/${serviceId}/export`, { params, responseType: 'blob', timeout: 120000 }),
  lierDocument:        (id, body) => api.post(`${CF}/commandes/${id}/documents`, body),
  retirerDocument:     (id, lienId) => api.delete(`${CF}/commandes/${id}/documents/${lienId}`),
  bonsCommande:        (serviceId) => api.get(`${CF}/services/${serviceId}/bons-commande`),
  reprendreBonsCommande: (serviceId, choix) => api.post(`${CF}/services/${serviceId}/bons-commande`, { choix }, { timeout: 120000 }),
  suggestionsDocuments: (id) => api.get(`${CF}/commandes/${id}/documents/suggestions`),
  importer:      (serviceId, fichier, apercu) => {
    const fd = new FormData(); fd.append('fichier', fichier);
    // Content-Type explicite : sinon l'en-tête JSON par défaut fait convertir le FormData en JSON (fichier perdu)
    return api.post(`${CF}/services/${serviceId}/import`, fd, { params: apercu ? { apercu: 1 } : {}, timeout: 120000, headers: { 'Content-Type': 'multipart/form-data' } });
  },
};

export default api;