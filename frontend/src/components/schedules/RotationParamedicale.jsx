// frontend/src/components/schedules/RotationParamedicale.jsx
// Affichage de la rotation du personnel paramédical, comme le planning papier
// (pages détail et validation, impression). Toujours noir sur blanc.
import React from 'react';
import scheduleService from '../../services/scheduleService';
import { ENTETE, HORAIRES, PAUSE, SIGNATAIRES, estGrisee, groupesColonnes, lignesPersonne, titreRotation } from './rotationRegles';

const bord = '1px solid #000';
const GRIS = '#c4c4c4';
const cell = { border: bord, padding: '2px 3px', textAlign: 'center', fontSize: 11, verticalAlign: 'middle' };

export default function RotationParamedicale({ schedule, rotation, validations = [] }) {
  const jours = scheduleService.joursDuMois(schedule.year, schedule.month);
  const groupes = groupesColonnes(rotation.colonnes);
  const signataire = (role) => (validations || []).find((v) => v.validatorRole === role && v.status === 'approved' && v.validator)?.validator;
  return (
    <div style={{ background: '#fff', color: '#000', padding: 12, width: 1400, boxSizing: 'border-box', fontFamily: 'Arial, Helvetica, sans-serif' }}>
      <div style={{ position: 'relative', minHeight: 52, marginBottom: 8 }}>
        <div style={{ position: 'absolute', left: 0, top: 0, fontSize: 12, lineHeight: 1.4 }}>{ENTETE.map((l) => <div key={l}>{l}</div>)}</div>
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 13, lineHeight: 1.4 }}>
          {titreRotation(schedule, scheduleService.getMonthName(schedule.month)).map((l) => <div key={l}>{l}</div>)}
        </div>
      </div>

      <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed', border: '2px solid #000' }}>
        <colgroup><col style={{ width: 60 }} />{rotation.colonnes.map((_, i) => <col key={i} />)}</colgroup>
        <thead>
          <tr>
            <th rowSpan={2} style={cell}>FILE</th>
            {groupes.map((g) => <th key={g.debut} colSpan={g.nb} rowSpan={g.services ? 1 : 2} style={cell}>{g.groupe}</th>)}
          </tr>
          <tr>{rotation.colonnes.map((c, i) => (c.service ? <th key={i} style={cell}>{c.service}</th> : null))}</tr>
        </thead>
        <tbody>
          {rotation.files.map((f, fi) => (
            <tr key={fi} style={{ height: 96 }}>
              <td style={{ ...cell, fontWeight: 700 }}>{f.nom}</td>
              {f.cases.map((c, ci) => (
                <td key={ci} style={{ ...cell, padding: 0, height: 96, verticalAlign: 'top' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 96, height: '100%' }}>
                    {c.map((p, k) => (
                      <div key={k} style={{ padding: '2px 1px', background: estGrisee(p) ? GRIS : undefined }}>
                        {lignesPersonne(p).map((l, i) => <div key={i} style={{ fontSize: l.taille < 1 ? 9 : 11, overflowWrap: 'anywhere' }}>{l.texte}</div>)}
                      </div>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed', marginTop: 10, border: '2px solid #000' }}>
        <colgroup><col style={{ width: 110 }} />{jours.map((j) => <col key={j.jour} />)}</colgroup>
        <thead>
          <tr style={{ background: GRIS }}><th style={{ ...cell, textAlign: 'left' }}>Dates</th>{jours.map((j) => <th key={j.jour} style={cell}>{j.lettre}</th>)}</tr>
          <tr style={{ background: GRIS }}><th style={{ ...cell, textAlign: 'left' }}>Noms</th>{jours.map((j) => <th key={j.jour} style={cell}>{j.jour}</th>)}</tr>
        </thead>
        <tbody>
          {rotation.roulement.map((l, i) => (
            <tr key={i}>
              <td style={{ ...cell, textAlign: 'left' }}>{l.nom}</td>
              {jours.map((j) => { const c = l.jours[j.jour - 1]; return <td key={j.jour} style={{ ...cell, background: c === 'R' ? GRIS : undefined }}>{c}</td>; })}
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1.6fr 1fr', padding: '6px 110px', fontSize: 11, lineHeight: 1.5 }}>
        <div><div>Horaire J : <i>{HORAIRES.J}</i></div><div>Horaire N : <i>{HORAIRES.N}</i></div></div>
        <div><u>Permanents</u> P : <i>{HORAIRES.P}</i></div>
        <div>R : <i>{HORAIRES.R}</i></div>
      </div>
      <div style={{ textAlign: 'center', fontSize: 11 }}>{PAUSE}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 40px 0', minHeight: 100 }}>
        {['dds', 'dg'].map((role) => {
          const v = signataire(role);
          return (
            <div key={role} style={{ width: 260, fontWeight: 700, fontSize: 12 }}>
              {SIGNATAIRES[role]}
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                {[v?.signaturePath, v?.stampPath].filter(Boolean).map((src) => <img key={src} src={`/api/${src}`} alt="" style={{ maxHeight: 70, objectFit: 'contain' }} onError={(e) => { e.target.style.display = 'none'; }} />)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
