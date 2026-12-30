// frontend/src/components/schedules/ProgrammeMensuel.jsx
// Affichage d'un programme mensuel (majors, agents des services hospitaliers, biomédical et radiologie, paramédical), comme le planning papier.
import React from 'react';
import logo from '../../assets/logo-ordre-malte.png';
import { casesLigne, colonnesMensuel, fusionServices, modeleDe, tableauxMensuel, tetesDe, titresMensuel } from './mensuelRegles';

const cell = { border: '1px solid #000', padding: '4px 2px', textAlign: 'center', fontSize: 12, height: 18 };
const GRIS = { R: '#b8b8b8', W: '#8c8c8c' };

export default function ProgrammeMensuel({ schedule, mensuel, validations = [] }) {
  const colonnes = colonnesMensuel(schedule.year, schedule.month, modeleDe(schedule).moisSeul);
  const modele = modeleDe(schedule);
  const colService = modele.services && !modele.sections;
  const signataire = (role) => (validations || []).find((v) => v.validatorRole === role && v.status === 'approved' && v.validator)?.validator;
  return (
    <div style={{ background: '#fff', color: '#000', padding: 12, width: 1180, boxSizing: 'border-box', fontFamily: 'Arial, Helvetica, sans-serif' }}>
      {modele.entete
        ? <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.6 }}>{modele.entete.map((x) => <div key={x}>{x}</div>)}</div>
        : <img src={logo} alt="Ordre de Malte" style={{ height: 44 }} />}
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 15, margin: '8px 0 22px', lineHeight: 1.5 }}>{titresMensuel(schedule).map((x) => <div key={x}>{x}</div>)}</div>
      {tableauxMensuel(modele, mensuel.lignes).map((tab, n) => {
        const fusion = fusionServices(tab.lignes);
        return (
          <React.Fragment key={n}>
            {tab.titre && <div style={{ fontWeight: 700, fontSize: 12 }}>{tab.titre}</div>}
            <table style={{ borderCollapse: 'collapse', width: '100%', marginBottom: 10, tableLayout: 'fixed' }}>
              <colgroup>{colService && <col style={{ width: 170 }} />}<col style={{ width: 120 }} />{colonnes.map((c) => <col key={c.index} />)}</colgroup>
              <thead>
                <tr>{colService && <th style={cell} />}<th style={{ ...cell, textAlign: 'left' }}>{tetesDe(modele)[0]}</th>{colonnes.map((c) => <th key={c.index} style={cell}>{c.lettre}</th>)}</tr>
                <tr>{colService && <th style={{ ...cell, textAlign: 'left' }}>SERVICES</th>}<th style={{ ...cell, textAlign: 'left' }}>{tetesDe(modele)[1]}</th>{colonnes.map((c) => <th key={c.index} style={cell}>{c.jour}</th>)}</tr>
              </thead>
              <tbody>
                {tab.lignes.map((l, i) => (
                  <tr key={i}>
                    {colService && fusion[i] > 0 && <td rowSpan={fusion[i]} style={{ ...cell, textAlign: 'left' }}>{l.service}</td>}
                    <td style={{ ...cell, textAlign: 'left', overflowWrap: 'anywhere', fontWeight: modele.services ? 700 : 400 }}>{l.nom}</td>
                    {casesLigne(l, colonnes).map((c) => <td key={c.index} colSpan={c.nb} style={{ ...cell, background: c.code && c.code === modele.gris ? GRIS[c.code] : undefined }}>{c.texte}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </React.Fragment>
        );
      })}
      <div style={{ margin: '4px 0 0 120px', fontSize: 11, lineHeight: 1.6 }}>{modele.legende.map(([code, sens]) => (
        <div key={code}>{code === 'W' ? <span style={{ display: 'inline-block', width: 26, height: 10, background: GRIS.W, border: '1px solid #000' }} /> : code} = {sens}</div>
      ))}{modele.note && <div>{modele.note}</div>}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '20px 60px 0 120px', minHeight: 110 }}>
        {['dds', 'dg'].map((role) => {
          const v = signataire(role);
          return (
            <div key={role} style={{ width: 260, fontWeight: 700, fontSize: 13 }}>
              {modele.signataires[role]}
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                {[v?.signaturePath, v?.stampPath].filter(Boolean).map((src) => <img key={src} src={`/api/${src}`} alt="" style={{ maxHeight: 76, objectFit: 'contain' }} onError={(e) => { e.target.style.display = 'none'; }} />)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
