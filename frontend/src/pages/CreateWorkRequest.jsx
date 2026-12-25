// frontend/src/pages/CreateWorkRequest.jsx - VERSION AVEC TRI CORRECT DES VALIDATEURS

import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { listsAPI, documentsAPI, workflowAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import DemandeTravaux from './templates/DemandeTravaux';
import { Loader, Send, ArrowRight, CheckCircle, Info, Users } from 'lucide-react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import VisibilityChoice, { useDocumentVisibility } from '../components/VisibilityChoice';
import toast from 'react-hot-toast';

const CreateWorkRequest = () => {
    const { user } = useAuth();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const pdfContainerRef = useRef(null);

    const [step, setStep] = useState(1);
    const [formData, setFormData] = useState({
        service: '',
        serviceId: '',
        type: '',
        motifId: '',
        motifText: '',
        customMotif: '',
        demandeur: `${user.firstName} ${user.lastName}`,
        priorite: 'normale',
    });

    const [services, setServices] = useState([]);
    const [motifs, setMotifs] = useState([]);
    const [availableValidators, setAvailableValidators] = useState([]);
    const [dynamicValidators, setDynamicValidators] = useState([]);
    const [selectedValidators, setSelectedValidators] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [visibility, setVisibility, visibilityContext] = useDocumentVisibility('Demande de travaux');
    const [error, setError] = useState('');
    const [chefDeService, setChefDeService] = useState(null);

    // Charger les services avec leurs membres au démarrage
    useEffect(() => {
        const fetchServices = async () => {
            try {
                const response = await listsAPI.getServicesWithMembers();
                setServices(response.data.data || []);
            } catch (err) {
                setError(t('Impossible de charger les services.'));
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchServices();
    }, []);

    // Charger les motifs selon le type sélectionné
    useEffect(() => {
        if (formData.type) {
            const fetchMotifs = async () => {
                setLoading(true);
                try {
                    const response = await listsAPI.getMotifs(formData.type);
                    setMotifs(response.data.data || []);
                } catch (err) {
                    setError(t('Impossible de charger les motifs.'));
                    console.error(err);
                } finally {
                    setLoading(false);
                }
            };
            fetchMotifs();
        }
    }, [formData.type]);

    // Charger le Chef de Service quand un service est sélectionné
    useEffect(() => {
        if (formData.serviceId && formData.type) {
            const fetchChefDeService = async () => {
                try {
                    const selectedService = services.find(s => s.id === formData.serviceId);
                    if (selectedService && selectedService.members) {
                        const chef = selectedService.members.find(
                            member => member.fonction === 'Chef de Service' && member.isActive
                        );
                        setChefDeService(chef || null);
                    }
                } catch (err) {
                    console.error('Erreur récupération chef de service:', err);
                    setChefDeService(null);
                }
            };
            fetchChefDeService();
        }
    }, [formData.serviceId, formData.type, services]);

    // Charger les validateurs fixes selon le type
    useEffect(() => {
        if (formData.type) {
            const fetchValidators = async () => {
                try {
                    const response = await workflowAPI.getValidators();
                    const allValidators = response.data.data || [];
                    setAvailableValidators(allValidators);
                } catch (err) {
                    setError(t('Impossible de charger les validateurs.'));
                    console.error(err);
                }
            };
            fetchValidators();
        }
    }, [formData.type]);

    // ✅ NOUVEAU : Fonction pour déterminer l'ordre des validateurs
    const getValidatorOrder = (email) => {
        const orderMap = {
            // Directeur du Soutien - TOUJOURS EN DERNIER
            'hsjm.directeurdusoutien@gmail.com': 999,
            'hsjm.directeursoutien@gmail.com': 999,

            // MG et SécuLog - Milieu
            'hsjm.moyengeneraux@gmail.com': 2,
            'hsjm.securitelogistique@gmail.com': 3,
            'hsjm.chefseculog@gmail.com': 3,

            // Biomédical
            'hsjm.cellulebiomedicale@gmail.com': 2,

            // Chef de Service - TOUJOURS EN PREMIER
            'default': 1
        };

        return orderMap[email] || orderMap['default'];
    };

    // Construire la liste dynamique des validateurs avec tri correct
    useEffect(() => {
        if (formData.type && availableValidators.length > 0) {
            const validators = [];

            // 1. Ajouter le Chef de Service si disponible
            if (chefDeService) {
                validators.push({
                    id: chefDeService.userId,
                    firstName: chefDeService.user.firstName,
                    lastName: chefDeService.user.lastName,
                    email: chefDeService.user.email,
                    position: t('Chef de Service - {{service}}', { service: formData.service }),
                    ordre: 1,
                    isChefService: true,
                });
            }

            // 2. Ajouter les validateurs selon le type
            // Étape « service » (09/12/2026) : la demande va à TOUT le service visé
            // (tous ses membres actifs la voient et sont prévenus) ; le premier qui
            // clique « Je la prends » la traite. Le validateur proposé par défaut est
            // le Chef de Service du service visé (sinon son plus ancien membre).
            const addServiceStep = (names, ordre, emailsDeSecours = []) => {
                const svc = services.find(s => names.includes(s.name));
                const membres = (svc?.members || []).filter(m => m.isActive !== false && m.user);
                if (!svc || membres.length === 0) {
                    // Service non configuré : ancien fonctionnement (compte de l'adresse du service)
                    availableValidators
                        .filter(v => emailsDeSecours.includes(v.email))
                        .forEach(v => validators.push({ ...v, ordre }));
                    return;
                }
                const dejaLa = new Set(validators.map(v => v.id));
                const libres = membres.filter(m => !dejaLa.has(m.user.id));
                const parDefaut = (libres.find(m => m.fonction === 'Chef de Service') || libres[0] || membres[0]).user;
                validators.push({
                    id: parDefaut.id,
                    firstName: t('Service {{service}}', { service: svc.name }),
                    lastName: '',
                    email: parDefaut.email,
                    position: t('Tous les membres : {{noms}}', {
                        noms: membres.map(m => `${m.user.firstName} ${m.user.lastName}`).join(', '),
                    }),
                    poolServiceId: svc.id,
                    ordre,
                });
            };

            if (formData.type === 'MG') {
                // MG → Chef de Service → service MG → SécuLog → Directeur du Soutien
                addServiceStep(['MG', 'Moyens Généraux'], 2, ['hsjm.moyengeneraux@gmail.com']);
                availableValidators
                    .filter(v => [
                        'hsjm.chefseculog@gmail.com',
                        'hsjm.securitelogistique@gmail.com',
                        'hsjm.directeurdusoutien@gmail.com',
                        'hsjm.directeursoutien@gmail.com',
                    ].includes(v.email))
                    .forEach(v => validators.push({ ...v, ordre: getValidatorOrder(v.email) }));
            } else if (formData.type === 'Biomedical') {
                // Biomédical → Chef de Service → service Biomédical. La Pharmacie ne
                // signe plus (25/12/2026) : son chef de service reçoit la demande pour
                // information à la soumission (backend, utils/dtCopieInformation.js).
                addServiceStep(['Biomédical', 'Biomedical'], 2, ['hsjm.cellulebiomedicale@gmail.com']);
            } else if (formData.type === 'Informatique') {
                // Informatique → Chef de Service demandeur → service Informatique
                addServiceStep(['Informatique'], 2);
            }

            // ✅ CRITIQUE : Trier par ordre (le Directeur du Soutien sera automatiquement à la fin)
            validators.sort((a, b) => a.ordre - b.ordre);

            // ✅ NOUVEAU : Réassigner les ordres d'affichage après tri
            const sortedValidators = validators.map((v, index) => ({
                ...v,
                displayOrder: index + 1 // Pour l'affichage dans l'UI
            }));

            setDynamicValidators(sortedValidators);

            // Présélectionner automatiquement tous les validateurs
            setSelectedValidators(sortedValidators.map(v => v.id));

            // ✅ NOUVEAU : Log pour debug
            console.log('📋 Ordre des validateurs construit:');
            sortedValidators.forEach((v, i) => {
                console.log(`   Étape ${i + 1}: ${v.firstName} ${v.lastName} (${v.email})`);
            });
        }
    }, [formData.type, chefDeService, availableValidators, formData.service, services]);

    const handleNextStep = (stepNumber) => {
        setError('');

        // Validations par étape
        if (step === 1 && !formData.service) {
            return setError(t("Veuillez choisir un service."));
        }
        if (step === 2 && !formData.type) {
            return setError(t("Veuillez choisir un type de problème."));
        }
        if (step === 3 && !formData.motifId) {
            return setError(t("Veuillez choisir ou créer un motif."));
        }
        if (step === 3 && formData.motifId === 'autre' && !formData.customMotif.trim()) {
            return setError(t("Veuillez spécifier le motif personnalisé."));
        }
        if (step === 4 && selectedValidators.length === 0) {
            return setError(t("Veuillez sélectionner au moins un validateur."));
        }

        setStep(stepNumber);
    };

    const handleServiceChange = (e) => {
        const selectedId = e.target.value;
        const selectedService = services.find(s => s.id === selectedId);
        setFormData(prev => ({
            ...prev,
            serviceId: selectedId,
            service: selectedService ? selectedService.name : ''
        }));
    };

    const handleMotifChange = (e) => {
        const selectedId = e.target.value;
        const selectedMotif = motifs.find(m => m.id === selectedId);
        setFormData(prev => ({
            ...prev,
            motifId: selectedId,
            motifText: selectedMotif ? selectedMotif.name : ''
        }));
    };

    const toggleValidator = (validatorId) => {
        setSelectedValidators(prev => {
            if (prev.includes(validatorId)) {
                return prev.filter(id => id !== validatorId);
            } else {
                return [...prev, validatorId];
            }
        });
    };

    const handleFinalSubmit = async () => {
        setSubmitting(true);
        setError('');
        let finalMotifText = formData.motifText;

        try {
            // Étape 1: Créer un nouveau motif si nécessaire
            if (formData.motifId === 'autre') {
                const response = await listsAPI.createMotif({
                    name: formData.customMotif,
                    type: formData.type
                });
                finalMotifText = response.data.data.name;
            }

            // Étape 2: Générer le PDF
            const nonPrintableElements = pdfContainerRef.current?.querySelectorAll('.not-printable');
            nonPrintableElements?.forEach(el => el.style.display = 'none');

            const canvas = await html2canvas(pdfContainerRef.current, { scale: 2 });
            nonPrintableElements?.forEach(el => el.style.display = 'block');

            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
            pdf.addImage(imgData, 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
            const pdfBlob = pdf.output('blob');

            // Étape 3: Upload du document
            const uploadData = new FormData();
            const fileName = `Demande_Travaux_${formData.service.replace(/\s/g, '_')}_${Date.now()}.pdf`;
            uploadData.append('file', pdfBlob, fileName);
            uploadData.append('title', `Demande de travaux - ${formData.service}`);
            uploadData.append('category', 'Demande de travaux');
            uploadData.append('visibility', visibility);
            uploadData.append('metadata', JSON.stringify({
                service: formData.service,
                type: formData.type,
                motif: finalMotifText,
                demandeur: formData.demandeur,
                priorite: formData.priorite,
            }));

            const uploadResponse = await documentsAPI.upload(uploadData);
            const documentId = uploadResponse.data.data.id;

            // ✅ MODIFIÉ : Étape 4 - Trier les validateurs sélectionnés dans le bon ordre
            const etapes = dynamicValidators
                .filter(v => selectedValidators.includes(v.id))
                .sort((a, b) => a.ordre - b.ordre); // ✅ Tri par ordre (pas par displayOrder)
            const orderedValidators = etapes.map(v => v.id);
            // Étapes adressées à tout un service (Biomédical, MG, Informatique)
            const servicePools = etapes
                .map((v, index) => (v.poolServiceId ? { index, serviceId: v.poolServiceId } : null))
                .filter(Boolean);

            console.log('🚀 Soumission avec ordre final:');
            dynamicValidators
                .filter(v => selectedValidators.includes(v.id))
                .sort((a, b) => a.ordre - b.ordre)
                .forEach((v, i) => {
                    console.log(`   Étape ${i + 1}: ${v.firstName} ${v.lastName} (${v.email})`);
                });

            await workflowAPI.submitWorkflow({
                documentId,
                validatorIds: orderedValidators,
                servicePools,
            });

            toast.success(t('Demande de travaux créée et soumise avec succès !'));
            navigate('/documents');

        } catch (err) {
            setError(err.response?.data?.message || t("Une erreur est survenue lors de la soumission."));
            console.error('Erreur soumission:', err);
        } finally {
            setSubmitting(false);
        }
    };

    // Données pour le template
    const templateData = {
        date_demande: new Date().toLocaleDateString('fr-FR'),
        service: formData.service,
        demandeur: formData.demandeur,
        description_travaux: formData.motifId === 'autre' ? formData.customMotif : formData.motifText,
        priorite: formData.priorite,
        [formData.type?.toLowerCase()]: true
    };

    return (
        <div className="max-w-4xl mx-auto p-8 min-h-screen" style={{ background: 'var(--surface-2)' }}>
            <h1 className="text-3xl font-bold mb-2" style={{ color: 'var(--fg)' }}>{t('Nouvelle Demande de Travaux')}</h1>
            <p className="mb-8" style={{ color: 'var(--fg-muted)' }}>{t('Suivez les étapes pour compléter votre demande.')}</p>

            {/* Indicateur de progression */}
            <div className="mb-8 flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map(num => (
                    <div key={num} className="flex items-center">
                        <div
                            className="w-10 h-10 rounded-full flex items-center justify-center font-bold"
                            style={step >= num
                                ? { background: 'var(--brand)', color: '#fff' }
                                : { background: 'var(--surface-3)', color: 'var(--fg-muted)' }
                            }
                        >
                            {num}
                        </div>
                        {num < 5 && (
                            <div
                                className="w-12 h-1"
                                style={{ background: step > num ? 'var(--brand)' : 'var(--surface-3)' }}
                            />
                        )}
                    </div>
                ))}
            </div>

            {step < 5 && (
                <div className="p-8 rounded-lg space-y-6" style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-2)' }}>

                    {/* Étape 1: Service */}
                    {step === 1 && (
                        <div>
                            <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--fg)' }}>{t('Étape 1 : Quel est votre service ?')}</h2>
                            {loading ? (
                                <Loader className="animate-spin mx-auto" />
                            ) : (
                                <select
                                    value={formData.serviceId}
                                    onChange={handleServiceChange}
                                    className="w-full p-3 rounded-lg"
                                    style={{ border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)' }}
                                >
                                    <option value="">{t('-- Sélectionnez un service --')}</option>
                                    {services.map(s => (
                                        <option key={s.id} value={s.id}>{s.name}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}

                    {/* Étape 2: Type */}
                    {step === 2 && (
                        <div>
                            <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--fg)' }}>{t('Étape 2 : Type de problème')}</h2>
                            <div className="grid grid-cols-3 gap-4">
                                <button
                                    onClick={() => setFormData({...formData, type: 'MG'})}
                                    className="p-6 rounded-lg text-center transition"
                                    style={formData.type === 'MG'
                                        ? { border: '2px solid var(--brand)', background: 'var(--brand-soft)' }
                                        : { border: '2px solid var(--border)', background: 'var(--surface)' }
                                    }
                                >
                                    <p className="font-bold text-lg" style={{ color: 'var(--fg)' }}>{t('Moyens Généraux')}</p>
                                    <p className="text-sm mt-2" style={{ color: 'var(--fg-muted)' }}>{t('Plomberie, électricité, bâtiment...')}</p>
                                </button>
                                <button
                                    onClick={() => setFormData({...formData, type: 'Biomedical'})}
                                    className="p-6 rounded-lg text-center transition"
                                    style={formData.type === 'Biomedical'
                                        ? { border: '2px solid var(--brand)', background: 'var(--brand-soft)' }
                                        : { border: '2px solid var(--border)', background: 'var(--surface)' }
                                    }
                                >
                                    <p className="font-bold text-lg" style={{ color: 'var(--fg)' }}>{t('Biomédical')}</p>
                                    <p className="text-sm mt-2" style={{ color: 'var(--fg-muted)' }}>{t('Équipements médicaux')}</p>
                                </button>
                                <button
                                    onClick={() => setFormData({...formData, type: 'Informatique'})}
                                    className="p-6 rounded-lg text-center transition"
                                    style={formData.type === 'Informatique'
                                        ? { border: '2px solid var(--brand)', background: 'var(--brand-soft)' }
                                        : { border: '2px solid var(--border)', background: 'var(--surface)' }
                                    }
                                >
                                    <p className="font-bold text-lg" style={{ color: 'var(--fg)' }}>{t('Informatique')}</p>
                                    <p className="text-sm mt-2" style={{ color: 'var(--fg-muted)' }}>{t('Matériel, réseau, logiciels...')}</p>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Étape 3: Motif */}
                    {step === 3 && (
                        <div>
                            <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--fg)' }}>{t('Étape 3 : Motif de la demande')}</h2>
                            {loading ? (
                                <Loader className="animate-spin mx-auto" />
                            ) : (
                                <div className="space-y-4">
                                    <select
                                        value={formData.motifId}
                                        onChange={handleMotifChange}
                                        className="w-full p-3 rounded-lg"
                                        style={{ border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)' }}
                                    >
                                        <option value="">{t('-- Choisissez un motif --')}</option>
                                        <option value="autre">✏️ {t('Autre (à préciser)')}</option>
                                        {motifs.map(m => (
                                            <option key={m.id} value={m.id}>{m.name}</option>
                                        ))}
                                    </select>
                                    {formData.motifId === 'autre' && (
                                        <textarea
                                            value={formData.customMotif}
                                            onChange={(e) => setFormData({...formData, customMotif: e.target.value})}
                                            placeholder={t('Décrivez précisément le problème...')}
                                            className="w-full p-3 rounded-lg h-32"
                                            style={{ border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)' }}
                                        />
                                    )}

                                    {/* Priorité (25/12/2026) : règle les relances et le retard au tableau de bord */}
                                    <div>
                                        <p className="font-medium mb-2" style={{ color: 'var(--fg)' }}>{t('Priorité')}</p>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                                            {[
                                                ['urgente', '🚨', t('Urgente'), t('Soins ou sécurité en jeu : à traiter dans la journée'), 'var(--danger)'],
                                                ['normale', '🔧', t('Normale'), t('À traiter dans la semaine'), 'var(--brand)'],
                                                ['programmable', '📅', t('Programmable'), t('Peut attendre une intervention planifiée'), 'var(--fg-muted)'],
                                            ].map(([code, icone, label, aide, couleur]) => {
                                                const actif = formData.priorite === code;
                                                return (
                                                    <button type="button" key={code} onClick={() => setFormData({ ...formData, priorite: code })}
                                                        style={{ textAlign: 'left', padding: 12, borderRadius: 10, cursor: 'pointer',
                                                            border: `2px solid ${actif ? couleur : 'var(--border)'}`,
                                                            background: actif ? 'var(--surface)' : 'var(--surface-2)', color: 'var(--fg)' }}>
                                                        <div style={{ fontWeight: 700, fontSize: 14, color: actif ? couleur : 'var(--fg)' }}>{icone} {label}</div>
                                                        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 4 }}>{aide}</div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Étape 4: Sélection des validateurs */}
                    {step === 4 && (
                        <div>
                            <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--fg)' }}>{t('Étape 4 : Sélectionnez les validateurs')}</h2>

                            <div className="p-4 rounded-lg mb-4 flex gap-3" style={{ background: 'var(--brand-soft)', border: '1px solid var(--brand)' }}>
                                <Info className="flex-shrink-0 mt-1" size={20} style={{ color: 'var(--brand)' }} />
                                <div className="text-sm" style={{ color: 'var(--brand)' }}>
                                    {formData.type === 'MG' ? (
                                        <p><strong>{t('Demande Moyens Généraux :')}</strong> {t('Chef de Service → MG → SécuLog →')} <strong style={{ color: 'var(--danger)' }}>{t('Directeur du Soutien (EN DERNIER)')}</strong></p>
                                    ) : formData.type === 'Informatique' ? (
                                        <p><strong>{t('Demande Informatique :')}</strong> {t('Chef de Service → service Informatique')}</p>
                                    ) : (
                                        <p><strong>{t('Demande Biomédical :')}</strong> {t('Chef de Service → service Biomédical (copie pour information au chef de service de la Pharmacie)')}</p>
                                    )}
                                    <p className="mt-1">{t("L'étape du service est envoyée à tous ses membres : le premier qui la prend la traite.")}</p>
                                </div>
                            </div>

                            {!chefDeService && formData.serviceId && (
                                <div className="p-4 rounded-lg mb-4 flex gap-3" style={{ background: 'var(--warning-soft)', border: '1px solid var(--warning)' }}>
                                    <Users className="flex-shrink-0 mt-1" size={20} style={{ color: 'var(--warning)' }} />
                                    <div className="text-sm" style={{ color: 'var(--warning)' }}>
                                        <p><strong>{t('Aucun Chef de Service disponible pour ce service.')}</strong></p>
                                        <p className="mt-1">{t('Veuillez contacter l\'administrateur pour configurer un Chef de Service pour')} <strong>{formData.service}</strong>.</p>
                                    </div>
                                </div>
                            )}

                            <div className="space-y-3">
                                {dynamicValidators.length === 0 ? (
                                    <p className="text-center py-4" style={{ color: 'var(--fg-muted)' }}>
                                        {t('Aucun validateur disponible pour ce type de demande.')}
                                    </p>
                                ) : (
                                    dynamicValidators.map((validator, index) => {
                                        const isDirecteur = validator.email === 'hsjm.directeurdusoutien@gmail.com' || validator.email === 'hsjm.directeursoutien@gmail.com';
                                        const isSelected = selectedValidators.includes(validator.id);
                                        return (
                                            <label
                                                key={validator.id}
                                                className="flex items-center gap-3 p-4 rounded-lg cursor-pointer transition"
                                                style={isDirecteur
                                                    ? { border: '2px solid var(--danger)', background: 'var(--danger-soft)' }
                                                    : isSelected
                                                        ? { border: '2px solid var(--brand)', background: 'var(--brand-soft)' }
                                                        : { border: '2px solid var(--border)', background: 'var(--surface)' }
                                                }
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => toggleValidator(validator.id)}
                                                    className="w-5 h-5"
                                                />
                                                <div className="flex-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold px-2 py-1 rounded" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                                                            {t('Étape {{num}}', { num: index + 1 })}
                                                        </span>
                                                        <p className="font-semibold" style={{ color: 'var(--fg)' }}>
                                                            {validator.firstName} {validator.lastName}
                                                        </p>
                                                        {validator.poolServiceId && (
                                                            <span className="text-xs px-2 py-1 rounded" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                                                                {t('Tout le service')}
                                                            </span>
                                                        )}
                                                        {validator.isChefService && (
                                                            <span className="text-xs px-2 py-1 rounded" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                                                                {t('Chef de Service')}
                                                            </span>
                                                        )}
                                                        {isDirecteur && (
                                                            <span className="text-xs px-2 py-1 rounded font-bold" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                                                                ⚠️ {t('EN DERNIER')}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-sm mt-1" style={{ color: 'var(--fg-muted)' }}>
                                                        {validator.position || validator.email}
                                                    </p>
                                                </div>
                                            </label>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="p-4 rounded-lg" style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', color: 'var(--danger)' }}>
                            {error}
                        </div>
                    )}

                    <div className="flex justify-between pt-4">
                        {step > 1 && (
                            <button
                                onClick={() => setStep(step - 1)}
                                className="px-6 py-2 rounded-lg transition"
                                style={{ background: 'var(--surface-3)', color: 'var(--fg)' }}
                            >
                                {t('Retour')}
                            </button>
                        )}
                        <button
                            onClick={() => handleNextStep(step + 1)}
                            className="px-6 py-2 font-semibold rounded-lg flex items-center gap-2 ml-auto transition"
                            style={{ background: 'var(--brand)', color: '#fff' }}
                        >
                            {t('Suivant')} <ArrowRight size={18}/>
                        </button>
                    </div>
                </div>
            )}

            {/* Étape 5: Prévisualisation */}
            {step === 5 && (
                <div>
                    <h2 className="text-2xl font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                        <CheckCircle style={{ color: 'var(--success)' }}/> {t('Prévisualisation du document')}
                    </h2>

                    <div className="p-4 rounded-lg mb-6" style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-2)' }}>
                        <DemandeTravaux
                            formData={templateData}
                            setFormData={() => {}}
                            pdfContainerRef={pdfContainerRef}
                        />
                    </div>

                    {error && (
                        <div className="p-4 rounded-lg mb-4 text-center" style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', color: 'var(--danger)' }}>
                            {error}
                        </div>
                    )}

                    <VisibilityChoice value={visibility} onChange={setVisibility} context={visibilityContext} style={{ marginBottom: 16 }} />
                    <div className="flex justify-between items-center">
                        <button
                            onClick={() => setStep(4)}
                            className="px-6 py-3 rounded-lg transition"
                            style={{ background: 'var(--surface-3)', color: 'var(--fg)' }}
                        >
                            {t('Retour')}
                        </button>
                        <button
                            onClick={handleFinalSubmit}
                            disabled={submitting}
                            className="px-8 py-3 font-semibold rounded-lg flex items-center justify-center gap-2 transition"
                            style={{ background: submitting ? 'var(--surface-3)' : 'var(--success)', color: submitting ? 'var(--fg-muted)' : '#fff' }}
                        >
                            {submitting ? (
                                <>
                                    <Loader className="animate-spin w-5 h-5" />
                                    {t('Génération en cours...')}
                                </>
                            ) : (
                                <>
                                    <Send size={18}/>
                                    {t('Générer et Soumettre')}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CreateWorkRequest;
