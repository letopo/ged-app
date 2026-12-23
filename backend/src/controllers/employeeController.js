// backend/src/controllers/employeeController.js
import Employee from '../models/Employee.js';
import Service from '../models/Service.js';
import { Op } from 'sequelize';
import { Parser } from 'json2csv';
import { RUBRIQUES } from '../utils/dossierPersonnel.js';
import { Readable } from 'stream';
import { userHasPoste } from '../utils/posteResolver.js';

// Vérifier si l'utilisateur est RH ou admin (RH = titulaire du poste 'rh')
const isRHOrAdmin = async (user) => {
  return ['admin','superadmin'].includes(user.role) || await userHasPoste(user.id, 'rh');
};

// Poste « Saisie du personnel » (ex. rédacteurs de plannings) : consulter, ajouter
// et modifier les fiches, sans désactiver, sans import/export CSV et sans lier un
// compte utilisateur GED (réservés au RH et aux administrateurs)
const canEditEmployees = async (user) => {
  return (await isRHOrAdmin(user)) || await userHasPoste(user.id, 'employes_saisie');
};

// Dossier du personnel (24/12/2026) : contrat, paie et dossier administratif
// réservés au RH et aux administrateurs ; la saisie ne les reçoit pas.
const attributsVisibles = async (user) => ((await isRHOrAdmin(user)) ? undefined : { exclude: [...RUBRIQUES.contrat, 'dossier'] });

// @desc    Récupérer tous les employés (avec pagination et filtres)
// @route   GET /api/employees
// @access  Private (RH/Admin)
export const getEmployees = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const { page = 1, limit = 10, serviceId, search } = req.query;
    const offset = (page - 1) * limit;

    const whereClause = { isActive: true };
    
    if (serviceId) {
      whereClause.serviceId = serviceId;
    }

    if (search) {
      whereClause[Op.or] = [
        { firstName: { [Op.iLike]: `%${search}%` } },
        { lastName: { [Op.iLike]: `%${search}%` } },
        { matricule: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { count, rows: employees } = await Employee.findAndCountAll({
      attributes: await attributsVisibles(req.user),
      where: whereClause,
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']],
      limit: parseInt(limit),
      offset: parseInt(offset)
    });

    res.json({
      success: true,
      employees,
      totalPages: Math.ceil(count / limit),
      currentPage: parseInt(page),
      total: count
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Récupérer un employé par ID
// @route   GET /api/employees/:id
// @access  Private (RH/Admin)
export const getEmployeeById = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const employee = await Employee.findByPk(req.params.id, {
      attributes: await attributsVisibles(req.user),
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }]
    });

    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employé non trouvé' });
    }

    res.json({ success: true, employee });
  } catch (error) {
    next(error);
  }
};

// @desc    Créer un nouvel employé
// @route   POST /api/employees
// @access  Private (RH/Admin)
export const createEmployee = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const fullAccess = await isRHOrAdmin(req.user);
    const {
      firstName,
      lastName,
      birthDate,
      birthPlace,
      gender,
      childrenCount,
      matricule,
      maritalStatus,
      serviceId,
      categorie
    } = req.body;
    // Lier un compte utilisateur GED : RH et administrateurs seulement
    const userId = fullAccess ? req.body.userId : undefined;

    // Validation des champs requis
    if (!firstName || !lastName || !birthDate || !birthPlace || !gender ||
      !matricule || !maritalStatus || !serviceId) {
      return res.status(400).json({ success: false, error: 'Tous les champs sont requis' });
    }

    // Vérifier si le matricule existe déjà
    const existingEmployee = await Employee.findOne({ where: { matricule } });
    if (existingEmployee) {
      return res.status(409).json({ success: false, error: 'Matricule déjà utilisé' });
    }

    // Compte utilisateur optionnel : vérifier l'unicité seulement s'il est renseigné
    if (userId) {
      const existingUserEmployee = await Employee.findOne({
        where: { userId }
      });

      if (existingUserEmployee) {
        return res.status(409).json({
          success: false,
          error: 'Ce compte utilisateur est déjà associé à un employé'
        });
      }
    }
    // Vérifier si le service existe
    const service = await Service.findByPk(serviceId);
    if (!service) {
      return res.status(404).json({ success: false, error: 'Service non trouvé' });
    }

    const employee = await Employee.create({
      firstName,
      lastName,
      birthDate,
      birthPlace,
      gender,
      childrenCount: childrenCount || 0,
      matricule,
      maritalStatus,
      serviceId,
      userId: userId || null,
      categorie: categorie || null
    });

    const employeeWithService = await Employee.findByPk(employee.id, {
      attributes: await attributsVisibles(req.user),
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }]
    });

    res.status(201).json({
      success: true,
      message: 'Employé créé avec succès',
      employee: employeeWithService
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mettre à jour un employé
// @route   PUT /api/employees/:id
// @access  Private (RH/Admin)
export const updateEmployee = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const employee = await Employee.findByPk(req.params.id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employé non trouvé' });
    }

    const {
      firstName,
      lastName,
      birthDate,
      birthPlace,
      gender,
      childrenCount,
      matricule,
      maritalStatus,
      serviceId,
      categorie
    } = req.body;
    // Compte GED lié et désactivation : RH et administrateurs seulement
    const fullAccess = await isRHOrAdmin(req.user);
    const userId = fullAccess ? req.body.userId : undefined;
    const isActive = fullAccess ? req.body.isActive : undefined;

    // Vérifier l'unicité du matricule si modifié
    if (matricule && matricule !== employee.matricule) {
      const existingEmployee = await Employee.findOne({ 
        where: { matricule, id: { [Op.ne]: employee.id } } 
      });
      if (existingEmployee) {
        return res.status(409).json({ success: false, error: 'Matricule déjà utilisé' });
      }
      employee.matricule = matricule;
    }

    // Vérifier le service si modifié
    if (serviceId && serviceId !== employee.serviceId) {
      const service = await Service.findByPk(serviceId);
      if (!service) {
        return res.status(404).json({ success: false, error: 'Service non trouvé' });
      }
      employee.serviceId = serviceId;
    }
    // Vérifier l'unicité du compte utilisateur si modifié
    if (userId !== undefined && userId !== employee.userId) {
      const existingUserEmployee = await Employee.findOne({
        where: {
          userId,
          id: { [Op.ne]: employee.id }
        }
      });

      if (existingUserEmployee) {
        return res.status(409).json({
          success: false,
          error: 'Ce compte utilisateur est déjà associé à un autre employé'
        });
      }

      employee.userId = userId || null;
    }
    // Mettre à jour les autres champs
    if (firstName !== undefined) employee.firstName = firstName;
    if (lastName !== undefined) employee.lastName = lastName;
    if (birthDate !== undefined) employee.birthDate = birthDate;
    if (birthPlace !== undefined) employee.birthPlace = birthPlace;
    if (gender !== undefined) employee.gender = gender;
    if (childrenCount !== undefined) employee.childrenCount = childrenCount;
    if (maritalStatus !== undefined) employee.maritalStatus = maritalStatus;
    if (isActive !== undefined) employee.isActive = isActive;
    if (categorie !== undefined) employee.categorie = categorie;
    await employee.save();

    const updatedEmployee = await Employee.findByPk(employee.id, {
      attributes: await attributsVisibles(req.user),
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }]
    });

    res.json({
      success: true,
      message: 'Employé mis à jour avec succès',
      employee: updatedEmployee
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Supprimer un employé (soft delete)
// @route   DELETE /api/employees/:id
// @access  Private (RH/Admin)
export const deleteEmployee = async (req, res, next) => {
  try {
    if (!(await isRHOrAdmin(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const employee = await Employee.findByPk(req.params.id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employé non trouvé' });
    }

    employee.isActive = false;
    await employee.save();

    res.json({ success: true, message: 'Employé désactivé avec succès' });
  } catch (error) {
    next(error);
  }
};

// @desc    Récupérer les employés par service
// @route   GET /api/employees/service/:serviceId
// @access  Private (RH/Admin)
export const getEmployeesByService = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const employees = await Employee.findAll({
      attributes: await attributsVisibles(req.user),
      where: { 
        serviceId: req.params.serviceId,
        isActive: true 
      },
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']]
    });

    res.json({ success: true, employees });
  } catch (error) {
    next(error);
  }
};

// @desc    Récupérer tous les services avec leurs employés
// @route   GET /api/employees/services/with-employees
// @access  Private (RH/Admin)
export const getServicesWithEmployees = async (req, res, next) => {
  try {
    if (!(await canEditEmployees(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const services = await Service.findAll({
      include: [{
        model: Employee,
        as: 'employees',
        where: { isActive: true },
        required: false,
        attributes: ['id', 'firstName', 'lastName', 'matricule']
      }],
      order: [['name', 'ASC']]
    });

    res.json({ success: true, services });
  } catch (error) {
    next(error);
  }
};

// @desc    Liste fusionnée Employee + User (dédupliquée) pour les listes déroulantes
//          missionnaire/conducteur d'un Ordre de Mission — recherche + filtre par pôle.
// @route   GET /api/employees/mission-candidates?serviceId=&q=
// @access  Private (tout utilisateur connecté)
export const getMissionCandidates = async (req, res, next) => {
  try {
    const { serviceId, q } = req.query;
    const { ServiceMember, User } = await import('../models/index.js');

    const nameSearch = q ? {
      [Op.or]: [
        { firstName: { [Op.iLike]: `%${q}%` } },
        { lastName: { [Op.iLike]: `%${q}%` } },
      ],
    } : {};

    const employees = await Employee.findAll({
      where: { isActive: true, ...(serviceId ? { serviceId } : {}), ...nameSearch },
      attributes: ['id', 'firstName', 'lastName', 'categorie', 'userId', 'matricule'],
      include: [{ model: Service, as: 'service', attributes: ['name'], required: false }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']],
      limit: 50,
    });

    const coveredUserIds = new Set(employees.filter(e => e.userId).map(e => e.userId));

    let users;
    if (serviceId) {
      const members = await ServiceMember.findAll({
        where: { serviceId, isActive: true },
        include: [{ model: User, as: 'user', where: { isActive: true, ...nameSearch }, attributes: ['id', 'firstName', 'lastName'] }],
      });
      users = members.map(m => m.user).filter(Boolean);
    } else {
      users = await User.findAll({
        where: { isActive: true, ...nameSearch },
        attributes: ['id', 'firstName', 'lastName'],
        limit: 50,
      });
    }

    const candidates = [
      ...employees.map(e => ({
        id: e.id,
        label: `${e.firstName} ${e.lastName}`,
        source: 'employee',
        categorie: e.categorie || null,
        userId: e.userId || null,
        // Bon de prise en charge : matricule et secteur de l'assuré
        matricule: e.matricule || null,
        service: e.service?.name || null,
      })),
      ...users
        .filter(u => !coveredUserIds.has(u.id))
        .map(u => ({
          id: u.id,
          label: `${u.firstName} ${u.lastName}`,
          source: 'user',
          categorie: null,
        })),
    ].sort((a, b) => a.label.localeCompare(b.label));

    res.json({ success: true, data: candidates.slice(0, 50) });
  } catch (error) {
    next(error);
  }
};

// @desc    Récupérer TOUS les employés actifs (sans pagination) - pour les plannings
// @route   GET /api/employees/all
// @access  Private
export const getAllEmployees = async (req, res, next) => {
  try {
    // Ouvert à tout compte connecté (plannings) : le nom, le service et le poste
    // seulement, jamais les données personnelles du dossier
    const employees = await Employee.findAll({
      where: { isActive: true },
      attributes: ['id', 'firstName', 'lastName', 'matricule', 'categorie', 'serviceId', 'fonction', 'typeAgent', 'isActive'],
      include: [{
        model: Service,
        as: 'service',
        attributes: ['id', 'name']
      }],
      order: [['lastName', 'ASC'], ['firstName', 'ASC']]
    });

    // ✅ Retourner directement le tableau (pas d'objet wrapper)
    res.json(employees);
  } catch (error) {
    console.error('Erreur récupération tous les employés:', error);
    res.status(500).json({ message: 'Erreur lors de la récupération des employés' });
  }
};

// @desc    Exporter les employés en CSV
// @route   GET /api/employees/export/csv
// @access  Private (RH/Admin)
export const exportEmployeesToCSV = async (req, res, next) => {
  try {
    if (!(await isRHOrAdmin(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    const employees = await Employee.findAll({
      include: [{
        model: Service,
        as: 'service',
        attributes: ['name']
      }],
      where: { isActive: true },
      order: [['lastName', 'ASC'], ['firstName', 'ASC']]
    });

    // Préparer les données pour le CSV
    const csvData = employees.map(employee => ({
      Matricule: employee.matricule,
      Nom: employee.lastName,
      Prénom: employee.firstName,
      'Date de naissance': employee.birthDate,
      'Lieu de naissance': employee.birthPlace,
      Sexe: employee.gender === 'M' ? 'Masculin' : 'Féminin',
      'Nombre d\'enfants': employee.childrenCount,
      'Statut matrimonial': employee.maritalStatus,
      Service: employee.service?.name,
      'Service ID': employee.serviceId
    }));

    // Configuration des champs CSV
    const fields = [
      'Matricule',
      'Nom',
      'Prénom',
      'Date de naissance',
      'Lieu de naissance',
      'Sexe',
      'Nombre d\'enfants',
      'Statut matrimonial',
      'Service',
      'Service ID'
    ];

    const json2csvParser = new Parser({ fields, delimiter: ';' });
    const csv = json2csvParser.parse(csvData);

    // Définir les en-têtes pour le téléchargement
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=employes_${new Date().toISOString().split('T')[0]}.csv`);

    // BOM UTF-8 : indispensable pour qu'Excel (Windows) reconnaisse l'UTF-8.
    // Sans lui, Excel décode en Windows-1252/CP850 → accents en mojibake, puis
    // corruption gravée si l'utilisateur ré-enregistre et ré-importe.
    res.send('﻿' + csv);
  } catch (error) {
    next(error);
  }
};

// @desc    Importer des employés depuis un fichier CSV
// @route   POST /api/employees/import/csv
// @access  Private (RH/Admin)
export const importEmployeesFromCSV = async (req, res, next) => {
  try {
    if (!(await isRHOrAdmin(req.user))) {
      return res.status(403).json({ success: false, error: 'Accès réservé au RH et administrateurs' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Aucun fichier CSV fourni' });
    }

    // Retire un éventuel BOM UTF-8 en tête (ajouté par Excel) qui corromprait
    // le premier en-tête de colonne (« Matricule » deviendrait « ﻿Matricule »).
    const csvBuffer = req.file.buffer.toString('utf-8').replace(/^﻿/, '');
    const lines = csvBuffer.split('\n').filter(line => line.trim());
    
    if (lines.length < 2) {
      return res.status(400).json({ success: false, error: 'Le fichier CSV est vide ou invalide' });
    }

    const headers = lines[0].split(';').map(header => header.trim());
    const results = {
      total: 0,
      success: 0,
      errors: [],
      duplicates: 0
    };

    // Traiter chaque ligne (en commençant à la ligne 1, après les en-têtes)
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const values = line.split(';').map(value => value.trim());
      const rowData = {};
      
      // Associer les valeurs aux en-têtes
      headers.forEach((header, index) => {
        rowData[header] = values[index] || '';
      });

      results.total++;

      try {
        // Validation des données requises
        if (!rowData.Matricule || !rowData.Nom || !rowData.Prénom || !rowData.Service) {
          results.errors.push(`Ligne ${i + 1}: Champs obligatoires manquants`);
          continue;
        }

        // Vérifier si le matricule existe déjà
        const existingEmployee = await Employee.findOne({ 
          where: { matricule: rowData.Matricule } 
        });

        if (existingEmployee) {
          results.duplicates++;
          results.errors.push(`Ligne ${i + 1}: Matricule "${rowData.Matricule}" existe déjà`);
          continue;
        }

        // Trouver le service par nom
        const service = await Service.findOne({ 
          where: { name: rowData.Service } 
        });

        if (!service) {
          results.errors.push(`Ligne ${i + 1}: Service "${rowData.Service}" non trouvé`);
          continue;
        }

        // Préparer les données pour la création
        const employeeData = {
          matricule: rowData.Matricule,
          lastName: rowData.Nom,
          firstName: rowData.Prénom,
          birthDate: rowData['Date de naissance'] || null,
          birthPlace: rowData['Lieu de naissance'] || '',
          gender: rowData.Sexe === 'Féminin' ? 'F' : 'M',
          childrenCount: parseInt(rowData['Nombre d\'enfants']) || 0,
          maritalStatus: rowData['Statut matrimonial'] || 'Célibataire',
          serviceId: service.id
        };

        // Validation de la date de naissance
        if (employeeData.birthDate) {
          const birthDate = new Date(employeeData.birthDate);
          if (isNaN(birthDate.getTime())) {
            results.errors.push(`Ligne ${i + 1}: Date de naissance invalide "${employeeData.birthDate}"`);
            continue;
          }
          employeeData.birthDate = birthDate.toISOString().split('T')[0];
        }

        // Créer l'employé
        await Employee.create(employeeData);
        results.success++;

      } catch (error) {
        results.errors.push(`Ligne ${i + 1}: ${error.message}`);
      }
    }

    res.json({
      success: true,
      message: `Import terminé: ${results.success} employés créés, ${results.duplicates} doublons, ${results.errors.length} erreurs`,
      results
    });

  } catch (error) {
    next(error);
  }
};