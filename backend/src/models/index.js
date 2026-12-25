// backend/src/models/index.js - VERSION AVEC MODULE PHP

import sequelize from '../config/database.js';
import Tenant from './Tenant.js';

// Imports existants
import User from './User.js';
import Document from './Document.js';
import Workflow from './Workflow.js';
import Service from './Service.js';
import Motif from './Motif.js';
import ServiceMember from './ServiceMember.js';
import Employee from './Employee.js';
import PushSubscription from './PushSubscription.js';
import Ticket from './Ticket.js';
import QueuePosition from './QueuePosition.js';
import TicketHistory from './TicketHistory.js';
import Position from './Position.js';
import Department from './Department.js';
import ShiftType from './ShiftType.js';
import Schedule from './Schedule.js';
import ScheduleAssignment from './ScheduleAssignment.js';
import ScheduleValidation from './ScheduleValidation.js';
import ScheduleChangeLog from './ScheduleChangeLog.js';
import License from './License.js';
import InvoiceFolder from './InvoiceFolder.js'; // ✅ AJOUT IMPORT
import DemandeAchat from './DemandeAchat.js'; // ✅ NOUVEL IMPORT
import Equipement from './Equipement.js'; // ✅ GMAO
import { Vehicle, VehicleChecklistTemplate, VehicleMission, VehicleCheck, VehicleDeadline, VehicleFuelLog, VehicleMaintenance, VehicleInventory, VehicleShortage, VehicleShiftCheck, VehicleOxygenOrder } from './ParcVehicules.js'; // Parc véhicules
import PlanMaintenance from './PlanMaintenance.js'; // ✅ GMAO
import Intervention from './Intervention.js'; // ✅ GMAO Phase 2
import Contrat from './Contrat.js'; // ✅ GMAO Phase 4
import PieceRechange from './PieceRechange.js'; // ✅ GMAO Phase 4
import MouvementPiece from './MouvementPiece.js'; // ✅ GMAO Phase 4
import DemandeAcquisition from './DemandeAcquisition.js'; // ✅ GMAO Phase 4
import BudgetLigne from './BudgetLigne.js'; // ✅ GMAO Phase 4
import BudgetDepense from './BudgetDepense.js'; // ✅ GMAO Phase 4

// ── Imports MODULE PHP ────────────────────────────────────────────────────────
import Infirmerie from './Infirmerie.js';
import Secteur from './Secteur.js';
import PatientPHP from './PatientPHP.js';
import PhpPatientCompteSage from './PhpPatientCompteSage.js';
import PhpPatientDme from './PhpPatientDme.js';
import PhpDmeDocument from './PhpDmeDocument.js';
import { CaisseSeance, CaisseMouvement } from './CaissePermanence.js';
import { BrouillardMois, BrouillardLigne, BrouillardJour, CaisseFolio, CaisseFolioLigne } from './BrouillardCaisse.js';
import BonPriseEnCharge from './BonPriseEnCharge.js';
import ConsultationPHP from './ConsultationPHP.js';
import HospitalisationPHP from './HospitalisationPHP.js';
import ReposPHP from './ReposPHP.js';
import PhpIndicateur from './PhpIndicateur.js';
import PharmacieLignePHP from './PharmacieLignePHP.js';
import OperationPHP from './OperationPHP.js';
import DecesTransfertPHP from './DecesTransfertPHP.js';
import RendezVousPHP from './RendezVousPHP.js';
import PhpFacture from './PhpFacture.js'; // ✅ Module factures PHP (secrétaire)
import SageFactureImport from './SageFactureImport.js'; // ✅ Import auto factures patient PHP depuis Sage
import SagePreparationFacture from './SagePreparationFacture.js'; // Facturation assistée d'un BPC
import ReleaseNote from './ReleaseNote.js'; // ✅ Nouveautés rédigées depuis l'application
import DocumentTransmission from './DocumentTransmission.js'; // ✅ Documents transmis à un utilisateur
import TenantMailSettings from './TenantMailSettings.js'; // ✅ Messagerie (SMTP) par tenant
import TenantSettings from './TenantSettings.js'; // ✅ Délais et session par tenant
import UserSession from './UserSession.js'; // Appareils connectés
import UserPasskey from './UserPasskey.js'; // Connexion sans mot de passe
import TenantIntegration from './TenantIntegration.js'; // ✅ Intégrations (IA, Sage) par tenant
import TenantModule from './TenantModule.js'; // Modules activables par tenant
import CategoryAccessRule from './CategoryAccessRule.js'; // ✅ Confidentialité par type de document
import ComptaDoc from './ComptaDoc.js';   // ✅ Module Comptabilité (pièces de caisse)
import BlocProgramme from './BlocProgramme.js';       // Programme opératoire de la semaine
import BlocIntervention from './BlocIntervention.js';

// Imports TRELLO
import TrelloBoard from './TrelloBoard.js';
import TrelloList from './TrelloList.js';
import TrelloCard from './TrelloCard.js';
import TrelloComment from './TrelloComment.js';
import TrelloAttachment from './TrelloAttachment.js';
import TrelloActivityLog from './TrelloActivityLog.js';
import TemplatePermission from './TemplatePermission.js';
import MissionMealRate from './MissionMealRate.js';
import MissionMealThreshold from './MissionMealThreshold.js';
// ── MODULE FORM BUILDER ───────────────────────────────────────────────────────
import Form from './Form.js';
import FormPermission from './FormPermission.js';
import FormResponse from './FormResponse.js';
import NotificationPreference from './NotificationPreference.js';
import AuditLog from './AuditLog.js';
import JournalSysteme from './JournalSysteme.js';
import WorkflowTemplate from './WorkflowTemplate.js';
import WorkflowComment from './WorkflowComment.js';
import Poste from './Poste.js';
import UserPoste from './UserPoste.js';
import OrdreMissionType from './OrdreMissionType.js';
import Conversation from './Conversation.js';
import ChatMessage from './ChatMessage.js';
import ChatMember from './ChatMember.js';

const db = {
  Tenant,
  Poste,
  UserPoste,
  OrdreMissionType,
  Conversation,
  ChatMessage,
  ChatMember,
  User,
  Document,
  Workflow,
  Service,
  Motif,
  ServiceMember,
  Employee,
  PushSubscription,
  Ticket,
  QueuePosition,
  TicketHistory,
  Position,
  Department,
  ShiftType,
  Schedule,
  ScheduleAssignment,
  ScheduleValidation,
  ScheduleChangeLog,
  License,
  InvoiceFolder, // ✅ AJOUT DANS L'OBJET DB
  // Modèles TRELLO
  TrelloBoard,
  TrelloList,
  TrelloCard,
  TrelloComment,
  TrelloAttachment,
  TrelloActivityLog,
  DemandeAchat, // ✅ AJOUT DANS L'OBJET DB
  Equipement, // ✅ GMAO
  Vehicle, VehicleChecklistTemplate, VehicleMission, VehicleCheck, VehicleDeadline, VehicleFuelLog, VehicleMaintenance, VehicleInventory, VehicleShortage, VehicleShiftCheck, VehicleOxygenOrder, // Parc véhicules
  PlanMaintenance, // ✅ GMAO
  Intervention, // ✅ GMAO Phase 2
  Contrat, PieceRechange, MouvementPiece, DemandeAcquisition, BudgetLigne, BudgetDepense, // ✅ GMAO Phase 4
  // ── MODULE PHP ──────────────────────────────
  Infirmerie,
  Secteur,
  PatientPHP,
  PhpPatientCompteSage,
  PhpPatientDme,
  PhpDmeDocument,
  CaisseSeance,
  CaisseMouvement,
  BrouillardMois,
  BrouillardJour,
  CaisseFolio,
  CaisseFolioLigne,
  BrouillardLigne,
  BonPriseEnCharge,
  ConsultationPHP,
  HospitalisationPHP,
  ReposPHP,
  PhpIndicateur,
  PharmacieLignePHP,
  OperationPHP,
  DecesTransfertPHP,
  RendezVousPHP,
  PhpFacture,
  SageFactureImport,
  SagePreparationFacture,
  ReleaseNote,
  DocumentTransmission,
  TenantMailSettings,
  TenantSettings,
  UserSession,
  UserPasskey,
  TenantIntegration,
  TenantModule,
  CategoryAccessRule,
  ComptaDoc,
  BlocProgramme,
  BlocIntervention,
  TemplatePermission,
  WorkflowComment,
  MissionMealRate,
  MissionMealThreshold,
};

// Associations automatiques
Object.keys(db).forEach(modelName => {
  if (db[modelName].associate) {
    db[modelName].associate(db);
  }
});

// ASSOCIATIONS EXISTANTES (Tickets - Manuelles)
Ticket.belongsTo(User, { 
  as: 'createdBy', 
  foreignKey: 'createdByUserId' 
});

Ticket.belongsTo(User, { 
  as: 'assignedTo', 
  foreignKey: 'assignedToUserId' 
});

User.hasMany(Ticket, { 
  as: 'createdTickets', 
  foreignKey: 'createdByUserId' 
});

User.hasMany(Ticket, { 
  as: 'assignedTickets', 
  foreignKey: 'assignedToUserId' 
});

QueuePosition.belongsTo(User, { 
  as: 'agent', 
  foreignKey: 'userId' 
});

QueuePosition.belongsTo(Ticket, { 
  as: 'currentTicket', 
  foreignKey: 'currentTicketId' 
});

User.hasMany(QueuePosition, { 
  as: 'positions', 
  foreignKey: 'userId' 
});

TicketHistory.belongsTo(Ticket, { 
  foreignKey: 'ticketId' 
});

TicketHistory.belongsTo(User, { 
  as: 'actionBy', 
  foreignKey: 'userId' 
});

Ticket.hasMany(TicketHistory, { 
  as: 'history', 
  foreignKey: 'ticketId' 
});

// ─── GMAO ASSOCIATIONS ──────────────────────────────────────────────────────
Equipement.hasMany(PlanMaintenance, {
  as: 'plans',
  foreignKey: 'equipement_id',
  onDelete: 'CASCADE',
});
PlanMaintenance.belongsTo(Equipement, {
  as: 'equipement',
  foreignKey: 'equipement_id',
});
PlanMaintenance.belongsTo(User, {
  as: 'technicien',
  foreignKey: 'technicien_id',
});
User.hasMany(PlanMaintenance, {
  as: 'plansMaintenance',
  foreignKey: 'technicien_id',
});

// ─── GMAO PHASE 2 - INTERVENTION ASSOCIATIONS ───────────────────────────────
Intervention.belongsTo(Equipement, { as: 'equipement', foreignKey: 'equipement_id' });
Intervention.belongsTo(PlanMaintenance, { as: 'plan', foreignKey: 'plan_id' });
Intervention.belongsTo(User, { as: 'technicien', foreignKey: 'technicien_id' });
Equipement.hasMany(Intervention, { as: 'interventions', foreignKey: 'equipement_id', onDelete: 'CASCADE' });
PlanMaintenance.hasMany(Intervention, { as: 'interventions', foreignKey: 'plan_id', onDelete: 'SET NULL' });

// ─── GMAO PHASE 4 ASSOCIATIONS ──────────────────────────────────────────────
Contrat.belongsTo(User, { as: 'createur', foreignKey: 'created_by' });
PieceRechange.hasMany(MouvementPiece, { as: 'mouvements', foreignKey: 'piece_id', onDelete: 'CASCADE' });
MouvementPiece.belongsTo(PieceRechange, { as: 'piece', foreignKey: 'piece_id' });
MouvementPiece.belongsTo(User, { as: 'auteur', foreignKey: 'created_by' });
DemandeAcquisition.belongsTo(User, { as: 'demandeur', foreignKey: 'demandeur_id' });
DemandeAcquisition.belongsTo(Equipement, { as: 'equipement', foreignKey: 'equipement_id' });
BudgetLigne.belongsTo(User, { as: 'createur', foreignKey: 'created_by' });
BudgetDepense.belongsTo(User, { as: 'createur', foreignKey: 'created_by' });

// ─── MODULE PHP - ASSOCIATIONS COMPLÉMENTAIRES ──────────────────────────────
// Uniquement les associations depuis User/Ticket qui n'ont pas de associate()
// NE PAS redéfinir ici ce qui est déjà dans les associate() des modèles PHP
// ─── WORKFLOW COMMENTS ───────────────────────────────────────────────────────
// belongsTo déjà déclarés dans WorkflowComment.associate() — on ajoute seulement le côté hasMany
Document.hasMany(WorkflowComment, { as: 'workflowComments', foreignKey: 'documentId', onDelete: 'CASCADE' });
User.hasMany(WorkflowComment, { as: 'workflowComments', foreignKey: 'userId' });

User.hasOne(NotificationPreference, { as: 'notificationPreference', foreignKey: 'user_id' });
NotificationPreference.belongsTo(User, { as: 'user', foreignKey: 'user_id' });

User.hasMany(PatientPHP, { as: 'patientsCreated', foreignKey: 'created_by_user_id' });
User.hasMany(BonPriseEnCharge, { as: 'bonsEmis', foreignKey: 'agent_emetteur_id' });
Ticket.hasMany(BonPriseEnCharge, { as: 'ticketBons', foreignKey: 'ticket_id' });
User.hasMany(ConsultationPHP, { as: 'consultationsMedecin', foreignKey: 'medecin_id' });
User.hasMany(ConsultationPHP, { as: 'consultationsAccueil', foreignKey: 'agent_accueil_id' });
User.hasMany(ReposPHP, { as: 'reposPrescrit', foreignKey: 'medecin_id' });
PatientPHP.hasMany(PhpPatientCompteSage, { as: 'comptesSage', foreignKey: 'patientId' });
PhpPatientCompteSage.belongsTo(PatientPHP, { as: 'patient', foreignKey: 'patientId' });
PatientPHP.hasMany(PhpPatientDme, { as: 'liensDme', foreignKey: 'patientId' });
PhpPatientDme.belongsTo(PatientPHP, { as: 'patient', foreignKey: 'patientId' });
PatientPHP.hasMany(PhpDmeDocument, { as: 'documentsDme', foreignKey: 'patientId' });
PatientPHP.hasMany(DecesTransfertPHP, { as: 'decesTransferts', foreignKey: 'patient_id' });
User.hasMany(DecesTransfertPHP, { as: 'decesEnregistres', foreignKey: 'enregistre_par_id' });

db.sequelize = sequelize;

export {
  Tenant,
  Vehicle, VehicleChecklistTemplate, VehicleMission, VehicleCheck, VehicleDeadline, VehicleFuelLog, VehicleMaintenance, VehicleInventory, VehicleShortage, VehicleShiftCheck, VehicleOxygenOrder,
  Poste,
  UserPoste,
  OrdreMissionType,
  Conversation,
  ChatMessage,
  ChatMember,
  User,
  Document,
  Workflow,
  Service,
  Motif,
  ServiceMember,
  Employee,
  sequelize,
  PushSubscription,
  Ticket,
  QueuePosition,
  TicketHistory,
  Position,
  Department,
  ShiftType,
  Schedule,
  ScheduleAssignment,
  ScheduleValidation,
  ScheduleChangeLog,
  License,
  InvoiceFolder, // ✅ AJOUT EXPORT
  DemandeAchat, // ✅ AJOUT EXPORT
  // Exports GMAO
  Equipement,
  PlanMaintenance,
  Intervention,
  Contrat, PieceRechange, MouvementPiece, DemandeAcquisition, BudgetLigne, BudgetDepense, // ✅ Phase 4
  // Exports TRELLO
  TrelloBoard,
  TrelloList,
  TrelloCard,
  TrelloComment,
  TrelloAttachment,
  TrelloActivityLog,
  // Exports MODULE PHP
  Infirmerie,
  Secteur,
  PatientPHP,
  PhpPatientCompteSage,
  PhpPatientDme,
  PhpDmeDocument,
  CaisseSeance,
  CaisseMouvement,
  BrouillardMois,
  BrouillardJour,
  CaisseFolio,
  CaisseFolioLigne,
  BrouillardLigne,
  BonPriseEnCharge,
  ConsultationPHP,
  HospitalisationPHP,
  ReposPHP,
  PhpIndicateur,
  PharmacieLignePHP,
  OperationPHP,
  DecesTransfertPHP,
  PhpFacture,
  SageFactureImport,
  SagePreparationFacture,
  ReleaseNote,
  DocumentTransmission,
  TenantMailSettings,
  TenantSettings,
  UserSession,
  UserPasskey,
  TenantIntegration,
  TenantModule,
  CategoryAccessRule,
  ComptaDoc,
  BlocProgramme,
  BlocIntervention,
  TemplatePermission,
  MissionMealRate,
  MissionMealThreshold,
  NotificationPreference,
  AuditLog,
  JournalSysteme,
  WorkflowTemplate,
  WorkflowComment,
  // Form Builder
  Form,
  FormPermission,
  FormResponse,
};

// ── Associations Chat ─────────────────────────────────────────────────────────
Conversation.hasMany(ChatMessage, { as: 'messages', foreignKey: 'conversation_id', onDelete: 'CASCADE' });
ChatMessage.belongsTo(Conversation, { as: 'conversation', foreignKey: 'conversation_id' });
ChatMessage.belongsTo(User, { as: 'author', foreignKey: 'author_id' });
User.hasMany(ChatMessage, { as: 'chatMessages', foreignKey: 'author_id' });

Conversation.hasMany(ChatMember, { as: 'members', foreignKey: 'conversation_id', onDelete: 'CASCADE' });
ChatMember.belongsTo(Conversation, { as: 'conversation', foreignKey: 'conversation_id' });
ChatMember.belongsTo(User, { as: 'user', foreignKey: 'user_id' });
User.hasMany(ChatMember, { as: 'chatMemberships', foreignKey: 'user_id' });

Conversation.belongsToMany(User, { through: ChatMember, foreignKey: 'conversation_id', otherKey: 'user_id', as: 'chatParticipants' });
User.belongsToMany(Conversation, { through: ChatMember, foreignKey: 'user_id', otherKey: 'conversation_id', as: 'conversations' });

// ── Associations Form Builder ─────────────────────────────────────────────────
Form.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
User.hasMany(Form,   { foreignKey: 'created_by', as: 'forms' });

Form.hasMany(FormPermission, { foreignKey: 'form_id', as: 'permissions', onDelete: 'CASCADE' });
FormPermission.belongsTo(Form, { foreignKey: 'form_id' });

Form.hasMany(FormResponse, { foreignKey: 'form_id', as: 'responses', onDelete: 'CASCADE' });
FormResponse.belongsTo(Form, { foreignKey: 'form_id', as: 'form' });

FormResponse.belongsTo(User, { foreignKey: 'submitted_by', as: 'submitter' });
User.hasMany(FormResponse, { foreignKey: 'submitted_by', as: 'formResponses' });

// ── Associations Postes organisationnels ───────────────────────────────────────
Poste.belongsToMany(User, { through: UserPoste, foreignKey: 'poste_id', otherKey: 'user_id', as: 'holders' });
User.belongsToMany(Poste, { through: UserPoste, foreignKey: 'user_id', otherKey: 'poste_id', as: 'postes' });
UserPoste.belongsTo(Poste, { foreignKey: 'poste_id', as: 'poste' });
UserPoste.belongsTo(User,  { foreignKey: 'user_id',  as: 'user' });
UserPoste.belongsTo(User,  { foreignKey: 'assigned_by', as: 'assignedByUser' });

export default db;