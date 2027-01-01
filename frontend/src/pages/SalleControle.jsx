// frontend/src/pages/SalleControle.jsx
// Salle de contrôle : tableau de bord 3D de la GED, plein écran, réservé au
// super-administrateur (contrôlé aussi côté serveur). Chargée à la demande
// (App.jsx) : le moteur 3D ne pèse rien pour les autres utilisateurs.
// Les chiffres sont relus chaque minute tant que l'onglet est visible.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Pause, Play, X } from 'lucide-react';
import '@fontsource-variable/archivo/wdth.css';
import '../components/salleControle/salle.css';
import { creerMoteur } from '../components/salleControle/moteur';
import { alertes, barres, composer, DOMAINES, MODES, preparer, SATELLITES, SYNTHESE } from '../components/salleControle/scenes';
import { salleControleAPI } from '../services/api';

const RELECTURE_MS = 60_000;
const ONGLETS = [SYNTHESE, ...DOMAINES];

export default function SalleControle() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [luA, setLuA] = useState(null);
  const [erreur, setErreur] = useState(false);
  const [scene, setScene] = useState('syn');
  const [mode, setMode] = useState(0);
  const [choixPeriode, setPeriode] = useState(null); // null = la plus récente
  const [lecture, setLecture] = useState(false);
  const [panneau, setPanneau] = useState(null);
  const [tableau, setTableau] = useState(false);
  const [sans3D, setSans3D] = useState(false);
  const canvas = useRef(null), calque = useRef(null), tete = useRef(null), pied = useRef(null), bulle = useRef(null);
  const moteur = useRef(null), sceneVue = useRef(null), choisir = useRef(null), brut = useRef('');

  // ── Chiffres ──
  const lire = useCallback(async () => {
    try {
      const { data: d } = await salleControleAPI.chiffres();
      const texte = JSON.stringify([d.crees, d.bloques, d.gmao, d.achats, d.rh, d.caisse, d.periodes.map((p) => p.cle), d.lateDays]);
      if (texte !== brut.current) { brut.current = texte; setData(preparer(d)); } // rien de neuf : rien à redessiner
      setLuA(new Date(d.calculeLe));
      setErreur(false);
    } catch { setErreur(true); }
  }, []);
  useEffect(() => {
    lire();
    const siVisible = () => { if (!document.hidden) lire(); };
    const id = setInterval(siVisible, RELECTURE_MS);
    document.addEventListener('visibilitychange', siVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', siVisible); };
  }, [lire]);

  const derniere = data ? data.periodes.length - 1 : 0;
  const periode = Math.min(choixPeriode ?? derniere, derniere);
  const vue = useMemo(() => (data ? composer(data, scene, periode, mode) : null), [data, scene, periode, mode]);

  const aller = (cle, m = 0) => { setScene(cle); setMode(m); setPanneau(null); };
  const changerPeriode = (i) => { setPeriode(i >= derniere ? null : Math.max(0, i)); setPanneau(null); };
  choisir.current = (cible) => {
    if (cible?.aller) aller(cible.aller);
    else setPanneau(cible?.centre ? vue.info : cible?.info || null);
  };

  // ── Moteur 3D ──
  useEffect(() => {
    try {
      moteur.current = creerMoteur({
        canvas: canvas.current, calque: calque.current, satellites: SATELLITES,
        zone: () => ({
          gauche: window.innerWidth <= 820 ? 6 : 222,
          haut: tete.current.getBoundingClientRect().bottom + 6,
          bas: pied.current.getBoundingClientRect().top - 6,
        }),
        surChoix: (c) => choisir.current(c),
        surSurvol: (info, x, y) => {
          const b = bulle.current;
          b.hidden = !info;
          if (!info) return;
          b.firstChild.textContent = info.titre;
          b.lastChild.textContent = `${info.lignes[0][0]} : ${info.lignes[0][1]}`;
          b.style.transform = `translate(${Math.min(x + 14, window.innerWidth - 262)}px,${Math.min(y + 14, window.innerHeight - 70)}px)`;
        },
      });
    } catch (err) {
      console.warn('Salle de contrôle sans 3D :', err.message); // WebGL absent : le tableau suffit
      setSans3D(true);
    }
    return () => { moteur.current?.detruire(); moteur.current = null; sceneVue.current = null; };
  }, []);
  useEffect(() => {
    if (!vue || !moteur.current) return;
    moteur.current.mesurerZone();
    moteur.current.montrer(vue, sceneVue.current !== scene);
    sceneVue.current = scene;
  }, [vue, scene]);

  // ── Lecture des mois ──
  useEffect(() => {
    if (!lecture) return undefined;
    if (vue?.actuel) { setLecture(false); return undefined; }
    if (periode >= derniere) { setLecture(false); return undefined; }
    const id = setTimeout(() => setPeriode(periode + 1 >= derniere ? null : periode + 1), 1100);
    return () => clearTimeout(id);
  }, [lecture, periode, derniere, vue]);
  const lireMois = () => {
    if (!lecture && periode >= derniere && derniere > 0) changerPeriode(0);
    setLecture(!lecture);
  };
  const viserMois = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setLecture(false);
    changerPeriode(Math.floor(((e.clientX - r.left) / r.width) * (derniere + 1)));
  };
  const clavierMois = (e) => {
    const pas = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (pas) { e.preventDefault(); setLecture(false); changerPeriode(periode + pas); }
  };
  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape') setPanneau(null); };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, []);

  // Sur téléphone, l'onglet et le filtre ouverts peuvent être hors de la barre
  useEffect(() => {
    document.querySelectorAll('.sdc-nav [aria-current="true"], .sdc-modes [aria-pressed="true"]')
      .forEach((b) => b.scrollIntoView({ block: 'nearest', inline: 'center' }));
  }, [scene, mode, !data]); // eslint-disable-line react-hooks/exhaustive-deps

  const courant = ONGLETS.find((o) => o.cle === scene);
  const aVoir = data ? alertes(data, periode) : {};
  const hauteurs = useMemo(() => (data ? barres(data, scene) : []), [data, scene]);
  const max = Math.max(1, ...hauteurs);
  const enTableau = tableau || sans3D;

  return (
    <div className="sdc" style={{ '--h': courant.couleur }}>
      {ONGLETS.map((o) => (
        <div key={o.cle} className="sdc-ciel" style={{ opacity: o.cle === scene ? 1 : 0, background: `linear-gradient(${o.ciel[0]},${o.ciel[1]} 46%,#060c1a)` }} />
      ))}
      <canvas ref={canvas} className="sdc-gl" aria-label="Vue 3D. Les mêmes chiffres sont disponibles avec le bouton Tableau." />
      <div ref={calque} className="sdc-labs" hidden={enTableau} />

      <header ref={tete} className="sdc-tete" aria-live="polite">
        <h1>{vue ? vue.titre : erreur ? 'Chiffres indisponibles' : 'Salle de contrôle'}</h1>
        <p>{vue ? vue.texte : erreur ? 'Le serveur n’a pas répondu. Nouvel essai dans une minute.' : 'Lecture des chiffres de la GED…'}</p>
      </header>

      <nav className="sdc-nav" aria-label="Domaines">
        <button type="button" className="sdc-retour" onClick={() => navigate('/dashboard')}><ArrowLeft size={16} /> Retour à la GED</button>
        <b>Salle de contrôle</b>
        {ONGLETS.map((o) => (
          <button key={o.cle} type="button" aria-current={o.cle === scene} onClick={() => aller(o.cle)}>
            {o.nom}<em>{aVoir[o.cle] || ''}</em>
          </button>
        ))}
        <p>{luA && `Chiffres de ${luA.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${erreur ? ', serveur injoignable depuis' : ', relus chaque minute'}.`}</p>
      </nav>

      {!sans3D && <button type="button" className="sdc-bascule" aria-pressed={tableau} onClick={() => setTableau(!tableau)}>{tableau ? 'Vue 3D' : 'Tableau'}</button>}
      {enTableau && vue && (
        <div className="sdc-tableau">
          <table>
            <thead><tr>{vue.entetes.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
            <tbody>{vue.lignes.map((l) => <tr key={l[0]}>{l.map((x, i) => <td key={vue.entetes[i]}>{x}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}

      {panneau && (
        <aside className="sdc-panneau">
          <button type="button" className="sdc-x" aria-label="Fermer" onClick={() => setPanneau(null)}><X size={18} /></button>
          <h2>{panneau.titre}</h2>
          {panneau.lignes && <dl>{panneau.lignes.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
          {panneau.choix?.map((c) => <button key={c.nom} type="button" className="sdc-go" onClick={() => aller(c.aller, c.mode)}>{c.nom}<strong>{c.valeur}</strong></button>)}
          {panneau.note && <p>{panneau.note}</p>}
          {panneau.lien && <button type="button" className="sdc-lien" onClick={() => navigate(panneau.lien)}>{panneau.lienNom}</button>}
        </aside>
      )}
      <div ref={bulle} className="sdc-bulle" hidden><b /><span /></div>

      <footer ref={pied} className="sdc-pied">
        {MODES[scene].length > 0 && (
          <div className="sdc-modes">
            {MODES[scene].map((m, i) => <button key={m} type="button" aria-pressed={i === mode} onClick={() => { setMode(i); setPanneau(null); }}>{m}</button>)}
          </div>
        )}
        {vue?.actuel && <div className="sdc-temps sdc-actuel">État d’aujourd’hui : la GED ne garde pas l’historique de ces chiffres.</div>}
        {vue && !vue.actuel && (
          <div className="sdc-temps">
            <button type="button" className="sdc-lire" aria-label={lecture ? 'Pause' : 'Lire les mois'} onClick={lireMois}>{lecture ? <Pause size={18} /> : <Play size={18} />}</button>
            <div
              className="sdc-barres" role="slider" tabIndex={0} aria-label="Période affichée" aria-valuemin={1} aria-valuemax={derniere + 1}
              aria-valuenow={periode + 1} aria-valuetext={data.periodes[periode].nom} onKeyDown={clavierMois}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); viserMois(e); }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) viserMois(e); }}
            >
              {data.periodes.map((p, i) => <i key={p.cle} className={i === periode ? 'is-on' : ''} style={{ height: `${(hauteurs[i] / max) * 100}%` }} title={`${p.nom} : ${Math.round(hauteurs[i]).toLocaleString('fr-FR')}`} />)}
            </div>
            <div className="sdc-mois">{data.periodes[periode].nom}</div>
          </div>
        )}
      </footer>
    </div>
  );
}
