// frontend/src/pages/DocumentList.jsx

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';

const BCP47_LOCALES = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', ar: 'ar-SA' };
import { documentsAPI, workflowAPI, usersAPI, templatePermissionsAPI, workflowTemplatesAPI, formsAPI, postesAPI } from '../services/api';
import DocumentViewer from '../components/DocumentViewer';
import DocumentThumbnail from '../components/DocumentThumbnail';
import Pagination, { usePageSize, GRID_PAGE_SIZE_OPTIONS } from '../components/Pagination';
import { WorkflowBar, RejectionSummary, RejectionLine, RejectionActions, WorkflowDetailsModal } from '../components/DocumentCardWorkflow';
import WorkflowProgress from '../components/WorkflowProgress';
import { DocumentGridSkeleton, DocumentTableSkeleton } from '../components/SkeletonLoader';
import { StatusBadge } from '../utils/statusHelpers.jsx';
import { useConfirm } from '../components/ConfirmModal';
import { FileText, Search, Eye, Calendar, User, Trash2, Send, LayoutGrid, LayoutList, X, Check, Loader, AlertCircle, FilePlus, Archive, Star, Download, Shield, Settings, ChevronDown, GitBranch, Coffee, Inbox, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import EmptyState from '../components/EmptyState';
import DocumentDiscussion from '../components/DocumentDiscussion';
import { useFavorites } from '../hooks/useFavorites';
import TemplatePermissionsModal from '../components/TemplatePermissionsModal';
import MissionMealRatesModal from '../components/MissionMealRatesModal';

// Types dont le circuit de validation est construit par le serveur (postes) : la
// fenêtre « Soumettre » affiche le circuit imposé au lieu du choix libre des validateurs.
// Demande d'explication, Planning Opératoire : cf. backend utils/posteChain.js.
const SERVER_CHAIN_CATEGORIES = ['Ordre de mission', 'Pièce de caisse', "Demande d'explication", 'Bon de prise en charge', 'Planning Opératoire'];
const isServerChainCategory = (category) => SERVER_CHAIN_CATEGORIES.includes(category);
// Circuits imposés : les cadres de signature gardent leurs libellés de rôle
const FIXED_LABEL_CATEGORIES = ['Pièce de caisse', 'Ordre de mission', "Demande d'explication", 'Demande de permutation', 'Bon de prise en charge', 'Planning Opératoire'];

// Statuts acceptés dans l'adresse (?status=…)
const STATUTS_URL = ['draft', 'pending_validation', 'approved', 'rejected'];

const DocumentList = () => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { user } = useAuth();
  const { id: routeDocId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { confirm, ConfirmModalRenderer } = useConfirm();
  const { toggle: toggleFav, isFav } = useFavorites();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  // Vrai jusqu'à la 1re réponse : ensuite la page reste affichée pendant les
  // recherches et les filtres (sinon le champ de saisie perd le curseur)
  const [premierChargement, setPremierChargement] = useState(true);
  const [error, setError] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDocument, setSelectedDocument] = useState(null);
  // ?status=… (cartes de l'Accueil : En validation, Approuvés, rejetés) appliqué dès
  // le premier chargement, sinon une liste non filtrée s'affichait d'abord
  const [filterStatus, setFilterStatus] = useState(() => {
    const s = searchParams.get('status');
    return STATUTS_URL.includes(s) ? s : 'all';
  });
  // « Mes documents » ou « Reçus » (documents transmis par d'autres utilisateurs)
  const [scope, setScope] = useState(() => (searchParams.get('tab') === 'recus' ? 'received' : 'mine'));
  const [received, setReceived] = useState({ list: [], unread: 0, loading: false });
  const loadReceived = async () => {
    setReceived(r => ({ ...r, loading: true }));
    try {
      const res = await documentsAPI.getReceived();
      setReceived({ list: res.data.transmissions || [], unread: res.data.unread || 0, loading: false });
    } catch {
      setReceived(r => ({ ...r, loading: false }));
    }
  };
  useEffect(() => { loadReceived(); }, []);
  const openReceived = async (tr) => {
    setViewingDocument(tr.document);
    if (!tr.readAt) {
      documentsAPI.markTransmissionRead(tr.id).catch(() => {});
      setReceived(r => ({ ...r, unread: Math.max(0, r.unread - 1), list: r.list.map(x => x.id === tr.id ? { ...x, readAt: new Date().toISOString() } : x) }));
    }
  };
  const [currentPage, setCurrentPage] = useState(1);
  const [PAGE_SIZE, setPageSize] = usePageSize('documents', 24, GRID_PAGE_SIZE_OPTIONS);
  const searchTimer = useRef(null);
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterSignataire, setFilterSignataire] = useState('all'); // « Signé par »
  const [signataires, setSignataires] = useState([]);
  const [viewMode, setViewMode] = useState('grid');
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [documentToSubmit, setDocumentToSubmit] = useState(null);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [selectedValidators, setSelectedValidators] = useState([]);
  // Titres inscrits sous les signatures : options par validateur et choix
  const [titleOptions, setTitleOptions] = useState({});   // { [userId]: { name, options } }
  const [signerTitles, setSignerTitles] = useState({});   // { [userId]: titre choisi }
  // Ordre de mission : circuit auto + choix du titulaire pour les postes multi-titulaires
  const [omPreview, setOmPreview] = useState(null); // { steps: [...] } | null
  const [omSelections, setOmSelections] = useState({}); // { posteCode: userId }
  const [submitComment, setSubmitComment] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [viewingDocument, setViewingDocument] = useState(null);
  const [searchValidatorTerm, setSearchValidatorTerm] = useState('');
  const [workflowTemplates, setWorkflowTemplates] = useState([]);
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', dir: 'desc' });
  // Réaffectation workflow
  const [reassignTask, setReassignTask] = useState(null);
  const [reassignValidators, setReassignValidators] = useState([]);
  const [reassignSearch, setReassignSearch] = useState('');
  const [reassignLoading, setReassignLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [allCategories, setAllCategories] = useState([]);
  const [expandedWorkflows, setExpandedWorkflows] = useState(new Set());
  const [wfDetails, setWfDetails] = useState(null); // { doc, relance } : circuit d'un document rejeté (Grille et Table)
  const toggleWorkflow = (id, e) => { e.stopPropagation(); setExpandedWorkflows(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; }); };

  // Ouverture du document via l'URL /documents/:id (liens du dashboard, partage, rechargement).
  // Le détail s'affiche en modal ; on récupère le document par id pour ne pas dépendre
  // de la page de liste courante (paginée).
  useEffect(() => {
    if (!routeDocId) return;
    if (viewingDocument && viewingDocument.id === routeDocId) return;
    let cancelled = false;
    documentsAPI.getById(routeDocId)
      .then(res => { if (!cancelled) setViewingDocument(res.data?.data || res.data); })
      .catch(() => {
        if (cancelled) return;
        toast.error(t('Document introuvable ou accès refusé'));
        navigate('/documents', { replace: true });
      });
    return () => { cancelled = true; };
  }, [routeDocId]);

  // Ferme le modal : remet l'état à zéro et nettoie l'URL si on était sur /documents/:id
  const closeViewer = useCallback(() => {
    setViewingDocument(null);
    if (routeDocId) navigate('/documents', { replace: true });
  }, [routeDocId, navigate]);

  const toggleSelect = (id) => setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleSelectAll = () => setSelectedIds(prev => prev.length === pagedDocuments.length ? [] : pagedDocuments.map(d => d.id));
  const clearSelection = () => setSelectedIds([]);

  const handleBulkDelete = async () => {
    const ok = await confirm({ title: t('Supprimer {{count}} documents ?', { count: selectedIds.length }), message: t('Cette action est irréversible.'), confirmLabel: t('Supprimer'), variant: 'danger' });
    if (!ok) return;
    setBulkLoading(true);
    try {
      await Promise.all(selectedIds.map(id => documentsAPI.delete(id)));
      toast.success(t('{{count}} documents supprimés.', { count: selectedIds.length }));
      clearSelection();
      loadDocuments();
    } catch { toast.error(t('Erreur lors de la suppression.')); }
    finally { setBulkLoading(false); }
  };

  const handleBulkArchive = async () => {
    const ok = await confirm({ title: t('Archiver {{count}} documents ?', { count: selectedIds.length }), message: t('Ils seront déplacés dans les archives.'), confirmLabel: t('Archiver'), variant: 'warning' });
    if (!ok) return;
    setBulkLoading(true);
    try {
      await Promise.all(selectedIds.map(id => documentsAPI.archive(id)));
      toast.success(t('{{count}} documents archivés.', { count: selectedIds.length }));
      clearSelection();
      loadDocuments();
    } catch { toast.error(t("Erreur lors de l'archivage.")); }
    finally { setBulkLoading(false); }
  };

  const handleSort = (key) => {
    setSortConfig(prev => prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });
    setCurrentPage(1);
  };

  const [accessibleTemplates, setAccessibleTemplates] = useState([]);
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [publishedForms, setPublishedForms] = useState([]);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [showMissionMealModal, setShowMissionMealModal] = useState(false);
  const [canManageMissionMeals, setCanManageMissionMeals] = useState(false);

  // Mapping icones par template
  const TEMPLATE_ICONS = {
    'Demande de permission': '📄',
    'Pièce de caisse': '💰',
    'Demande de travaux': '🔧',
    'Ordre de mission': '🚗',
    'Demande de permutation': '🔄',
    'Bon de sortie': '📦',
    "Certificat d'aptitude": '🩺',
    'Bon de commande': '🛒',
    'Bon de commande interne': '📋',
    "Demande d'explication": '❓',
    'Bon de prise en charge': '🩺',
    'Planning Opératoire': '🏥',
    'Attestation de départ en congé annuel': '🏖️',
    'Demande de besoin': '📝',
    'Fiche de suivi d\'équipements': '🔩',
  };

  // Templates par défaut (fallback si API non disponible)
  const DEFAULT_TEMPLATES = [
    { templateName: 'Demande de permission', hasAccess: true, isRestricted: false },
    { templateName: 'Pièce de caisse', hasAccess: true, isRestricted: false },
    { templateName: 'Demande de travaux', hasAccess: true, isRestricted: false },
    { templateName: 'Ordre de mission', hasAccess: true, isRestricted: false },
    { templateName: 'Demande de permutation', hasAccess: true, isRestricted: false },
    { templateName: 'Bon de sortie', hasAccess: true, isRestricted: false },
    { templateName: "Certificat d'aptitude", hasAccess: true, isRestricted: false },
    { templateName: 'Bon de commande', hasAccess: true, isRestricted: false },
    { templateName: 'Bon de commande interne', hasAccess: true, isRestricted: false },
    { templateName: "Demande d'explication", hasAccess: true, isRestricted: false },
    { templateName: 'Planning Opératoire', hasAccess: true, isRestricted: false },
    { templateName: 'Attestation de départ en congé annuel', hasAccess: true, isRestricted: false },
  ];

  // Si les permissions sont chargées (même liste vide), on les utilise.
  // On ne bascule sur DEFAULT_TEMPLATES que si le chargement a échoué (permissionsLoaded === false).
  const sidebarTemplates = permissionsLoaded ? accessibleTemplates : DEFAULT_TEMPLATES;

  useEffect(() => {
    sessionStorage.removeItem('ged-template-permissions');
    loadTemplatePermissions();
    formsAPI.getAll({ status: 'published' })
      .then(r => setPublishedForms(r.data?.data || []))
      .catch(() => {});
  }, []);

  // Pré-remplit la recherche depuis l'URL (?q=...) : la barre de recherche du
  // header (AppShell) redirige vers /documents?q=... ; sans ça la liste l'ignore.
  useEffect(() => {
    const q = searchParams.get('q');
    if (q) setSearchInput(q);
    // ?status=… (liens des cartes de l'Accueil : En validation, Approuvés, rejetés)
    const status = searchParams.get('status');
    if (STATUTS_URL.includes(status)) setFilterStatus(status);
  }, [searchParams]);

  // ?soumettre=<id> : ouvre directement la fenêtre « Soumettre » de ce document
  // (programme opératoire dont le circuit demande de choisir un titulaire)
  useEffect(() => {
    const id = searchParams.get('soumettre');
    if (!id) return;
    documentsAPI.getById(id)
      .then(r => { const doc = r.data?.data || r.data; if (doc?.id && doc.status === 'draft') handleOpenSubmitModal(doc); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Debounce recherche : attendre 400ms apres la derniere frappe
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setSearchTerm(searchInput);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(searchTimer.current);
  }, [searchInput]);

  // Reset page 1 quand un filtre change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterStatus, filterCategory, filterSignataire, filterDateFrom, filterDateTo]);

  // Recharger les documents quand les filtres ou la page changent
  useEffect(() => {
    loadDocuments(currentPage);
  }, [currentPage, searchTerm, filterStatus, filterCategory, filterSignataire, filterDateFrom, filterDateTo, PAGE_SIZE]);

  // Le bouton de réglage des indemnités de mission n'est visible que pour
  // admin/superadmin ou un titulaire des postes comptable/dg (vérifié aussi côté serveur).
  useEffect(() => {
    if (['admin', 'superadmin'].includes(user?.role)) { setCanManageMissionMeals(true); return; }
    postesAPI.getAll()
      .then(res => {
        const postes = res.data?.data || [];
        const relevant = postes.filter(p => ['comptable', 'dg'].includes(p.code));
        const isHolder = relevant.some(p => (p.holders || []).some(h => h.id === user?.id));
        setCanManageMissionMeals(isHolder);
      })
      .catch(() => setCanManageMissionMeals(false));
  }, [user?.id, user?.role]);

  const loadTemplatePermissions = async () => {
    try {
      const res = await templatePermissionsAPI.getMyTemplates();
      const data = res.data.data || [];
      setAccessibleTemplates(data);
      setPermissionsLoaded(true);
    } catch (err) {
      console.error('Erreur chargement permissions templates:', err);
      setPermissionsLoaded(false);
    }
  };

  const [totalDocuments, setTotalDocuments] = useState(0);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const categoriesLoaded = useRef(false);

  // Charger les catégories une seule fois via endpoint dédié (léger, pas de chargement de tous les docs)
  useEffect(() => {
    if (categoriesLoaded.current) return;
    categoriesLoaded.current = true;
    documentsAPI.getCategories()
      .then(res => {
        const cats = res.data?.data || [];
        setAllCategories(cats);
      })
      .catch(() => {});
    documentsAPI.getSignataires().then(res => setSignataires(res.data?.data || [])).catch(() => {});
  }, []);

  // Seule la dernière demande compte : une réponse plus ancienne (ex. liste sans
  // filtre arrivée après la liste filtrée) ne doit pas l'écraser
  const derniereDemande = useRef(0);
  const loadDocuments = async (pageNum = currentPage) => {
    const demande = ++derniereDemande.current;
    try {
      setLoading(true);
      setError(null);
      const params = {
        page: pageNum,
        limit: PAGE_SIZE,
      };
      if (searchTerm) params.search = searchTerm;
      if (filterStatus !== 'all') params.status = filterStatus;
      if (filterCategory !== 'all') params.category = filterCategory;
      if (filterSignataire !== 'all') params.signedBy = filterSignataire;
      if (filterDateFrom) params.dateFrom = filterDateFrom;
      if (filterDateTo) params.dateTo = filterDateTo;

      const response = await documentsAPI.getAll(params);
      if (demande !== derniereDemande.current) return;
      if (response.data && Array.isArray(response.data.data)) {
        setDocuments(response.data.data);
        if (response.data.pagination) {
          setTotalDocuments(response.data.pagination.total);
          setServerTotalPages(response.data.pagination.totalPages);
        }
      } else {
        setDocuments([]);
        setTotalDocuments(0);
      }
    } catch (err) {
      if (demande !== derniereDemande.current) return;
      setError('Erreur lors du chargement des documents');
      setDocuments([]);
      console.error(err);
    } finally {
      if (demande === derniereDemande.current) { setLoading(false); setPremierChargement(false); }
    }
  };

  const handleOpenSubmitModal = async (document) => {
    setDocumentToSubmit(document);
    setShowSubmitModal(true);
    setSelectedValidators([]);
    setSubmitComment('');
    setSearchValidatorTerm('');
    setOmPreview(null);
    setOmSelections({});

    // Ordre de mission / Pièce de caisse : circuit construit côté serveur → on charge
    // l'aperçu (postes + titulaires) au lieu de la sélection manuelle des validateurs.
    if (isServerChainCategory(document.category)) {
      setWorkflowTemplates([]);
      setAvailableUsers([]);
      setLoadingUsers(true);
      try {
        const res = document.category === 'Ordre de mission'
          ? await workflowAPI.getOrdreMissionPreview(document.id)
          : document.category === 'Pièce de caisse'
            ? await workflowAPI.getPieceDeCaisseChainPreview(document.id)
            : await workflowAPI.getPosteChainPreview(document.id);
        const steps = res.data?.steps || [];
        setOmPreview({ steps });
        // Pré-remplir les postes à 1 titulaire
        const init = {};
        steps.forEach(s => { if (s.posteCode && !s.needsSelection && s.chosenId) init[s.posteCode] = s.chosenId; });
        setOmSelections(init);
      } catch (err) {
        setError(err.response?.data?.message || t('Impossible de charger le circuit de validation.'));
        setOmPreview({ steps: [], error: err.response?.data?.message });
      } finally {
        setLoadingUsers(false);
      }
      return;
    }

    // Charger users ET templates en parallèle (au lieu de séquentiel)
    setLoadingUsers(true);
    try {
      const [usersRes, templatesRes] = await Promise.all([
        usersAPI.getAll(),
        workflowTemplatesAPI.getAll(),
      ]);

      const usersList = usersRes.data?.users || [];
      setAvailableUsers(usersList.filter(u => ['validator', 'director', 'admin', 'superadmin', 'caissier'].includes(u.role)));

      const templates = templatesRes.data?.data || [];
      const filtered = templates.filter(t =>
        !t.categories || t.categories.length === 0 || t.categories.includes(document.category)
      );
      setWorkflowTemplates(filtered);
    } catch (err) {
      setError(t('Impossible de charger les données de validation.'));
      setWorkflowTemplates([]);
    } finally {
      setLoadingUsers(false);
    }
  };

  const applyWorkflowTemplate = (template) => {
    const validatorIds = (template.validators || []).map(v => v.userId);
    setSelectedValidators(validatorIds);
    toast.success(t('Modele "{{name}}" applique', { name: template.name }));
  };

  const handleOpenReassign = async (task) => {
    setReassignTask(task);
    setReassignSearch('');
    // Charger les validateurs disponibles si pas encore chargé
    if (reassignValidators.length === 0) {
      try {
        const res = await usersAPI.getAll();
        const users = res.data?.users || [];
        setReassignValidators(users.filter(u => ['validator', 'director', 'admin', 'superadmin', 'caissier'].includes(u.role)));
      } catch (e) {
        toast.error(t('Erreur chargement des validateurs'));
      }
    }
  };

  const handleConfirmReassign = async (newValidatorId) => {
    if (!reassignTask) return;
    try {
      setReassignLoading(true);
      await workflowAPI.reassignTask(reassignTask.id, newValidatorId);
      toast.success(t('Tâche réaffectée avec succès'));
      setReassignTask(null);
      loadDocuments(currentPage);
    } catch (e) {
      toast.error(e.response?.data?.message || t('Erreur lors de la réaffectation'));
    } finally {
      setReassignLoading(false);
    }
  };

  const handleCloseSubmitModal = () => {
    setShowSubmitModal(false);
    setDocumentToSubmit(null);
    setSignerTitles({});
  };

  // Cadres de signature du document à soumettre (formulaires) et titres des validateurs
  const submitZones = Array.isArray(documentToSubmit?.metadata?.signatureZones) ? documentToSubmit.metadata.signatureZones.length : 0;
  const showsSignerTitles = submitZones > 0 && !FIXED_LABEL_CATEGORIES.includes(documentToSubmit?.category);
  useEffect(() => {
    if (!showSubmitModal || !showsSignerTitles) return;
    const missing = selectedValidators.filter(id => !titleOptions[id]);
    if (!missing.length) return;
    workflowAPI.getSignerTitles(missing)
      .then(res => setTitleOptions(o => ({ ...o, ...res.data.titles })))
      .catch(() => {});
  }, [showSubmitModal, showsSignerTitles, selectedValidators]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cadre signé par le validateur en position i (même règle que le serveur :
  // les N derniers validateurs signent les cadres 1..N), sinon null (visa sans cadre)
  const zoneOfValidator = (i) => {
    const p = i + 1 - (selectedValidators.length - submitZones);
    return p >= 1 && p <= submitZones ? p : null;
  };

  const addValidator = (userId) => {
    if (!selectedValidators.includes(userId)) {
      setSelectedValidators([...selectedValidators, userId]);
    }
  };

  const removeValidator = (userId) => {
    setSelectedValidators(selectedValidators.filter(id => id !== userId));
  };

  const moveValidator = (index, direction) => {
    const newValidators = [...selectedValidators];
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex >= 0 && newIndex < newValidators.length) {
      [newValidators[index], newValidators[newIndex]] = [newValidators[newIndex], newValidators[index]];
      setSelectedValidators(newValidators);
    }
  };

  const handleSubmitWorkflow = async () => {
    let workflowData;
    if (isServerChainCategory(documentToSubmit?.category)) {
      // Vérifier que chaque poste multi-titulaires a bien un titulaire choisi
      const steps = omPreview?.steps || [];
      const missing = steps.find(s => s.posteCode && !omSelections[s.posteCode]);
      if (missing) {
        toast(t('Veuillez choisir le titulaire pour « {{label}} ».', { label: missing.label }));
        return;
      }
      workflowData = {
        documentId: documentToSubmit.id,
        posteSelections: omSelections,
        comment: submitComment,
      };
    } else {
      if (selectedValidators.length === 0) {
        toast(t('Veuillez sélectionner au moins un validateur.'));
        return;
      }
      workflowData = {
        documentId: documentToSubmit.id,
        validatorIds: selectedValidators,
        comment: submitComment,
        ...(showsSignerTitles ? { signerTitles } : {}),
      };
    }

    try {
      setSubmitLoading(true);
      await workflowAPI.create(workflowData);
      toast.success(t('Document soumis au workflow avec succès !'));
      handleCloseSubmitModal();
      loadDocuments();
    } catch (err) {
      const errorMessage = err.response?.data?.message || t('Erreur lors de la soumission');
      toast.error(`${errorMessage}`);
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleArchive = async (doc) => {
    const ok = await confirm({
      title: t('Archiver ce document ?'),
      message: t('"{{title}}" sera déplacé dans les archives.', { title: doc.title }),
      confirmLabel: t('Archiver'),
      cancelLabel: t('Annuler'),
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await documentsAPI.archive(doc.id);
      toast.success(t('Document archivé.'));
      loadDocuments();
    } catch (err) {
      console.error('Erreur archivage:', err);
      toast.error(t("Erreur lors de l'archivage."));
    }
  };

  const handleDelete = async (docId) => {
    if (!docId) {
      toast.error(t('Erreur : ID du document manquant.'));
      return;
    }
    const ok = await confirm({
      title: t('Supprimer ce document ?'),
      message: t('Cette action est irréversible. Le document sera définitivement supprimé.'),
      confirmLabel: t('Supprimer'),
      cancelLabel: t('Annuler'),
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await documentsAPI.delete(docId);
      toast.success(t('Document supprimé avec succès.'));
      loadDocuments();
    } catch (err) {
      console.error("Erreur suppression:", err);
      toast.error(t('Erreur lors de la suppression du document.'));
    }
  };

  const getUserNameById = (userId) => {
    const user = availableUsers.find(u => u.id === userId);
    return user ? `${user.firstName} ${user.lastName}` : t('Utilisateur inconnu');
  };

  const formatDate = (date) => new Date(date).toLocaleDateString(BCP47_LOCALES[lang] || 'fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const formatSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const filteredAvailableUsers = useMemo(() => {
    if (!searchValidatorTerm) {
      return availableUsers;
    }
    const lowerCaseSearch = searchValidatorTerm.toLowerCase();
    return availableUsers.filter(user =>
      (user.firstName + ' ' + user.lastName).toLowerCase().includes(lowerCaseSearch) ||
      user.role.toLowerCase().includes(lowerCaseSearch) ||
      user.email?.toLowerCase().includes(lowerCaseSearch)
    );
  }, [availableUsers, searchValidatorTerm]);

  const categories = allCategories;

  const setQuickPeriod = (period) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    if (period === 'week') {
      const day = now.getDay() || 7;
      const mon = new Date(now); mon.setDate(now.getDate() - day + 1);
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
      setFilterDateFrom(fmt(mon)); setFilterDateTo(fmt(sun));
    } else if (period === 'month') {
      setFilterDateFrom(`${now.getFullYear()}-${pad(now.getMonth()+1)}-01`);
      const last = new Date(now.getFullYear(), now.getMonth()+1, 0);
      setFilterDateTo(fmt(last));
    } else if (period === 'year') {
      setFilterDateFrom(`${now.getFullYear()}-01-01`);
      setFilterDateTo(`${now.getFullYear()}-12-31`);
    }
  };

  const clearDateFilter = () => { setFilterDateFrom(''); setFilterDateTo(''); };

  const activeFilterCount = [
    filterStatus !== 'all',
    filterCategory !== 'all',
    filterSignataire !== 'all',
    !!filterDateFrom || !!filterDateTo,
    !!searchTerm,
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSearchInput('');
    setSearchTerm('');
    setFilterStatus('all');
    setFilterCategory('all');
    setFilterSignataire('all');
    setFilterDateFrom('');
    setFilterDateTo('');
    setCurrentPage(1);
  };

  const exportCSV = () => {
    const statusLabels = { draft: t('Brouillon'), pending_validation: t('En validation'), approved: t('Approuvé'), rejected: t('Rejeté') };
    const header = [t('Titre'), t('Catégorie'), t('Statut'), t('Auteur'), t('Date'), t('Taille')];
    const rows = sortedDocuments.map(doc => [
      doc.title || '',
      doc.category ? t(doc.category) : '',
      statusLabels[doc.status] || doc.status || '',
      doc.uploadedBy ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}` : '',
      formatDate(doc.createdAt),
      formatSize(doc.fileSize),
    ]);
    const bom = '﻿';
    const csv = bom + [header, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `documents_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t('Export CSV téléchargé'));
  };

  // Tri local (favoris en premier + tri par colonne)
  const sortedDocuments = [...documents].sort((a, b) => {
    const aFav = isFav(a.id) ? 0 : 1;
    const bFav = isFav(b.id) ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;

    const { key, dir } = sortConfig;
    let aVal = a[key] ?? '';
    let bVal = b[key] ?? '';
    // Date : la plus récente entre création et réception (document transmis
    // aujourd'hui = en tête, sa date d'origine restant affichée)
    const lastActivity = (d) => Math.max(new Date(d.createdAt).getTime() || 0, d.receivedAt ? new Date(d.receivedAt).getTime() : 0);
    if (key === 'createdAt') { aVal = lastActivity(a); bVal = lastActivity(b); }
    else { aVal = String(aVal).toLowerCase(); bVal = String(bVal).toLowerCase(); }
    if (aVal < bVal) return dir === 'asc' ? -1 : 1;
    if (aVal > bVal) return dir === 'asc' ? 1 : -1;
    return 0;
  });

  // La pagination est gérée côté serveur
  const totalPages = serverTotalPages;
  const safePage = Math.min(currentPage, totalPages);
  const pagedDocuments = sortedDocuments;

  // Stats pour le header
  const stats = { pending: documents.filter(d => d.status === 'pending_validation').length };

  // ── Style constants ──
  const STATUS_CFG = {
    draft:              { dot: 'var(--fg-subtle)',  label: t('Brouillon'),     cls: 'ged-badge-neutral' },
    pending:            { dot: 'var(--warning)',     label: t('En validation'), cls: 'ged-badge-warning' },
    pending_validation: { dot: 'var(--warning)',     label: t('En validation'), cls: 'ged-badge-warning' },
    approved:           { dot: 'var(--success)',     label: t('Approuvé'),      cls: 'ged-badge-success' },
    rejected:           { dot: 'var(--danger)',      label: t('Rejeté'),        cls: 'ged-badge-danger'  },
    in_progress:        { dot: 'var(--brand)',       label: t('En cours'),      cls: 'ged-badge-brand'   },
  };
  const VISIBILITY_CFG = {
    personal: { label: t('Personnel'), cls: 'ged-badge-neutral' },
    service:  { label: t('Service'),   cls: 'ged-badge-brand'   },
  };
  const btnPrimary = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 'var(--radius-2)', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, border: 'none', cursor: 'pointer', textDecoration: 'none' };
  const btnOutline = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, border: '1px solid var(--border)', cursor: 'pointer' };
  const btnDanger  = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 'var(--radius-2)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13, border: '1px solid var(--danger-soft)', cursor: 'pointer' };
  const btnSmall   = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '5px 10px', borderRadius: 'var(--radius-2)', background: 'var(--brand)', color: '#fff', fontSize: 12, fontWeight: 600, border: 'none', cursor: 'pointer' };
  const iconBtn    = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 6, borderRadius: 'var(--radius-2)', background: 'var(--surface-2)', border: '1px solid var(--border)', cursor: 'pointer', color: 'var(--fg-muted)' };
  const thStyle    = { padding: '10px 14px', fontSize: 11, fontWeight: 600, color: 'var(--fg-muted)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: '0.4px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' };
  const tdStyle    = { padding: '10px 14px', verticalAlign: 'middle' };
  const selectStyle = { height: 34, padding: '0 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none', cursor: 'pointer' };
  const segActive  = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 'var(--radius-2)', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg)', fontSize: 13, fontWeight: 500, cursor: 'pointer', boxShadow: 'var(--shadow-1)' };
  const segIdle    = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 'var(--radius-2)', background: 'transparent', border: '1px solid transparent', color: 'var(--fg-muted)', fontSize: 13, cursor: 'pointer' };

  if (premierChargement) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
      <Loader size={24} color="var(--fg-muted)" className="animate-spin" />
    </div>
  );

  return (
    <div className="stats-page animate-pageFade" style={{ maxWidth: 1100 }}>

      {/* Header */}
      <div className="stats-header" style={{ marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--fg)', margin: 0, letterSpacing: '-0.3px' }}>{t('Documents')}</h1>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 3 }}>{t('{{total}} documents · {{pending}} en validation', { total: totalDocuments, pending: stats.pending })}</div>
        </div>
        <div className="stats-actions">
          <button onClick={exportCSV} style={btnOutline}>{t('Exporter CSV')}</button>
          <Link to="/upload" style={btnPrimary}>{t('+ Nouveau document')}</Link>
        </div>
      </div>

      {/* Mes documents / Reçus */}
      <div style={{ display: 'flex', background: 'var(--surface-2)', borderRadius: 'var(--radius-2)', padding: 3, gap: 2, marginBottom: 14, width: 'fit-content' }}>
        <button onClick={() => setScope('mine')} style={scope === 'mine' ? segActive : segIdle}>
          <FileText size={13} /> {t('Mes documents')}
        </button>
        <button onClick={() => { setScope('received'); loadReceived(); }} style={scope === 'received' ? segActive : segIdle}>
          <Inbox size={13} /> {t('Reçus')}
          {received.unread > 0 && <span style={{ marginLeft: 2, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: 'var(--warning)', color: '#fff', fontSize: 10, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{received.unread}</span>}
        </button>
      </div>

      {/* Documents reçus */}
      {scope === 'received' && (
        received.loading && received.list.length === 0 ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Loader className="animate-spin" size={20} color="var(--brand)" /></div>
        ) : received.list.length === 0 ? (
          <div className="ged-card" style={{ padding: 40, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
            <Inbox size={32} color="var(--fg-subtle)" style={{ marginBottom: 12 }} />
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--fg)', marginBottom: 4 }}>{t('Aucun document reçu')}</p>
            <p style={{ fontSize: 13, color: 'var(--fg-muted)', margin: 0 }}>{t('Les documents validés que d’autres personnes vous transmettent apparaîtront ici.')}</p>
          </div>
        ) : (
          <div className="ged-card" style={{ overflow: 'hidden', marginBottom: 20 }}>
            {received.list.map((tr, i) => (
              <button key={tr.id} type="button" onClick={() => openReceived(tr)} className="rcv-row"
                style={{ borderBottom: i < received.list.length - 1 ? '1px solid var(--surface-3)' : 'none', background: tr.readAt ? 'var(--surface)' : 'var(--brand-soft)' }}>
                <span className="rcv-dot" style={{ background: tr.readAt ? 'transparent' : 'var(--brand)' }} />
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: tr.readAt ? 500 : 700, color: 'var(--fg)', overflowWrap: 'anywhere' }}>{tr.document?.title}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
                    {t('De {{name}}', { name: tr.from || '—' })} · {formatDate(tr.sentAt)}
                    {tr.document?.category ? ` · ${t(tr.document.category)}` : ''}
                  </span>
                  {tr.message && <span style={{ display: 'block', fontSize: 13, color: 'var(--fg)', marginTop: 6, fontStyle: 'italic' }}>« {tr.message} »</span>}
                </span>
                <Eye size={15} color="var(--fg-muted)" style={{ flexShrink: 0 }} />
              </button>
            ))}
          </div>
        )
      )}

      {/* Barre de filtres (une seule ligne) */}
      <div className={`dl-filters${scope === 'received' ? ' is-hidden' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {/* Segmented view switcher : Table / Grille */}
        <div className="dl-f-view" style={{ display: 'flex', background: 'var(--surface-2)', borderRadius: 'var(--radius-2)', padding: 3, gap: 2 }}>
          <button onClick={() => setViewMode('list')} style={viewMode === 'list' ? segActive : segIdle}>
            <LayoutList size={13} /> {t('Table')}
          </button>
          <button onClick={() => setViewMode('grid')} style={viewMode === 'grid' ? segActive : segIdle}>
            <LayoutGrid size={13} /> {t('Grille')}
          </button>
        </div>
        {/* Search */}
        <div className="dl-f-search" style={{ position: 'relative', flex: 1, minWidth: 200 }}>
          {loading
            ? <Loader size={13} className="animate-spin" aria-label={t('Recherche en cours…')} style={{ position: 'absolute', left: 10, top: 'calc(50% - 6.5px)', color: 'var(--brand)', pointerEvents: 'none' }} />
            : <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-subtle)', pointerEvents: 'none' }} />}
          <input
            type="text"
            placeholder={t('Titre, catégorie…')}
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            style={{ width: '100%', paddingLeft: 32, paddingRight: 10, height: 34, border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
          />
          {searchInput && (
            <button onClick={() => setSearchInput('')} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-subtle)' }}>
              <X size={12} />
            </button>
          )}
        </div>
        {/* Chip statut */}
        <select className="dl-f-half" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={selectStyle}>
          <option value="all">{t('Statut : tous')}</option>
          <option value="draft">{t('Brouillon')}</option>
          <option value="pending_validation">{t('En validation')}</option>
          <option value="approved">{t('Approuvé')}</option>
          <option value="rejected">{t('Rejeté')}</option>
        </select>
        {/* Chip catégorie */}
        <select className="dl-f-half" value={filterCategory} onChange={e => setFilterCategory(e.target.value)} style={selectStyle}>
          <option value="all">{t('Type : tous')}</option>
          {categories.map(c => <option key={c} value={c}>{t(c)}</option>)}
        </select>
        {/* Signé par : quel que soit le statut du document */}
        {signataires.length > 0 && (
          <select className="dl-f-half" value={filterSignataire} onChange={e => setFilterSignataire(e.target.value)} style={{ ...selectStyle, maxWidth: 190 }} aria-label={t('Signé par')}>
            <option value="all">{t('Signé par : tous')}</option>
            {signataires.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
        )}
        {/* Date from - to (compact) */}
        <input className="dl-f-date" type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} style={{ ...selectStyle, width: 130 }} aria-label={t('Du')} />
        <span className="dl-f-arrow" style={{ color: 'var(--fg-subtle)', fontSize: 12 }}>→</span>
        <input className="dl-f-date" type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} style={{ ...selectStyle, width: 130 }} aria-label={t('Au')} />
        {activeFilterCount > 0 && (
          <button onClick={resetAllFilters} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 'var(--radius-full)', background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none', cursor: 'pointer', fontSize: 12 }}>
            <X size={11} /> {t('Effacer')}
          </button>
        )}
      </div>

      {/* Layout 2 colonnes : main (3/4) + sidebar templates (1/4) */}
      <div className={`doclist-2col${scope === 'received' ? ' is-hidden' : ''}`}>
        <div aria-busy={loading} style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.15s' }}>

          {/* Bulk action bar */}
          {selectedIds.length > 0 && (
            <div className="ged-card animate-fadeIn" style={{ padding: '10px 14px', marginBottom: 12, background: 'var(--brand-soft)', borderColor: 'var(--brand-soft-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--brand-fg)', fontWeight: 500 }}>
                  <b>{selectedIds.length}</b> {t('sélectionné(s)')}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={handleBulkArchive} disabled={bulkLoading} style={btnOutline}>{t('Archiver')}</button>
                  <button onClick={handleBulkDelete} disabled={bulkLoading} style={btnDanger}>{t('Supprimer')}</button>
                  <button onClick={clearSelection} style={btnOutline}><X size={12} /></button>
                </div>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div style={{ padding: '10px 14px', marginBottom: 12, background: 'var(--danger-soft)', color: 'var(--danger)', borderRadius: 'var(--radius-3)', fontSize: 13 }}>{error}</div>
          )}

          {/* TABLE VIEW */}
          {viewMode === 'list' && totalDocuments > 0 && (
            <div className="ged-card" style={{ overflow: 'hidden' }}>
              <table className="dl-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--surface-2)' }}>
                    <th style={thStyle}><input type="checkbox" checked={pagedDocuments.length > 0 && selectedIds.length === pagedDocuments.length} onChange={toggleSelectAll} /></th>
                    <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => handleSort('title')}>{t('Document')} {sortConfig.key === 'title' ? (sortConfig.dir === 'asc' ? '↑' : '↓') : ''}</th>
                    <th style={thStyle}>{t('Type')}</th>
                    <th style={thStyle}>{t('Statut')}</th>
                    <th style={thStyle}>{t('Auteur')}</th>
                    <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => handleSort('createdAt')}>{t('Date')} {sortConfig.key === 'createdAt' ? (sortConfig.dir === 'asc' ? '↑' : '↓') : ''}</th>
                    <th style={thStyle}>{t('Workflow')}</th>
                    <th style={thStyle}></th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDocuments.map(doc => {
                    const st = STATUS_CFG[doc.status] || STATUS_CFG.draft;
                    const isSelected = selectedIds.includes(doc.id);
                    const wfApproved = doc.workflows?.filter(w => w.status === 'approved').length ?? 0;
                    const wfTotal = doc.workflows?.length ?? 0;
                    const hasWf = ['pending_validation', 'in_progress', 'approved', 'rejected'].includes(doc.status);
                    return (
                      <React.Fragment key={doc.id}>
                        <tr
                          style={{ background: isSelected ? 'var(--brand-soft)' : 'var(--surface)', borderBottom: '1px solid var(--surface-3)', cursor: 'pointer', transition: 'background 0.1s' }}
                          onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = 'var(--surface-2)'; }}
                          onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = 'var(--surface)'; }}
                          onClick={() => setViewingDocument(doc)}
                        >
                          <td className="dl-td-check" style={tdStyle} onClick={e => e.stopPropagation()}><input type="checkbox" checked={isSelected} onChange={() => toggleSelect(doc.id)} /></td>
                          <td className="dl-td-doc" style={{ ...tdStyle, maxWidth: 300 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <button onClick={e => { e.stopPropagation(); toggleFav(doc.id); }} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: isFav(doc.id) ? '#FBBF24' : 'var(--fg-subtle)' }}>
                                <Star size={13} fill={isFav(doc.id) ? '#FBBF24' : 'none'} />
                              </button>
                              <div style={{ minWidth: 0 }}>
                                <div className="dl-title" style={{ fontWeight: 600, fontSize: 13, color: 'var(--fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.title}</div>
                                {doc.status === 'rejected' && <RejectionLine doc={doc} />}
                                {doc.receivedAt && (
                                  <div className="dl-received" title={t('Transmis par {{name}}', { name: doc.receivedFrom || '—' })}>
                                    <Inbox size={10} /> {t('Reçu le {{date}} de {{name}}', { date: formatDate(doc.receivedAt), name: doc.receivedFrom || '—' })}
                                  </div>
                                )}
                                {doc.fileSize ? <div style={{ fontSize: 11, color: 'var(--fg-subtle)' }}>{formatSize(doc.fileSize)}</div> : null}
                              </div>
                            </div>
                          </td>
                          <td className="dl-td-meta" style={tdStyle}>
                            {doc.category && <span className="ged-badge ged-badge-neutral" style={{ fontSize: 11 }}>{t(doc.category)}</span>}
                            {doc.visibility && (
                              <span className={`ged-badge ${VISIBILITY_CFG[doc.visibility]?.cls || 'ged-badge-neutral'}`} style={{ fontSize: 11, marginLeft: 4 }}>
                                {VISIBILITY_CFG[doc.visibility]?.label || doc.visibility}
                              </span>
                            )}
                          </td>
                          <td className="dl-td-meta" style={tdStyle}>
                            <span className={`ged-badge ${st.cls}`} style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.dot, display: 'inline-block', flexShrink: 0 }} />
                              {st.label}
                            </span>
                          </td>
                          <td className="dl-td-meta" style={{ ...tdStyle, fontSize: 12, color: 'var(--fg-muted)' }}>
                            {doc.uploadedBy ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName[0]}.` : '—'}
                          </td>
                          <td className="dl-td-date" style={{ ...tdStyle, fontSize: 12, color: 'var(--fg-muted)', fontFamily: 'var(--font-mono)' }}>
                            {formatDate(doc.createdAt)}
                          </td>
                          <td className="dl-td-wf" style={tdStyle}>
                            {doc.status === 'rejected' ? (
                              <RejectionActions
                                canRelance={doc.userId === user?.id || ['admin', 'superadmin'].includes(user?.role)}
                                onDetails={() => setWfDetails({ doc, relance: false })}
                                onRelance={() => setWfDetails({ doc, relance: true })} />
                            ) : hasWf && (
                              <button onClick={e => toggleWorkflow(doc.id, e)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--fg-muted)' }}>
                                {wfApproved}/{wfTotal}
                              </button>
                            )}
                          </td>
                          <td className="dl-td-actions" style={{ ...tdStyle, textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
                              <button onClick={() => setViewingDocument(doc)} style={iconBtn} title={t('Voir')}><Eye size={14} /></button>
                              <button onClick={() => handleOpenSubmitModal(doc)} disabled={doc.status !== 'draft'} style={{ ...iconBtn, opacity: doc.status !== 'draft' ? 0.3 : 1 }} title={t('Soumettre')}><Send size={14} /></button>
                              <button onClick={() => handleArchive(doc)} style={iconBtn} title={t('Archiver')}><Archive size={14} /></button>
                              <button onClick={() => handleDelete(doc.id)} style={{ ...iconBtn, color: 'var(--danger)' }} title={t('Supprimer')}><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                        {hasWf && doc.status !== 'rejected' && expandedWorkflows.has(doc.id) && (
                          <tr className="dl-wf-row" style={{ background: 'var(--surface-2)' }}>
                            <td colSpan={8} style={{ padding: '12px 18px' }}>
                              <WorkflowProgress
                                workflows={doc.workflows}
                                documentStatus={doc.status}
                                documentId={doc.id}
                                submittedBy={doc.userId}
                                isAdmin={['admin','superadmin'].includes(user?.role)}
                                onReassign={['admin','superadmin'].includes(user?.role) ? handleOpenReassign : null}
                                onRelanced={() => loadDocuments(currentPage)}
                                hideDiscussion={doc.status !== 'rejected'}
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* GRID VIEW */}
          {viewMode === 'grid' && totalDocuments > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
              {pagedDocuments.map((doc) => {
                const st = STATUS_CFG[doc.status] || STATUS_CFG.draft;
                const isSelected = selectedIds.includes(doc.id);
                const hasWf = ['pending_validation', 'in_progress', 'approved', 'rejected'].includes(doc.status);
                const wfApproved = doc.workflows?.filter(w => w.status === 'approved').length ?? 0;
                const wfTotal = doc.workflows?.length ?? 0;
                const FILE_TYPES = { 'application/pdf': 'PDF', 'application/msword': 'Word', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word', 'image/jpeg': 'JPEG', 'image/png': 'PNG' };
                const fileTypeLabel = FILE_TYPES[doc.fileType] || doc.fileType?.split('/')[1]?.toUpperCase() || 'PDF';
                return (
                  <div key={doc.id} className="ged-card" style={{ overflow: 'hidden', cursor: 'pointer', borderColor: isSelected ? 'var(--brand)' : 'var(--border)', position: 'relative', display: 'flex', flexDirection: 'column' }} onClick={() => setViewingDocument(doc)}>
                    {/* Thumbnail area */}
                    <div style={{ height: 150, flexShrink: 0, background: 'var(--surface-3)', borderBottom: '1px solid var(--border)', position: 'relative' }}>
                      <DocumentThumbnail doc={doc}
                        label={[fileTypeLabel, doc.metadata?.pageCount > 1 ? t('{{count}} p.', { count: doc.metadata.pageCount }) : null, doc.category ? t(doc.category) : null].filter(Boolean).join(' · ')} />
                      {doc.metadata?.manualSignature && (
                        <span title={t('Document signé : verrouillé')} style={{ position: 'absolute', top: 8, right: 8, zIndex: 2, display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, color: '#fff', background: 'rgba(22,163,74,.9)', borderRadius: 6, padding: '2px 7px' }}>
                          <Lock size={10} /> {t('Signé')}
                        </span>
                      )}
                      {/* Checkbox overlay */}
                      <div
                        onClick={e => { e.stopPropagation(); toggleSelect(doc.id); }}
                        style={{
                          position: 'absolute', top: 8, left: 8,
                          width: 18, height: 18, borderRadius: 4,
                          border: `2px solid ${isSelected ? 'var(--brand)' : 'rgba(255,255,255,0.5)'}`,
                          background: isSelected ? 'var(--brand)' : 'rgba(0,0,0,0.3)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          cursor: 'pointer', zIndex: 2,
                        }}
                      >
                        {isSelected && <Check size={11} color="#fff" />}
                      </div>
                    </div>
                    <div style={{ padding: '10px 12px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--fg)', marginBottom: 4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{doc.title}</div>
                      <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 8 }}>
                        {doc.category ? `${t(doc.category)} · ` : ''}{formatDate(doc.createdAt)}
                      </div>
                      {doc.receivedAt && (
                        <div className="dl-received" style={{ marginBottom: 8 }}>
                          <Inbox size={10} /> {t('Reçu le {{date}} de {{name}}', { date: formatDate(doc.receivedAt), name: doc.receivedFrom || '—' })}
                        </div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          <span className={`ged-badge ${st.cls}`} style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <span style={{ width: 5, height: 5, borderRadius: '50%', background: st.dot, display: 'inline-block' }} />
                            {st.label}
                          </span>
                          {doc.visibility && (
                            <span className={`ged-badge ${VISIBILITY_CFG[doc.visibility]?.cls || 'ged-badge-neutral'}`} style={{ fontSize: 11 }}>
                              {VISIBILITY_CFG[doc.visibility]?.label || doc.visibility}
                            </span>
                          )}
                        </div>
                        <button onClick={e => { e.stopPropagation(); toggleFav(doc.id); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: isFav(doc.id) ? '#FBBF24' : 'var(--fg-subtle)', padding: 0 }}>
                          <Star size={13} fill={isFav(doc.id) ? '#FBBF24' : 'none'} />
                        </button>
                      </div>
                      {hasWf && wfTotal > 0 && (
                        <WorkflowBar approved={doc.status === 'approved' ? wfTotal : wfApproved} total={wfTotal} status={doc.status} />
                      )}
                      {/* Rejet : résumé compact (la carte garde la hauteur des autres) ; détail dans « Détails » */}
                      {doc.status === 'rejected' && (
                        <RejectionSummary doc={doc}
                          canRelance={doc.userId === user?.id || ['admin', 'superadmin'].includes(user?.role)}
                          onDetails={() => setWfDetails({ doc, relance: false })}
                          onRelance={() => setWfDetails({ doc, relance: true })} />
                      )}
                      <div style={{ display: 'flex', gap: 4, marginTop: 'auto' }} onClick={e => e.stopPropagation()}>
                        <button onClick={() => setViewingDocument(doc)} style={{ ...btnSmall, flex: 1 }}>{t('Voir')}</button>
                        <button onClick={() => handleOpenSubmitModal(doc)} disabled={doc.status !== 'draft'} style={{ ...iconBtn, opacity: doc.status !== 'draft' ? 0.3 : 1 }}><Send size={13} /></button>
                        <button onClick={() => handleArchive(doc)} style={iconBtn}><Archive size={13} /></button>
                        <button onClick={() => handleDelete(doc.id)} style={{ ...iconBtn, color: 'var(--danger)' }}><Trash2 size={13} /></button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Empty state */}
          {totalDocuments === 0 && !loading && (
            <div className="ged-card" style={{ padding: 40, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              <FileText size={32} color="var(--fg-subtle)" style={{ marginBottom: 12 }} />
              <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--fg)', marginBottom: 4 }}>{t('Aucun document trouvé')}</p>
              <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 16 }}>
                {activeFilterCount > 0 ? t('Aucun résultat pour ces filtres.') : t('Commencez par uploader un document.')}
              </p>
              {activeFilterCount > 0
                ? <button onClick={resetAllFilters} style={btnOutline}>{t('Effacer les filtres')}</button>
                : <Link to="/upload" style={btnPrimary}>{t('Uploader un document')}</Link>
              }
            </div>
          )}

          {/* Pagination */}
          <Pagination page={safePage} totalPages={totalPages} total={totalDocuments} pageSize={PAGE_SIZE}
            pageSizeOptions={GRID_PAGE_SIZE_OPTIONS}
            onPageChange={setCurrentPage} onPageSizeChange={(n) => { setPageSize(n); setCurrentPage(1); }}
            style={{ marginTop: 12 }} />
        </div>

        {/* SIDEBAR — Templates */}
        <div className="ged-card doclist-sidebar" style={{ padding: 0, overflow: 'hidden', position: 'sticky', top: 72 }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--fg)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <FilePlus size={14} color="var(--brand)" /> {t('Nouveau document')}
              </h3>
              <div style={{ display: 'flex', gap: 2 }}>
                {['admin','superadmin'].includes(user?.role) && (
                  <button onClick={() => setShowPermissionsModal(true)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', padding: 4 }} title={t('Gérer les permissions')}>
                    <Settings size={13} />
                  </button>
                )}
                {canManageMissionMeals && (
                  <button onClick={() => setShowMissionMealModal(true)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', padding: 4 }} title={t('Indemnités de mission')}>
                    <Coffee size={13} />
                  </button>
                )}
              </div>
            </div>
            <div style={{ position: 'relative' }}>
              <Search size={12} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-subtle)', pointerEvents: 'none' }} />
              <input
                type="text"
                placeholder={t('Rechercher un modèle…')}
                value={searchValidatorTerm}
                onChange={e => setSearchValidatorTerm(e.target.value)}
                style={{ width: '100%', paddingLeft: 28, height: 32, border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface-2)', color: 'var(--fg)', fontSize: 12, outline: 'none', boxSizing: 'border-box' }}
              />
            </div>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: '6px 8px', maxHeight: 'calc(100vh - 280px)', overflowY: 'auto' }}>
            {sidebarTemplates
              .filter(t => t.hasAccess && (!searchValidatorTerm || t.templateName.toLowerCase().includes(searchValidatorTerm.toLowerCase())))
              .map(tpl => {
                const name = tpl.templateName;
                const icon = TEMPLATE_ICONS[name] || '📄';
                const itemStyle = { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 'var(--radius-2)', cursor: 'pointer', textDecoration: 'none', fontSize: 12.5, color: 'var(--fg)', width: '100%', border: 'none', background: 'none', textAlign: 'left' };
                if (name === 'Demande de travaux') return (
                  <li key={name}>
                    <Link to="/create-work-request" style={{ ...itemStyle, color: 'var(--brand)', fontWeight: 500 }} onMouseEnter={e => e.currentTarget.style.background = 'var(--brand-soft)'} onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                      <span>{icon}</span><span>{t(name)}</span>
                    </Link>
                  </li>
                );
                if (tpl.isRestricted) return (
                  <li key={name}>
                    <Link to="/create-from-template" state={{ templateName: name }} style={{ ...itemStyle, color: 'var(--brand)', fontWeight: 500 }} onMouseEnter={e => e.currentTarget.style.background = 'var(--brand-soft)'} onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                      <span>{icon}</span>
                      <span style={{ flex: 1 }}>{t(name)}</span>
                      <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 4, background: 'var(--brand-soft)', color: 'var(--brand)', fontWeight: 700, letterSpacing: '0.5px' }}>PRO</span>
                    </Link>
                  </li>
                );
                return (
                  <li key={name}>
                    <Link to="/create-from-template" state={{ templateName: name }} style={itemStyle} onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'} onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                      <span>{icon}</span><span>{t(name)}</span>
                    </Link>
                  </li>
                );
              })}
            {sidebarTemplates.filter(t => t.hasAccess).length === 0 && (
              <li style={{ padding: '16px', textAlign: 'center', fontSize: 12, color: 'var(--fg-muted)' }}>{t('Aucun modèle disponible')}</li>
            )}
            {/* Formulaires Form Builder publiés */}
            {publishedForms.filter(f => !searchValidatorTerm || f.title.toLowerCase().includes(searchValidatorTerm.toLowerCase())).length > 0 && (
              <>
                <li style={{ padding: '10px 10px 4px', fontSize: 10, fontWeight: 700, color: 'var(--fg-subtle)', textTransform: 'uppercase', letterSpacing: '0.6px', marginTop: 4 }}>
                  {t('Formulaires')}
                </li>
                {publishedForms
                  .filter(f => !searchValidatorTerm || f.title.toLowerCase().includes(searchValidatorTerm.toLowerCase()))
                  .map(f => {
                    const itemStyle = { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 'var(--radius-2)', cursor: 'pointer', textDecoration: 'none', fontSize: 12.5, color: 'var(--fg)', width: '100%', border: 'none', background: 'none', textAlign: 'left' };
                    return (
                      <li key={f.id}>
                        <Link to={`/forms/${f.id}/fill`} style={itemStyle} onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'} onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                          <span>📋</span><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title}</span>
                        </Link>
                      </li>
                    );
                  })}
              </>
            )}
          </ul>
        </div>
      </div>

      {/* Submit Workflow Modal */}
      {showSubmitModal && ReactDOM.createPortal(
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 9000 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 'var(--radius-3)', boxShadow: 'var(--shadow-3)', maxWidth: 640, width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--fg)', margin: 0 }}>{t('Soumettre au workflow')}</h2>
              <button onClick={handleCloseSubmitModal} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)' }}><X size={24} /></button>
            </div>
            <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
              <p style={{ fontSize: 13, color: 'var(--fg)', margin: 0 }}>{t('Document :')} <span style={{ fontWeight: 500 }}>{documentToSubmit?.title}</span></p>

              {/* Ordre de mission / Pièce de caisse : circuit auto + choix du titulaire si plusieurs */}
              {isServerChainCategory(documentToSubmit?.category) && (
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 10 }}>{t('Circuit de validation')}</label>
                  {loadingUsers ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}><Loader className="animate-spin" style={{ color: 'var(--brand)' }} /></div>
                  ) : omPreview?.error ? (
                    <div style={{ padding: 14, background: 'var(--danger-soft)', border: '1px solid var(--danger)', borderRadius: 'var(--radius-2)', fontSize: 13, color: 'var(--danger)' }}>{omPreview.error}</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {(omPreview?.steps || []).map((step, index) => (
                        <div key={step.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 'var(--radius-2)' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, background: 'var(--brand)', color: '#fff', borderRadius: '50%', fontWeight: 700, fontSize: 12, flexShrink: 0 }}>{index + 1}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{step.label}</div>
                            {step.posteCode && step.needsSelection ? (
                              <select
                                value={omSelections[step.posteCode] || ''}
                                onChange={e => setOmSelections(prev => ({ ...prev, [step.posteCode]: e.target.value }))}
                                style={{ marginTop: 4, width: '100%', height: 32, border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, padding: '0 8px' }}
                              >
                                <option value="">{t('— Choisir —')}</option>
                                {step.holders.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                              </select>
                            ) : (
                              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg)' }}>{step.holders.find(h => h.id === (omSelections[step.posteCode] || step.chosenId))?.name || step.holders[0]?.name}</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Modeles de workflow predéfinis */}
              {workflowTemplates.length > 0 && (
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 8 }}>{t('Utiliser un modele')}</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {workflowTemplates.map(tpl => (
                      <button
                        key={tpl.id}
                        onClick={() => applyWorkflowTemplate(tpl)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', fontSize: 12, fontWeight: 500, background: 'var(--brand-soft)', color: 'var(--brand)', border: '1px solid var(--brand-soft)', borderRadius: 'var(--radius-2)', cursor: 'pointer' }}
                        title={tpl.description || ''}
                      >
                        <LayoutGrid size={14} />
                        {tpl.name}
                        <span style={{ color: 'var(--fg-muted)' }}>({(tpl.validators || []).length})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ display: isServerChainCategory(documentToSubmit?.category) ? 'none' : undefined }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 10 }}>{t("Sélectionnez les validateurs (dans l'ordre)")}</label>
                {loadingUsers
                  ? <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}><Loader className="animate-spin" style={{ color: 'var(--brand)' }} /></div>
                  : availableUsers.length === 0 && !searchValidatorTerm
                    ? <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '24px 0', background: 'var(--surface-2)', borderRadius: 'var(--radius-3)' }}>
                        <AlertCircle style={{ marginBottom: 8, color: 'var(--fg-subtle)' }} size={32} />
                        <p style={{ color: 'var(--fg)', fontSize: 13, margin: 0 }}>{t('Aucun validateur disponible')}</p>
                      </div>
                    : <>
                      <div style={{ position: 'relative', marginBottom: 10 }}>
                        <Search style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-subtle)', pointerEvents: 'none' }} size={16} />
                        <input
                          type="text"
                          placeholder={t('Rechercher par nom, rôle ou email...')}
                          value={searchValidatorTerm}
                          onChange={(e) => setSearchValidatorTerm(e.target.value)}
                          style={{ width: '100%', paddingLeft: 34, paddingRight: 12, height: 36, border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', padding: 10 }}>
                        {filteredAvailableUsers.length > 0
                          ? filteredAvailableUsers.map((u) => (
                            <div
                              key={u.id}
                              onClick={() => addValidator(u.id)}
                              style={{ padding: 10, borderRadius: 'var(--radius-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: selectedValidators.includes(u.id) ? 'var(--brand-soft)' : 'var(--surface-2)', border: selectedValidators.includes(u.id) ? '2px solid var(--brand)' : '1px solid var(--border)' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--fg)' }}>
                                <User size={18} />
                                <div>
                                  <div style={{ fontWeight: 500, fontSize: 13 }}>{u.firstName} {u.lastName}</div>
                                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{u.role}</div>
                                </div>
                              </div>
                              {selectedValidators.includes(u.id) && <Check size={18} style={{ color: 'var(--brand)' }} />}
                            </div>
                          ))
                          : <div style={{ textAlign: 'center', padding: '12px 0', color: 'var(--fg-muted)', fontSize: 13 }}>
                              {searchValidatorTerm ? t("Aucun validateur trouvé pour cette recherche.") : t("Aucun validateur disponible.")}
                            </div>
                        }
                      </div>
                    </>
                }
              </div>
              {selectedValidators.length > 0 && (
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 10 }}>{t('Ordre de validation')}</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 4 }}>{t('Le premier validateur est celui qui doit agir en premier.')}</div>
                    {selectedValidators.map((userId, index) => (
                      <div key={userId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 10, background: 'var(--brand-soft)', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--fg)' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, background: 'var(--brand)', color: '#fff', borderRadius: '50%', fontWeight: 700, fontSize: 13 }}>{index + 1}</span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 500, fontSize: 13 }}>{getUserNameById(userId)}</div>
                            {showsSignerTitles && (() => {
                              const zone = zoneOfValidator(index);
                              const opts = titleOptions[userId]?.options || [];
                              return (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 3, fontSize: 11, color: 'var(--fg-muted)' }}>
                                  <span>{zone ? t('Signe le cadre {{n}}', { n: zone }) : t('Visa, sans cadre de signature')}</span>
                                  {zone && opts.length > 1 && (
                                    <select value={signerTitles[userId] || opts[0]} onChange={e => setSignerTitles(st => ({ ...st, [userId]: e.target.value }))}
                                      onClick={e => e.stopPropagation()}
                                      style={{ fontSize: 11, padding: '1px 4px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--surface)', color: 'var(--fg)', maxWidth: 220 }}>
                                      {opts.map(o => <option key={o} value={o}>{o}</option>)}
                                    </select>
                                  )}
                                  {zone && opts.length === 1 && <span>· <b style={{ color: 'var(--fg)' }}>{opts[0]}</b></span>}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button onClick={() => moveValidator(index, 'up')} disabled={index === 0} style={{ padding: '2px 6px', color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-2)', opacity: index === 0 ? 0.3 : 1 }}>↑</button>
                          <button onClick={() => moveValidator(index, 'down')} disabled={index === selectedValidators.length - 1} style={{ padding: '2px 6px', color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-2)', opacity: index === selectedValidators.length - 1 ? 0.3 : 1 }}>↓</button>
                          <button onClick={() => removeValidator(userId)} style={{ padding: '2px 6px', color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-2)' }}><X size={14} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 8 }}>{t('Commentaire (optionnel)')}</label>
                <textarea
                  value={submitComment}
                  onChange={(e) => setSubmitComment(e.target.value)}
                  rows={3}
                  placeholder={t('Ajoutez un message...')}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none', resize: 'vertical', boxSizing: 'border-box' }}
                />
              </div>
            </div>
            <div style={{ padding: '16px 24px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button onClick={handleCloseSubmitModal} disabled={submitLoading} style={{ padding: '7px 16px', background: 'var(--surface-2)', color: 'var(--fg)', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', cursor: 'pointer', fontSize: 13 }}>{t('Annuler')}</button>
              {(() => {
                const isServerChainSubmit = isServerChainCategory(documentToSubmit?.category);
                const submitDisabled = submitLoading || (isServerChainSubmit ? (!omPreview || !!omPreview.error) : selectedValidators.length === 0);
                return (
              <button onClick={handleSubmitWorkflow} disabled={submitDisabled} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', background: 'var(--brand)', color: '#fff', border: 'none', borderRadius: 'var(--radius-2)', cursor: 'pointer', fontSize: 13, fontWeight: 600, opacity: submitDisabled ? 0.5 : 1 }}>
                {submitLoading ? <><Loader className="animate-spin" size={14} />{t('Soumission...')}</> : <><Send size={14} />{t('Soumettre')}</>}
              </button>
                );
              })()}
            </div>
          </div>
        </div>,
        document.body
      )}

      {ConfirmModalRenderer}

      {wfDetails && (
        <WorkflowDetailsModal doc={wfDetails.doc} startRelance={wfDetails.relance}
          onClose={() => setWfDetails(null)}
          onRelanced={() => loadDocuments(currentPage)}
          onReassign={handleOpenReassign} />
      )}

      {viewingDocument && (
        <DocumentViewer
          document={viewingDocument}
          onClose={closeViewer}
          onSelectDocument={setViewingDocument}
          documents={sortedDocuments}
          showActions={false}
          onReassign={handleOpenReassign}
        />
      )}

      {viewingDocument && (
        <DocumentDiscussion
          documentId={viewingDocument.id}
          documentTitle={viewingDocument.title}
        />
      )}

      {/* Modal réaffectation workflow */}
      {reassignTask && ReactDOM.createPortal(
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 9000 }}>
          <div style={{ background: 'var(--surface)', borderRadius: 'var(--radius-3)', boxShadow: 'var(--shadow-3)', maxWidth: 440, width: '100%' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--fg)', margin: 0 }}>{t('Réaffecter la tâche')}</h2>
                <p style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>
                  {t('Actuellement :')} <span style={{ fontWeight: 500 }}>{reassignTask.validator?.firstName} {reassignTask.validator?.lastName}</span>
                </p>
              </div>
              <button onClick={() => setReassignTask(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px 20px' }}>
              <div style={{ position: 'relative', marginBottom: 10 }}>
                <Search style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-subtle)', pointerEvents: 'none' }} size={14} />
                <input
                  type="text"
                  value={reassignSearch}
                  onChange={e => setReassignSearch(e.target.value)}
                  placeholder={t('Rechercher un validateur...')}
                  style={{ width: '100%', paddingLeft: 30, paddingRight: 10, height: 34, border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)' }}>
                {reassignValidators
                  .filter(u => {
                    const t = reassignSearch.toLowerCase();
                    return !t || `${u.firstName} ${u.lastName} ${u.email}`.toLowerCase().includes(t);
                  })
                  .map(u => (
                    <button
                      key={u.id}
                      onClick={() => handleConfirmReassign(u.id)}
                      disabled={reassignLoading || u.id === reassignTask.validatorId}
                      style={{ width: '100%', textAlign: 'left', padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', cursor: u.id === reassignTask.validatorId ? 'default' : 'pointer', opacity: (reassignLoading || u.id === reassignTask.validatorId) ? 0.4 : 1 }}
                      onMouseEnter={e => { if (u.id !== reassignTask.validatorId) e.currentTarget.style.background = 'var(--brand-soft)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'none'; }}
                    >
                      <div>
                        <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--fg)', margin: 0 }}>{u.firstName} {u.lastName}</p>
                        <p style={{ fontSize: 11, color: 'var(--fg-muted)', margin: 0 }}>{u.role}</p>
                      </div>
                      {u.id === reassignTask.validatorId && (
                        <span style={{ fontSize: 11, color: 'var(--brand)' }}>{t('Actuel')}</span>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      <TemplatePermissionsModal
        isOpen={showPermissionsModal}
        onClose={() => { setShowPermissionsModal(false); loadTemplatePermissions(); }}
      />
      <MissionMealRatesModal
        isOpen={showMissionMealModal}
        onClose={() => setShowMissionMealModal(false)}
      />
    </div>
  );
};

export default DocumentList;
