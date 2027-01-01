// frontend/src/components/AppShell.jsx
// Shell applicatif — Design System GED (premium SaaS, bleu marine)

import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, FileText, Upload, CheckSquare, BarChart3, LogOut,
  Bell, Users, LayoutGrid, UserPlus, DoorOpen, DollarSign,
  Settings, ChevronDown, Calendar, Kanban, Receipt,
  ShoppingCart, Wrench, Stethoscope, Pill, Shield, Archive, Scissors,
  Search, Sun, Moon, GitBranch, Menu, MoreHorizontal,
  Activity, X, ChevronRight, ClipboardList, Briefcase, Calculator,
  MessageSquare, FileSpreadsheet, Link2, Undo2, Sparkles, Ambulance, HardDrive, Server, Smartphone, BookOpen, Glasses, ScrollText, PackageCheck, UserCog, IdCard, CalendarDays, CalendarClock, Radar,
} from 'lucide-react';
import { workflowAPI, tenantBrandingAPI, usersAPI, authAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import i18n from '../i18n/config';
import GlobalSearch from './GlobalSearch';
import GlobalChatBubble from './GlobalChatBubble';
import useChatUnread from '../hooks/useChatUnread';
import { ReleaseNotesProvider } from './ReleaseNotes';
import { useFestive, Snowfall, Garland, SantaHat } from './Festive';
import { CampaignBadge, CampaignConfetti } from './Campaign';
import toast from 'react-hot-toast';
import { phpAccess } from '../utils/phpAccess';
import { isAndroidApp, changerServeurGed, verifierMiseAJourAndroid } from '../utils/androidApp';
import { hasModule } from '../utils/modules';
import GedMark from './brand/GedMark';

/* ─── Helpers ──────────────────────────────────────────────────────── */

const getRoleLabel = (role) => ({
  user:                 'Utilisateur',
  validator:            'Validateur',
  director:             'Directeur',
  admin:                'Administrateur',
  gardien:              'Gardien',
  agent_accueil_php:    'Point Focal PHP',
  agent_accueil_normal: 'Agent Accueil',
  caissier:             'Caissier',
  chef_de_service:      'Chef de Service',
  dds:                  'Directrice des Soins',
  medical_chief:        'Médecin Chef',
  superadmin:           'Super Administrateur',
}[role] || role);

/* ─── NavItem ──────────────────────────────────────────────────────── */

const NavItem = ({ icon: Icon, label, to, active, badge, urgent, onClick }) => (
  <Link
    to={to || '#'}
    onClick={onClick}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      width: '100%',
      padding: '6px 10px',
      borderRadius: 'var(--radius-2)',
      background: active ? 'var(--surface-2)' : 'transparent',
      color: active ? 'var(--fg)' : 'var(--fg-muted)',
      fontSize: 13,
      fontWeight: active ? 600 : 500,
      cursor: 'pointer',
      textDecoration: 'none',
      transition: 'background 120ms var(--ease), color 120ms var(--ease)',
      position: 'relative',
    }}
    onMouseEnter={e => { if (!active) { e.currentTarget.style.background = 'var(--surface-2)'; e.currentTarget.style.color = 'var(--fg)'; } }}
    onMouseLeave={e => { if (!active) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--fg-muted)'; } }}
  >
    {/* Barre active gauche */}
    {active && (
      <span style={{
        position: 'absolute', left: -10, top: '50%', transform: 'translateY(-50%)',
        width: 3, height: 16, background: 'var(--brand)', borderRadius: '0 2px 2px 0',
      }} />
    )}
    {Icon && <Icon size={16} strokeWidth={1.5} style={{ flexShrink: 0, color: active ? 'var(--brand)' : 'currentColor' }} />}
    <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
    {badge != null && badge > 0 && (
      <span style={{
        fontSize: 10, fontWeight: 700,
        background: urgent ? 'var(--warning)' : (active ? 'var(--surface-3)' : 'var(--surface-3)'),
        color: urgent ? '#fff' : 'var(--fg-muted)',
        borderRadius: 'var(--radius-full)',
        minWidth: 18, height: 18,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        padding: '0 5px',
        fontFamily: 'var(--font-mono)',
      }}>{badge}</span>
    )}
  </Link>
);

/* ─── NavSection ───────────────────────────────────────────────────── */

const NavSection = ({ title, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 1, marginBottom: 16 }}>
    {title && (
      <div style={{
        fontSize: 10.5, fontWeight: 600, color: 'var(--fg-subtle)',
        letterSpacing: '0.06em', textTransform: 'uppercase',
        padding: '0 10px', marginBottom: 4,
        fontFamily: 'var(--font-mono)',
      }}>{title}</div>
    )}
    {children}
  </div>
);

/* ─── Accès + groupes métier (partagés : menu latéral, menu « Plus » mobile) ── */

const makeCanAccess = (user) => (item) => {
  if (!user) return false;
  const isAdmin = user.role === 'admin' || user.role === 'superadmin';
  if (item.superAdminOnly) return user.role === 'superadmin';
  // Module désactivé pour l'établissement (Paramètres › Modules)
  if (item.module && !hasModule(user, item.module)) return false;
  if (item.adminOnly && !isAdmin) return false;
  if (item.kanbanOnly)      return isAdmin || (user.postes || []).includes('kanban');
  if (item.rhOrAdminOnly)   return isAdmin || (user.postes || []).includes('rh');
  if (item.personnelAccess) return isAdmin || (user.postes || []).some(p => ['rh', 'employes_saisie', 'cds'].includes(p));
  if (item.employeesAccess) return isAdmin || (user.postes || []).some(p => ['rh', 'employes_saisie'].includes(p));
  if (item.gardienOnly)     return isAdmin || user.role === 'gardien';
  if (item.accueilOnly)     return isAdmin || ['agent_accueil_php','agent_accueil_normal'].includes(user.role);
  if (item.caisseOnly)      return isAdmin || user.role === 'caissier';
  if (item.managementOnly)  return isAdmin || ['director','dds','medical_chief'].includes(user.role);
  if (item.planningOnly)    return isAdmin || ['director','dds','medical_chief'].includes(user.role) || (user.postes || []).some(p => ['planning','rh'].includes(p));
  if (item.demandeAchatOnly) return isAdmin || ['achat','user'].includes(user.role);
  if (item.gmaoOnly)        return isAdmin || (user.postes || []).includes('gmao');
  if (item.phpOnly)         return phpAccess(user).read; // admins, Point Focal, postes php / php_lecture
  if (item.comptaOnly)      return isAdmin || (user.postes || []).includes('comptable');
  if (item.sageBlOnly)      return user.role === 'superadmin' || !!user.canSeeSageBl;
  // Même règle que le serveur (routes/sageFactures.js) : admins + poste Finances + postes BL
  if (item.sageFacturesOnly) return isAdmin || !!user.canSeeSageBl;
  if (item.caissePharmacieOnly) return user.role === 'superadmin' || !!user.canSeeCaissePharmacie;
  // Même règle que le serveur (utils/commandesFournisseurs.js) : service activé, poste, lecture tous services
  if (item.commandesOnly) return user.role === 'superadmin' || isAdmin || !!user.commandes?.acces;
  if (item.bonsCommandeOnly) return isAdmin || (user.postes || []).includes('bons_commande');
  // Même règle que le serveur : secrétaires (poste dédié), comptables, administrateurs
  if (item.remboursementOnly) return isAdmin || (user.postes || []).some(p => ['remboursement_patient', 'comptable'].includes(p));
  // Même règle que le serveur : le poste seulement (ni admins ni DG sans lui)
  if (item.suiviPcOnly) return user.role === 'superadmin' || (user.postes || []).includes('suivi_pieces_caisse');
  if (item.brouillardOnly) return user.role === 'superadmin' || (user.postes || []).includes('brouillard_caisse');
  if (item.folioOnly) return user.role === 'superadmin' || (user.postes || []).some(p => ['caisse_folio', 'brouillard_caisse'].includes(p));
  // Même règle que le serveur (ventesOptiqueController) : DG, Contrôle Sage, Ventes d'optique
  if (item.optiqueOnly) return user.role === 'superadmin' || (user.postes || []).some(p => ['dg', 'controle_sage', 'ventes_optique'].includes(p));
  if (item.controleSageOnly) return user.role === 'superadmin' || (user.postes || []).includes('controle_sage');
  if (item.fleetOnly)       return !!user.fleet?.hasModule;
  if (item.blocOnly)        return isAdmin || ['director','dds','medical_chief'].includes(user.role) || (user.postes || []).some(p => ['bloc_saisie','bloc_responsable'].includes(p));
  return true;
};

// Groupes métier de la section « Organisation », déjà filtrés selon les droits.
// Dans le menu latéral : sous-menus repliables (un groupe d'une seule entrée
// s'affiche à plat). Dans le menu « Plus » mobile : grille de tuiles colorées.
const buildOrgGroups = (t, user) => {
  return [
    { id: 'admin', color: '#6366F1', icon: Shield, label: t('Administration'), items: [
      { path: '/user-management',    icon: Users,       label: t('Utilisateurs'),       adminOnly: true },
      { path: '/admin/droits-acces', icon: Shield,      label: t("Droits d'accès"),     adminOnly: true },
      { path: '/postes',             icon: Briefcase,   label: t('Postes & Fonctions'), adminOnly: true },
      { path: '/services',           icon: LayoutGrid,  label: t('Services'),           adminOnly: true },
      { path: '/audit-log',          icon: Shield,      label: t("Journal d'audit"),    adminOnly: true },
    ]},
    { id: 'rh', color: '#0D9488', icon: Users, label: t('Ressources humaines'), items: [
      { path: '/rh',                 icon: UserCog,     label: t('Espace RH'),          employeesAccess: true, module: 'personnel' },
      { path: '/rh/personnel',       icon: IdCard,      label: t('Personnel'),          personnelAccess: true, module: 'personnel' },
      { path: '/rh/absences',        icon: CalendarDays, label: t('Absences et congés'), rhOrAdminOnly: true, module: 'personnel' },
      { path: '/rh/echeances',       icon: CalendarClock, label: t('Contrats et échéances'), rhOrAdminOnly: true, module: 'personnel' },
      { path: '/employees',          icon: Users,       label: t('Employés'),           employeesAccess: true, module: 'personnel' },
      { path: '/schedules',          icon: Calendar,    label: t('Plannings'),          planningOnly: true, module: 'plannings' },
    ]},
    { id: 'parametrage', color: '#8B5CF6', icon: LayoutGrid, label: t('Paramétrage'), items: [
      { path: '/workflow-templates', icon: LayoutGrid,    label: t('Modèles workflow'), adminOnly: true },
      { path: '/forms',              icon: ClipboardList, label: t('Formulaires'),      adminOnly: true, module: 'modeles' },
      { path: '/statistiques',       icon: BarChart3,     label: t('Statistiques'),     adminOnly: true, module: 'statistiques' },
    ]},
    { id: 'files', color: '#D97706', icon: DoorOpen, label: t("Files d'attente"), items: [
      { path: '/portail',            icon: UserPlus,    label: t('Portail'),            gardienOnly: true, module: 'affichage' },
      { path: '/accueil',            icon: DoorOpen,    label: t('Accueil'),            accueilOnly: true, module: 'affichage' },
      { path: '/caisse',             icon: DollarSign,  label: t('Caisse'),             caisseOnly: true, module: 'affichage' },
    ]},
    { id: 'finances', color: '#059669', icon: Calculator, label: t('Finances'), items: [
      { path: '/demandes-achat',     icon: ShoppingCart,    label: t("Demandes d'achat"),    demandeAchatOnly: true, module: 'achats' },
      { path: '/commandes-fournisseurs', icon: PackageCheck, label: t('Suivi des commandes'), commandesOnly: true, module: 'commandes' },
      { path: '/compta',             icon: Calculator,      label: t('Comptabilité'),        comptaOnly: true, module: 'compta' },
      { path: '/invoices',           icon: Receipt,         label: t('Factures'),            managementOnly: true, module: 'factures' },
      { path: '/sage-factures-php',  icon: FileSpreadsheet, label: t('Factures PHP (Sage)'), sageFacturesOnly: true, module: 'sage' },
      { path: '/sage-bl-php',        icon: ClipboardList,   label: t('BL PHP en attente'),   sageBlOnly: true, module: 'sage' },
      { path: '/caisse-pharmacie',   icon: Pill,            label: t('Caisse pharmacie'),    caissePharmacieOnly: true, module: 'caisse_pharmacie' },
      { path: '/controle-sage',      icon: FileSpreadsheet, label: t('Contrôle Sage'),       controleSageOnly: true, module: 'sage' },
      { path: '/ventes-optique',     icon: Glasses,         label: t('Ventes d’optique'),    optiqueOnly: true, module: 'sage' },
      { path: '/bons-commande',      icon: ShoppingCart,    label: t('Bons de commande'),    bonsCommandeOnly: true, module: 'sage' },
      { path: '/remboursements',     icon: Undo2,           label: t('Remboursements patients'), remboursementOnly: true, module: 'sage' },
      { path: '/folio-caisse',      icon: ClipboardList,   label: t('Folio de caisse'),      folioOnly: true, module: 'sage' },
      { path: '/brouillard-caisse', icon: BookOpen,        label: t('Brouillard de caisse'), brouillardOnly: true, module: 'sage' },
      { path: '/suivi-pieces-caisse', icon: Link2,          label: t('Suivi des pièces de caisse'), suiviPcOnly: true, module: 'sage' },
    ]},
    { id: 'bloc', color: '#0F766E', icon: Scissors, label: t('Bloc opératoire'), items: [
      { path: '/bloc-operatoire',    icon: Scissors,    label: t('Programme opératoire'), blocOnly: true, module: 'bloc' },
    ]},
    { id: 'php', color: '#DC2626', icon: Stethoscope, label: t('Module PHP'), items: [
      { path: '/php',                icon: Stethoscope, label: t('Module PHP'),         phpOnly: true, module: 'php' },
      { path: '/php/factures',       icon: Receipt,     label: t('Factures PHP'),       phpOnly: true, module: 'php' },
      { path: '/php/pharmacie',      icon: Pill,        label: t('Pharmacie PHP'),      phpOnly: true, module: 'php' },
    ]},
    { id: 'logistique', color: '#0284C7', icon: Ambulance, label: t('Logistique'), items: [
      { path: '/vehicules',          icon: Ambulance,   label: t('Parc véhicules'),     fleetOnly: true, module: 'vehicules' },
    ]},
    { id: 'technique', color: '#EA580C', icon: Wrench, label: t('Technique'), items: [
      { path: '/kanban/MG',          icon: Kanban,      label: t('Suivi technique'),    kanbanOnly: true, module: 'trello' },
      { path: '/gmao',               icon: Wrench,      label: t('GMAO'),               gmaoOnly: true, module: 'gmao' },
    ]},
  ]
    .map(g => ({ ...g, items: g.items.filter(makeCanAccess(user)) }))
    .filter(g => g.items.length > 0);
};

/* ─── NavGroup (sous-menu repliable) ───────────────────────────────── */
// Ouvert d'office si une de ses pages est active ; sinon l'état ouvert/fermé
// choisi par l'utilisateur est mémorisé (localStorage, simple confort).
const NAV_GROUPS_KEY = 'ged.navGroups.open';
const readOpenGroups = () => {
  try { return JSON.parse(localStorage.getItem(NAV_GROUPS_KEY)) || {}; } catch { return {}; }
};

const NavGroup = ({ id, icon: Icon, label, items, isActive }) => {
  const hasActive = items.some(item => isActive(item.path));
  const [open, setOpen] = useState(() => hasActive || !!readOpenGroups()[id]);

  // Navigation vers une page du groupe (ex. via la recherche) → on le déplie
  useEffect(() => { if (hasActive) setOpen(true); }, [hasActive]);

  const toggle = () => {
    setOpen(o => {
      const next = !o;
      try { localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify({ ...readOpenGroups(), [id]: next })); } catch {}
      return next;
    });
  };

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, width: '100%',
          padding: '6px 10px', borderRadius: 'var(--radius-2)', border: 'none',
          background: 'transparent', cursor: 'pointer', textAlign: 'left',
          color: hasActive ? 'var(--fg)' : 'var(--fg-muted)',
          fontSize: 13, fontWeight: hasActive ? 600 : 500, fontFamily: 'inherit',
          transition: 'background 120ms var(--ease), color 120ms var(--ease)',
        }}
        onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-2)'; e.currentTarget.style.color = 'var(--fg)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = hasActive ? 'var(--fg)' : 'var(--fg-muted)'; }}
      >
        {Icon && <Icon size={16} strokeWidth={1.5} style={{ flexShrink: 0, color: hasActive ? 'var(--brand)' : 'currentColor' }} />}
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
        <ChevronRight size={14} strokeWidth={1.5} style={{ flexShrink: 0, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms var(--ease)' }} />
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, margin: '1px 0 4px 17px', paddingLeft: 9, borderLeft: '1px solid var(--border)' }}>
          {items.map(item => (
            <NavItem key={item.path} icon={item.icon} label={item.label} to={item.path} active={isActive(item.path)} badge={item.badge} urgent={item.urgent} />
          ))}
        </div>
      )}
    </div>
  );
};

/* ─── Sidebar ──────────────────────────────────────────────────────── */

const Sidebar = ({ user, onLogout, pendingCount, chatUnread }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const isActive = (path) =>
    location.pathname === path || (path !== '/dashboard' && location.pathname.startsWith(path + '/'));

  const canAccess = makeCanAccess(user);
  const festive = useFestive();

  const orgName = user?.Service?.name
    ? user.Service.name.substring(0, 4).toUpperCase()
    : 'HSJM';

  const orgGroups = buildOrgGroups(t, user);

  // /php est un préfixe de /php/factures et /php/pharmacie, /rh de /rh/personnel :
  // on ne surligne que l'entrée la plus précise
  const isActiveItem = (path) =>
    isActive(path)
    && !(path === '/php' && /^\/php\/(factures|pharmacie)/.test(location.pathname))
    && !(path === '/rh' && /^\/rh\/(personnel|absences|echeances)/.test(location.pathname));

  const superAdminItems = [
    { path: '/salle-de-controle', icon: Radar, label: t('Salle de contrôle'), superAdminOnly: true },
    { path: '/super-admin', icon: Shield, label: t('Clients SaaS'), superAdminOnly: true },
    { path: '/etat-serveur', icon: HardDrive, label: t('État du serveur'), superAdminOnly: true },
    { path: '/journal-systeme', icon: ScrollText, label: t('Journal système'), superAdminOnly: true },
  ].filter(canAccess);

  const initials = ((user?.firstName?.[0] || user?.username?.[0] || '?') + (user?.lastName?.[0] || '')).toUpperCase();

  return (
    <aside style={{
      width: 240,
      flexShrink: 0,
      background: 'var(--surface)',
      borderRight: '1px solid var(--border)',
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden',
    }}>
      {/* ── Brand ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '6px 16px 14px',
        borderBottom: '1px solid var(--border)',
        marginBottom: 6, flexShrink: 0,
      }}>
        <span style={{ position: 'relative', lineHeight: 0 }}>
          <GedMark size={26} />
          {festive.active && <SantaHat size={22} />}
        </span>
        <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.3px', color: 'var(--fg)', lineHeight: 1 }}>GED</div>
        <CampaignBadge user={user} />
        <div style={{ marginLeft: 'auto' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 3,
            padding: '3px 8px', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-2)', fontSize: 11,
            color: 'var(--fg-muted)', cursor: 'pointer',
          }}>
            {orgName} <ChevronDown size={10} />
          </div>
        </div>
      </div>

      {/* ── Recherche ⌘K ── */}
      <div style={{ padding: '0 10px', marginBottom: 8, flexShrink: 0 }}>
        <div
          onClick={() => window.dispatchEvent(new Event('global-search:open'))}
          style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '6px 10px', background: 'var(--surface-2)',
          border: '1px solid transparent', borderRadius: 'var(--radius-2)',
          fontSize: 13, color: 'var(--fg-subtle)', cursor: 'pointer',
        }}>
          <Search size={14} strokeWidth={1.5} />
          <span style={{ flex: 1 }}>{t('Rechercher…')}</span>
          <kbd style={{
            fontFamily: 'var(--font-mono)', fontSize: 10,
            padding: '1px 5px', border: '1px solid var(--border)',
            borderRadius: 4, background: 'var(--surface)', color: 'var(--fg-muted)',
          }}>⌘K</kbd>
        </div>
      </div>

      {/* ── Navigation ── */}
      <div style={{ padding: '0 10px', overflowY: 'auto', flex: 1 }}>
        <NavSection title={t('Travail')}>
          <NavItem icon={Home}        label={t('Tableau de bord')}  to="/dashboard"           active={isActive('/dashboard')} />
          <NavItem icon={FileText}    label={t('Documents')}        to="/documents"            active={isActive('/documents')} />
          <NavItem icon={Upload}      label={t('Upload')}           to="/upload"               active={isActive('/upload')} />
          <NavItem icon={Archive}     label={t('Archives')}         to="/archives"             active={isActive('/archives')} />
          <NavItem icon={CheckSquare}    label={t('Mes tâches')}       to="/my-tasks"             active={isActive('/my-tasks')} badge={pendingCount} urgent={pendingCount > 0} />
          <NavItem icon={GitBranch}      label={t('Workflow')}         to="/workflow-dashboard"   active={isActive('/workflow-dashboard')} />
          {hasModule(user, 'discussion') && (
            <NavItem icon={MessageSquare} label={t('Discussion')}      to="/chat"                 active={isActive('/chat')} badge={chatUnread} urgent={chatUnread > 0} />
          )}
        </NavSection>

        {orgGroups.length > 0 && (
          <NavSection title={t('Organisation')}>
            {orgGroups.map(g => g.items.length === 1 ? (
              <NavItem key={g.id} icon={g.items[0].icon} label={g.items[0].label} to={g.items[0].path} active={isActiveItem(g.items[0].path)} />
            ) : (
              <NavGroup key={g.id} id={g.id} icon={g.icon} label={g.label} items={g.items} isActive={isActiveItem} />
            ))}
          </NavSection>
        )}

        {superAdminItems.length > 0 && (
          <NavSection title={t('Super Admin')}>
            {superAdminItems.map(item => (
              <NavItem key={item.path} icon={item.icon} label={item.label} to={item.path} active={isActive(item.path)} />
            ))}
          </NavSection>
        )}

        <NavSection title={t('Système')}>
          <NavItem icon={Sparkles} label={t('Nouveautés')} to="/nouveautes" active={isActive('/nouveautes')} />
          <NavItem icon={Smartphone} label={t('Application Android')} to="/application-android" active={isActive('/application-android')} />
          <NavItem icon={Settings} label={t('Paramètres')} to="/settings" active={isActive('/settings')} />
        </NavSection>
      </div>

      {/* ── Utilisateur ── */}
      <div style={{ padding: '10px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '8px 10px', borderRadius: 'var(--radius-2)',
        }}>
          <div style={{
            width: 28, height: 28, borderRadius: 'var(--radius-full)',
            background: 'var(--brand)', color: '#fff',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 600, flexShrink: 0,
          }}>{initials}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user?.firstName || user?.username}
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t(getRoleLabel(user?.role))}</div>
          </div>
          {isAndroidApp() && (
            <button
              onClick={changerServeurGed}
              title={`${t('Changer de serveur')} (${window.location.host})`}
              style={{ padding: 4, border: 'none', background: 'transparent', color: 'var(--fg-muted)', cursor: 'pointer', borderRadius: 4 }}
            >
              <Server size={14} />
            </button>
          )}
          <button
            onClick={onLogout}
            title={t('Déconnexion')}
            style={{ padding: 4, border: 'none', background: 'transparent', color: 'var(--fg-muted)', cursor: 'pointer', borderRadius: 4 }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--danger)'; e.currentTarget.style.background = 'var(--danger-soft)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--fg-muted)'; e.currentTarget.style.background = 'transparent'; }}
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
};

/* ─── Topbar ───────────────────────────────────────────────────────── */

const ROUTE_CRUMBS = {
  '/dashboard':           ['Tableau de bord'],
  '/documents':           ['Documents'],
  '/upload':              ['Documents', 'Nouvel upload'],
  '/archives':            ['Archives'],
  '/my-tasks':            ['Mes tâches'],
  '/workflow-dashboard':  ['Workflow'],
  '/settings':            ['Paramètres'],
  '/invoices':            ['Outils', 'Factures'],
  '/statistiques':        ['Statistiques'],
  '/user-management':     ['Organisation', 'Utilisateurs'],
  '/schedules':           ['Organisation', 'Plannings'],
  '/bloc-operatoire':     ['Bloc opératoire', 'Programme opératoire'],
  '/employees':           ['Organisation', 'Employés'],
  '/rh/personnel':        ['Ressources humaines', 'Personnel'],
  '/rh/absences':         ['Ressources humaines', 'Absences et congés'],
  '/rh/echeances':        ['Ressources humaines', 'Contrats et échéances'],
  '/services':            ['Organisation', 'Services'],
  '/audit-log':           ['Organisation', "Journal d'audit"],
  '/admin/droits-acces':  ['Administration', "Droits d'accès"],
  '/etat-serveur':        ['Super Admin', 'État du serveur'],
  '/journal-systeme':     ['Super Admin', 'Journal système'],
  '/workflow-templates':  ['Organisation', 'Modèles workflow'],
  '/forms':               ['Organisation', 'Formulaires'],
  '/portail':             ['Applications', 'Portail'],
  '/accueil':             ['Applications', 'Accueil'],
  '/caisse':              ['Applications', 'Caisse'],
  '/demandes-achat':      ['Applications', "Demandes d'achat"],
  '/compta':              ['Finances', 'Comptabilité'],
  '/kanban':              ['Outils', 'Suivi technique'],
  '/gmao':                ['Outils', 'GMAO'],
  '/vehicules':           ['Logistique', 'Parc véhicules'],
  '/php':                 ['Module PHP'],
  '/php/factures':        ['Module PHP', 'Factures PHP'],
  '/php/pharmacie':       ['Module PHP', 'Registre de pharmacie'],
  '/sage-factures-php':   ['Factures PHP (Sage)'],
  '/sage-bl-php':         ['Finances', 'BL PHP en attente'],
  '/controle-sage':       ['Finances', 'Contrôle Sage'],
  '/ventes-optique':      ['Finances', 'Ventes d’optique'],
  '/commandes-fournisseurs': ['Finances', 'Suivi des commandes'],
  '/suivi-pieces-caisse': ['Finances', 'Suivi des pièces de caisse'],
  '/brouillard-caisse':  ['Finances', 'Brouillard de caisse'],
  '/folio-caisse':       ['Finances', 'Folio de caisse'],
  '/remboursements': ['Finances', 'Remboursements patients'],
  '/caisse-pharmacie':    ['Finances', 'Caisse pharmacie'],
};

const timeAgo = (date) => {
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return i18n.t("à l'instant");
  const m = Math.floor(s / 60); if (m < 60) return i18n.t('il y a {{m}} min', { m });
  const h = Math.floor(m / 60); if (h < 24) return i18n.t('il y a {{h}} h', { h });
  const d = Math.floor(h / 24); return i18n.t('il y a {{d}} j', { d });
};

const Topbar = ({ onToggleSidebar, largeTitle }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { isDarkMode, toggleTheme } = useTheme();
  const { user, updateUser } = useAuth();
  const [search, setSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState([]);
  const [togglingAbsence, setTogglingAbsence] = useState(false);
  const festive = useFestive();
  const notifRef = useRef(null);

  const handleToggleMyAbsence = async () => {
    if (!user?.id) return;
    if (!user.isAbsent && !user.substituteId) {
      toast.error(t("Aucun remplaçant configuré sur votre compte — demandez à un administrateur d'en désigner un avant de vous mettre absent."));
      return;
    }
    setTogglingAbsence(true);
    try {
      const res = await usersAPI.setAbsence(user.id, !user.isAbsent);
      updateUser({ ...user, isAbsent: !user.isAbsent });
      toast.success(res.data.message);
    } catch (err) {
      toast.error(err.response?.data?.message || t('Erreur lors du changement de statut.'));
    } finally {
      setTogglingAbsence(false);
    }
  };

  // Charge les tâches en attente de validation (= notifications actionnables)
  useEffect(() => {
    const load = async () => {
      try {
        const res = await workflowAPI.getMyTasks('pending');
        setNotifs(res.data.tasks || []);
      } catch { /* silencieux */ }
    };
    load();
    const onChange = () => load();
    window.addEventListener('newTask', onChange);
    window.addEventListener('taskUpdate', onChange);
    return () => {
      window.removeEventListener('newTask', onChange);
      window.removeEventListener('taskUpdate', onChange);
    };
  }, []);

  // Fermeture au clic extérieur
  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e) => { if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false); };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [notifOpen]);

  const crumbs = Object.entries(ROUTE_CRUMBS).find(([path]) =>
    location.pathname === path || location.pathname.startsWith(path + '/')
  )?.[1] || ['GED'];

  const handleSearch = (e) => {
    if (e.key === 'Enter' && search.trim()) {
      navigate(`/documents?q=${encodeURIComponent(search.trim())}`);
      setSearch('');
    }
  };

  const iconBtnStyle = {
    width: 32, height: 32, borderRadius: 'var(--radius-2)',
    border: '1px solid transparent', background: 'transparent',
    color: 'var(--fg-muted)', cursor: 'pointer',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    transition: 'background 120ms',
  };

  return (
    <header className={`app-topbar${largeTitle?.hidden ? ' is-condensed' : ''}`} style={{
      height: 53, flexShrink: 0,
      borderBottom: '1px solid var(--border)',
      background: 'var(--surface)',
      display: 'flex', alignItems: 'center',
      padding: '0 24px', gap: 12,
      position: 'sticky', top: 0, zIndex: 20,
    }}>
      {/* Menu toggle (mobile) — le `display` inline du bouton annulerait `lg:hidden`,
          d'où l'enveloppe : sur PC le menu est toujours visible, ce bouton n'y sert pas. */}
      <span className="lg:hidden" style={{ lineHeight: 0 }}>
        <button
          onClick={onToggleSidebar}
          aria-label="Menu"
          style={{ ...iconBtnStyle, border: '1px solid var(--border)' }}
          onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
        >
          <Menu size={15} />
        </button>
      </span>

      {/* Breadcrumb — sur mobile, masqué tant que le grand titre de la page est visible,
          puis affiché en fondu quand il sort de l'écran au défilement (façon iOS) */}
      <div
        className={`topbar-title${largeTitle?.present ? ' has-large-title' : ''}${largeTitle?.hidden ? ' is-condensed' : ''}`}
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--fg-muted)', minWidth: 0 }}>
        {crumbs.map((c, i) => (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {i > 0 && <ChevronRight size={12} style={{ opacity: 0.4 }} />}
            {i === crumbs.length - 1
              ? <strong style={{ color: 'var(--fg)', fontWeight: 600 }}>{t(c)}</strong>
              : <span>{t(c)}</span>}
          </span>
        ))}
      </div>

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Recherche */}
      <div style={{ position: 'relative', width: 220 }} className="hidden md:block">
        <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-muted)', pointerEvents: 'none' }} />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={handleSearch}
          placeholder={t('Rechercher…')}
          style={{
            width: '100%', boxSizing: 'border-box',
            font: '400 12.5px/1 var(--font-sans)',
            padding: '7px 12px 7px 30px',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-2)',
            background: 'var(--surface-2)',
            color: 'var(--fg)', outline: 'none',
            transition: 'border-color 120ms',
          }}
          onFocus={e => { e.currentTarget.style.borderColor = 'var(--brand)'; e.currentTarget.style.background = 'var(--surface)'; }}
          onBlur={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--surface-2)'; }}
        />
      </div>

      {/* Thème */}
      <button
        onClick={toggleTheme}
        title={isDarkMode ? t('Mode clair') : t('Mode sombre')}
        style={iconBtnStyle}
        onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
      >
        {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
      </button>

      {/* Statut présence */}
      <button
        onClick={handleToggleMyAbsence}
        disabled={togglingAbsence}
        title={user?.isAbsent ? t('Absent — cliquer pour repasser en ligne') : t('En ligne — cliquer pour se mettre absent')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          height: 32, padding: '0 10px', borderRadius: 'var(--radius-2)',
          border: '1px solid var(--border)', cursor: togglingAbsence ? 'not-allowed' : 'pointer',
          background: user?.isAbsent ? 'var(--warning-soft)' : 'var(--surface-2)',
          color: user?.isAbsent ? 'var(--warning)' : 'var(--fg-muted)',
          fontSize: 12, fontWeight: 600, opacity: togglingAbsence ? 0.6 : 1,
        }}
      >
        <span style={{
          width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
          background: user?.isAbsent ? 'var(--warning)' : 'var(--success, #2e9e5b)',
        }} />
        <span className="hidden md:inline">{user?.isAbsent ? t('Absent') : t('En ligne')}</span>
      </button>

      {/* Notifications */}
      <div ref={notifRef} style={{ position: 'relative' }}>
        <button
          title={t('Notifications')}
          onClick={() => setNotifOpen(o => !o)}
          style={{ ...iconBtnStyle, position: 'relative' }}
          onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
        >
          <Bell size={15} />
          {notifs.length > 0 && (
            <span style={{
              position: 'absolute', top: 2, right: 2,
              minWidth: 15, height: 15, padding: '0 3px', boxSizing: 'border-box',
              borderRadius: '9999px', background: 'var(--danger, #e5484d)', color: '#fff',
              fontSize: 9, fontWeight: 700, lineHeight: '15px', textAlign: 'center',
              border: '1.5px solid var(--surface)',
            }}>{notifs.length > 9 ? '9+' : notifs.length}</span>
          )}
        </button>

        {notifOpen && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 8px)', right: 0,
            width: 320, maxHeight: 420, overflowY: 'auto',
            background: 'var(--surface)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-3)', boxShadow: 'var(--shadow-3)', zIndex: 50,
          }}>
            <div style={{
              padding: '10px 14px', borderBottom: '1px solid var(--border)',
              fontSize: 13, fontWeight: 700, color: 'var(--fg)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <span>{t('Notifications')}</span>
              <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--fg-muted)' }}>
                {t('{{count}} en attente', { count: notifs.length })}
              </span>
            </div>
            {notifs.length === 0 ? (
              <div style={{ padding: '28px 14px', textAlign: 'center', fontSize: 12.5, color: 'var(--fg-muted)' }}>
                {t('Aucune tâche en attente de validation.')}
              </div>
            ) : (
              notifs.map(n => (
                <button
                  key={n.id}
                  onClick={() => { setNotifOpen(false); navigate(`/documents/${n.documentId}`); }}
                  style={{
                    width: '100%', display: 'block', textAlign: 'left',
                    padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--border)',
                    background: 'transparent', cursor: 'pointer',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fg)', marginBottom: 2 }}>
                    {n.document?.title || t('Document')}
                    {n.isOverdue && <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--danger, #e5484d)' }}>{t('· en retard')}</span>}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {n.document?.uploadedBy ? `${n.document.uploadedBy.firstName} ${n.document.uploadedBy.lastName} · ` : ''}{timeAgo(n.assignedAt)}
                  </div>
                </button>
              ))
            )}
            <button
              onClick={() => { setNotifOpen(false); navigate('/my-tasks'); }}
              style={{
                width: '100%', padding: '10px 14px', border: 'none', background: 'transparent',
                color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {t('Voir toutes mes tâches')}
            </button>
          </div>
        )}
      </div>
      {festive.active && <Garland />}
    </header>
  );
};

/* ─── Mobile bottom tab bar ────────────────────────────────────────── */

const MobileTabBar = ({ pendingCount, onMore }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const isActive = (path) => location.pathname === path || location.pathname.startsWith(path + '/');

  const tabs = [
    { to: '/dashboard',  icon: Home,        label: t('Accueil') },
    { to: '/documents',  icon: FileText,    label: t('Documents') },
    { to: '/my-tasks',   icon: CheckSquare, label: t('Tâches'), badge: pendingCount },
    { to: '/statistiques', icon: BarChart3, label: t('Stats'), module: 'statistiques' },
  ].filter(tab => !tab.module || hasModule(user, tab.module));

  return (
    <nav className="tabbar-pill" aria-label={t('Navigation principale')}>
      {tabs.map(t => {
        const active = isActive(t.to);
        return (
          <Link key={t.to} to={t.to} className={`tabbar-item${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
            <span className="tabbar-icon">
              <t.icon size={20} strokeWidth={active ? 2.2 : 1.6} />
              {t.badge > 0 && <span className="tabbar-badge">{t.badge}</span>}
            </span>
            <span>{t.label}</span>
          </Link>
        );
      })}
      {/* Plus */}
      <button type="button" onClick={onMore} className="tabbar-item">
        <span className="tabbar-icon"><LayoutGrid size={20} strokeWidth={1.6} /></span>
        <span>{t('Plus')}</span>
      </button>
    </nav>
  );
};

/* ─── Mobile "Plus" sheet ──────────────────────────────────────────── */

const MoreSheet = ({ onClose, onNavigate, user }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const isActive = (to) => location.pathname === to || location.pathname.startsWith(to + '/');

  // Glisser vers le bas pour fermer (seulement quand la liste est tout en haut)
  const sheetRef = useRef(null);
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return undefined;
    let debutY = null, ecart = 0, debutT = 0;
    const depart = (e) => {
      if (el.scrollTop > 0) { debutY = null; return; }
      debutY = e.touches[0].clientY; ecart = 0; debutT = Date.now();
      el.style.transition = 'none';
    };
    const deplace = (e) => {
      if (debutY === null) return;
      ecart = e.touches[0].clientY - debutY;
      if (ecart > 0 && el.scrollTop <= 0) {
        e.preventDefault(); // pas de défilement de la liste pendant le glissement
        el.style.transform = `translateY(${ecart}px)`;
      } else if (ecart < 0) {
        debutY = null; el.style.transform = '';
      }
    };
    const fin = () => {
      if (debutY === null) return;
      const rapide = ecart > 40 && ecart / Math.max(1, Date.now() - debutT) > 0.5;
      debutY = null;
      el.style.transition = 'transform 200ms ease';
      if (ecart > 110 || rapide) {
        el.style.transform = 'translateY(100%)';
        setTimeout(onClose, 180);
      } else {
        el.style.transform = '';
      }
    };
    el.addEventListener('touchstart', depart, { passive: true });
    el.addEventListener('touchmove', deplace, { passive: false });
    el.addEventListener('touchend', fin);
    el.addEventListener('touchcancel', fin);
    return () => {
      el.removeEventListener('touchstart', depart);
      el.removeEventListener('touchmove', deplace);
      el.removeEventListener('touchend', fin);
      el.removeEventListener('touchcancel', fin);
    };
  }, [onClose]);

  // Mêmes modules et mêmes droits que le menu latéral, en tuiles colorées par métier
  const sections = [
    { id: 'travail', label: t('Travail'), color: '#2563EB', items: [
      { path: '/upload',             icon: Upload,        label: t('Upload') },
      { path: '/archives',           icon: Archive,       label: t('Archives') },
      { path: '/workflow-dashboard', icon: GitBranch,     label: t('Workflow') },
      ...(hasModule(user, 'discussion') ? [{ path: '/chat', icon: MessageSquare, label: t('Discussion') }] : []),
    ]},
    ...buildOrgGroups(t, user),
    { id: 'systeme', label: t('Système'), color: '#64748B', items: [
      { path: '/nouveautes', icon: Sparkles, label: t('Nouveautés') },
      { path: '/application-android', icon: Smartphone, label: t('Application Android') },
      { path: '/settings',   icon: Settings, label: t('Paramètres') },
    ]},
  ];

  return (
    <div className="more-sheet-overlay" onClick={onClose}>
      <div ref={sheetRef} className="more-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label={t('Plus')}>
        <div className="more-sheet-grip" />
        {sections.map(sec => (
          <section key={sec.id} className="more-section">
            <h3>{sec.label}</h3>
            <div className="module-grid">
              {sec.items.map(item => (
                <Link key={item.path} to={item.path}
                  onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onNavigate(item.path); }}
                  className={`module-tile${isActive(item.path) ? ' is-active' : ''}`}
                  style={{ '--tile-color': sec.color }}>
                  <item.icon size={24} strokeWidth={1.8} className="module-tile-icon" />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

/* ─── AppShell ─────────────────────────────────────────────────────── */

export default function AppShell({ onLogout }) {
  const { user, updateUser } = useAuth();
  const festive = useFestive();

  // Droits d'affichage du menu (postes, BL Sage, parc véhicules, modules) calculés par le
  // serveur : rafraîchis à l'ouverture, sinon un accès donné depuis la
  // connexion n'apparaîtrait qu'après s'être déconnecté / reconnecté.
  useEffect(() => {
    if (!user?.id) return;
    authAPI.getProfile().then((res) => {
      const fresh = res.data?.user;
      if (!fresh) return;
      // modules : activés / désactivés dans Paramètres › Modules depuis la connexion
      const same = JSON.stringify([fresh.postes, fresh.canSeeSageBl, fresh.fleet, fresh.canSeeCaissePharmacie, fresh.modules]) === JSON.stringify([user.postes, user.canSeeSageBl, user.fleet, user.canSeeCaissePharmacie, user.modules]);
      if (!same) updateUser({ ...user, postes: fresh.postes, canSeeSageBl: fresh.canSeeSageBl, fleet: fresh.fleet, canSeeCaissePharmacie: fresh.canSeeCaissePharmacie, modules: fresh.modules });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  const { unreadCount: chatUnread, refresh: refreshChatUnread } = useChatUnread();
  const [pendingCount,    setPendingCount]    = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Grand titre façon iOS : présent sur la page ? sorti de l'écran au défilement ?
  const mainRef = useRef(null);
  const [largeTitle, setLargeTitle] = useState({ present: false, hidden: false });
  // Menu « Plus » mobile : ouvert = une étape d'historique (state.plusOuvert), pour
  // que la touche retour (navigateur ou téléphone) le ferme au lieu de quitter la page.
  const navigate = useNavigate();
  const location = useLocation();

  const sheetOpen = !!location.state?.plusOuvert;
  const openSheet = () => {
    if (!sheetOpen) navigate(location.pathname + location.search, { state: { ...(location.state || {}), plusOuvert: true } });
  };
  const closeSheet = () => { if (sheetOpen) navigate(-1); };
  // Choix d'un module : remplace l'étape « menu ouvert » (retour = page d'avant)
  const navigateFromSheet = (path) => navigate(path, { replace: true });
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  // APK : nouvelle version publiée sur le serveur → proposition de mise à jour
  useEffect(() => {
    if (!user) return;
    verifierMiseAJourAndroid().then((v) => {
      if (!v) return;
      toast((tt) => (
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {i18n.t('Nouvelle version de l’application : {{v}}', { v: v.versionName })}
          <button onClick={() => { toast.dismiss(tt.id); navigate('/application-android'); }}
            style={{ border: 'none', background: 'var(--brand)', color: '#fff', borderRadius: 8, padding: '6px 10px', fontWeight: 600 }}>
            {i18n.t('Mettre à jour')}
          </button>
        </span>
      ), { duration: 15000 });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  // Page rechargée avec le menu ouvert dans l'historique : on le referme proprement
  useEffect(() => {
    if (location.state?.plusOuvert) {
      const { plusOuvert, ...reste } = location.state;
      navigate(location.pathname + location.search, { replace: true, state: Object.keys(reste).length ? reste : null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Applique la couleur de marque du tenant (--brand) si configurée
  useEffect(() => {
    if (!user) return;
    tenantBrandingAPI.get().then(res => {
      const color = res.data?.data?.primaryColor;
      if (color) document.documentElement.style.setProperty('--brand', color);
    }).catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const res = await workflowAPI.getMyTasks('pending');
        setPendingCount(res.data.tasks?.length || 0);
      } catch {}
    };
    load();
    const newTaskHandler = () => { setPendingCount(p => p + 1); setTimeout(load, 1000); };
    const updateHandler = () => setTimeout(load, 1000);
    window.addEventListener('newTask', newTaskHandler);
    window.addEventListener('taskUpdate', updateHandler);
    const interval = setInterval(load, 120000);
    return () => {
      window.removeEventListener('newTask', newTaskHandler);
      window.removeEventListener('taskUpdate', updateHandler);
      clearInterval(interval);
    };
  }, [user]);

  // Suit le grand titre de la page (h1 des en-têtes .stats-header / Upload). Le
  // contenu arrive souvent après un chargement : on (re)cherche le titre à chaque
  // changement du DOM de <main> tant qu'il n'est pas observé ou a été remplacé.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    let observed = null;
    let io = null;
    const update = (next) => setLargeTitle(prev =>
      prev.present === next.present && prev.hidden === next.hidden ? prev : next);
    const attach = () => {
      if (observed && observed.isConnected) return;
      io?.disconnect(); io = null;
      observed = main.querySelector('.stats-header h1, h1.upl-title');
      if (!observed) { update({ present: false, hidden: false }); return; }
      io = new IntersectionObserver(([entry]) => update({ present: true, hidden: !entry.isIntersecting }), { root: main, threshold: 0 });
      io.observe(observed);
    };
    attach();
    const mo = new MutationObserver(attach);
    mo.observe(main, { childList: true, subtree: true });
    return () => { mo.disconnect(); io?.disconnect(); };
  }, [location.pathname]);

  return (
    <ReleaseNotesProvider>
    {festive.active && <Snowfall />}
    <CampaignConfetti user={user} />
    <div style={{
      display: 'flex', height: '100vh',
      background: 'var(--bg)',
      fontFamily: 'var(--font-sans)',
    }}>
      {/* ── Sidebar desktop ── */}
      <div className="hidden lg:flex" style={{ height: '100vh', position: 'sticky', top: 0 }}>
        <Sidebar user={user} onLogout={onLogout} pendingCount={pendingCount} chatUnread={chatUnread} />
      </div>

      {/* ── Overlay sidebar mobile ── */}
      {/* Overlay + drawer au-dessus de la barre d'onglets mobile (zIndex 120) : sinon
          elle recouvre le bloc utilisateur (compte + déconnexion) en bas du drawer. */}
      {mobileOpen && (
        <div
          className="lg:hidden"
          style={{ position: 'fixed', inset: 0, zIndex: 124, background: 'rgba(15,27,45,0.4)', backdropFilter: 'blur(2px)' }}
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* ── Sidebar mobile (drawer) ── */}
      <div className="lg:hidden" style={{
        position: 'fixed', top: 0, left: 0, bottom: 0, zIndex: 125,
        transform: mobileOpen ? 'translateX(0)' : 'translateX(-100%)',
        transition: 'transform 0.25s var(--ease)',
        width: 240,
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        background: 'var(--surface)',
      }}>
        <Sidebar user={user} onLogout={onLogout} pendingCount={pendingCount} chatUnread={chatUnread} />
      </div>

      {/* ── Colonne principale ── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
        <Topbar onToggleSidebar={() => setMobileOpen(o => !o)} largeTitle={largeTitle} />
        <main
          ref={mainRef}
          key={location.pathname}
          className="animate-pageFade app-main"
          style={{
            flex: 1,
            overflow: location.pathname.startsWith('/chat') ? 'hidden' : 'auto',
            paddingBottom: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Outlet />
        </main>
      </div>

      {/* ── Barre mobile bas ── */}
      <div className="lg:hidden">
        <MobileTabBar pendingCount={pendingCount} onMore={openSheet} />
      </div>

      {/* ── Sheet "Plus" mobile ── */}
      {sheetOpen && <MoreSheet user={user} onClose={closeSheet} onNavigate={navigateFromSheet} />}

      {/* ── Recherche globale (⌘K + déclenchée par la barre sidebar) ── */}
      <GlobalSearch hideTrigger />

      {/* ── Bulle de discussion globale ── */}
      <GlobalChatBubble unreadCount={chatUnread} onUnreadChange={refreshChatUnread} />
    </div>
    </ReleaseNotesProvider>
  );
}
