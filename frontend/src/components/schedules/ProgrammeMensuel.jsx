// frontend/src/components/schedules/ProgrammeMensuel.jsx
// Affichage d'un programme mensuel (majors), comme le planning papier.
import React from 'react';
import logo from '../../assets/logo-ordre-malte.png';
import { SIGNATAIRES, casesLigne, colonnesMensuel, modeleDe, titreMensuel } from './mensuelRegles';

const cell = { border: '1px solid #000', padding: '4px 2px', textAlign: 'center', fontSize: 12, height: 18 };
const GRIS = '#b8b8b8';

export default function ProgrammeMensuel({ schedule, mensuel, validations = [] }) {
  const colonnes = colonnesMensuel(schedule.year, schedule.month);
  const signataire = (role) => (validations || []).find((v) => v.validatorRole === role && v.status === 'approved' && v.validator)?.validator;
  return (
    <div style={{ background: '#fff', color: '#000', padding: 12, width: 1180, boxSizing: 'border-box', fontFamily: 'Arial, Helvetica, sans-serif' }}>
      <img src={logo} alt="Ordre de Malte" style={{ height: 44 }} />
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 15, margin: '8px 0 22px' }}>{titreMensuel(schedule)}</div>
      <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed' }}>
        <colgroup><col style={{ width: 120 }} />{colonnes.map((c) => <col key={c.index} />)}</colgroup>
        <thead>
          <tr><th style={{ ...cell, textAlign: 'left' }}>JOURS</th>{colonnes.map((c) => <th key={c.index} style={cell}>{c.lettre}</th>)}</tr>
          <tr><th style={{ ...cell, textAlign: 'left' }}>DATES</th>{colonnes.map((c) => <th key={c.index} style={cell}>{c.jour}</th>)}</tr>
        </thead>
        <tbody>
          {mensuel.lignes.map((l, i) => (
            <tr key={i}>
              <td style={{ ...cell, textAlign: 'left', overflowWrap: 'anywhere' }}>{l.nom}</td>
              {casesLigne(l, colonnes).map((c) => <td key={c.index} colSpan={c.nb} style={{ ...cell, background: c.code === 'R' ? GRIS : undefined }}>{c.texte}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ margin: '4px 0 0 120px', fontSize: 11, lineHeight: 1.6 }}>{modeleDe(schedule).legende.map((x) => <div key={x}>{x}</div>)}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '20px 60px 0 120px', minHeight: 110 }}>
        {['dds', 'dg'].map((role) => {
          const v = signataire(role);
          return (
            <div key={role} style={{ width: 260, fontWeight: 700, fontSize: 13 }}>
              {SIGNATAIRES[role]}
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
