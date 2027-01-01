// Moteur 3D de la Salle de contrôle : dessine des volumes (feuilles, socles…),
// un nuage de particules et des étiquettes cliquables. Il ne connaît pas la GED :
// les scènes viennent de scenes.js.
//
// Sobriété : il ne redessine que si quelque chose bouge. Sans interaction, la
// rotation douce s'arrête au bout de ROTATION_MS et plus rien n'est calculé. Sur
// un poste lent (ou sans carte graphique), il passe en rendu allégé.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, ColorManagement, CylinderGeometry, DoubleSide,
  FrontSide, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Line, LineBasicMaterial, LineSegments,
  LinearSRGBColorSpace, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Points, Raycaster, Scene, ShaderMaterial,
  SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';

ColorManagement.enabled = false; // couleurs utilisées telles quelles, comme en CSS

const ROTATION_MS = 20_000;
const MAX = [900, 40, 220]; // volumes par forme : boîte, cylindre, silhouette
const CLE_LEGER = 'sdc-rendu-leger';
const lisse = (q) => q * q * (3 - 2 * q);
const borner = (v, a, b) => Math.min(b, Math.max(a, v));

/** Suite pseudo-aléatoire reproductible : une scène a toujours la même allure. */
export const hasard = (graine) => {
  let a = Math.imul(graine, 2654435761) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const VS_VOLUME = `varying vec3 vN,vP,vS,vC;varying float vY;
void main(){vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 vN=normal;vP=position;vS=s;vC=instanceColor;vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);vY=w.y;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS_VOLUME = `uniform float uB,uO;varying vec3 vN,vP,vS,vC;varying float vY;
void main(){vec3 n=normalize(vN);float l=.42+.5*max(dot(n,normalize(vec3(.5,.9,.65))),0.)+.12*n.y;
 float e=0.;if(uB>.5){vec3 d=(.5-abs(vP-vec3(0.,.5,0.)))*vS;float mi=min(d.x,min(d.y,d.z)),ma=max(d.x,max(d.y,d.z));e=1.-smoothstep(.015,.05,d.x+d.y+d.z-mi-ma);}
 gl_FragColor=vec4(vC*l+(vC*.35+.1)*e,uO<1.?uO*smoothstep(-3.2,0.,vY):1.);}`;
const VS_POINT = `attribute vec3 b,ca,cb;attribute float s;uniform float k,T,e,d,z;varying vec3 c;
void main(){float q=clamp(k*1.5-s*.5,0.,1.);q=q*q*(3.-2.*q);vec3 p=mix(position,b,q);float u=sin(q*3.14159)*e;
 vec3 h=vec3(sin(s*91.7),sin(s*57.3)*.6+.5,cos(s*73.1));p+=h*u*(3.+s*5.);p.xz+=vec2(-p.z,p.x)*u*.22;
 p+=.05*vec3(sin(T+s*60.),cos(T*.8+s*90.),sin(T*.7+s*40.));
 c=mix(ca,cb,q);vec4 m=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp((1.1+s*1.3)*d*z*26./-m.z,1.,9.);gl_Position=projectionMatrix*m;}`;
const FS_POINT = `uniform float o;varying vec3 c;
void main(){float r=length(gl_PointCoord-.5);if(r>.5)discard;gl_FragColor=vec4(c,o*(1.-smoothstep(.15,.5,r)));}`;

const litLeger = () => { try { return localStorage.getItem(CLE_LEGER) === '1'; } catch { return false; } };
const noteLeger = () => { try { localStorage.setItem(CLE_LEGER, '1'); } catch { /* stockage indisponible */ } };

/**
 * @param canvas       zone de dessin (plein écran)
 * @param calque       élément qui reçoit les étiquettes
 * @param satellites   [{ x, z, couleur, actif, cle }] emplacements de la table de synthèse
 * @param zone         () => ({ gauche, haut, bas }) place laissée libre par l'interface, en pixels
 * @param surChoix     (cible | null) => void ; cible = { info } ou { aller } ou { centre }
 * @param surSurvol    (info | null, x, y) => void
 */
export function creerMoteur({ canvas, calque, satellites, zone, surChoix, surSurvol }) {
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const petit = () => innerWidth <= 820;
  const ren = new WebGLRenderer({ canvas, alpha: true, antialias: !litLeger(), powerPreference: 'low-power' });
  ren.outputColorSpace = LinearSRGBColorSpace;
  const gl = ren.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const carte = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  let leger = litLeger() || /swiftshader|llvmpipe|basic render|software/i.test(carte) || (navigator.hardwareConcurrency || 8) <= 2;

  const sc = new Scene();
  const cam = new PerspectiveCamera(42, 1, 0.1, 200);
  const col = new Color();

  // ── Volumes, et leur reflet dans le sol ──
  const profil = [[0, 0], [0.2, 0.02], [0.23, 0.12], [0.23, 0.5], [0.17, 0.6], [0.07, 0.64], [0.15, 0.7], [0.18, 0.8], [0.15, 0.91], [0.07, 0.98], [0, 1]];
  const formes = [
    new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    new CylinderGeometry(1, 1, 1, 48).translate(0, 0.5, 0),
    new LatheGeometry(profil.map(([x, y]) => new Vector2(x, y)), 14),
  ];
  const miroir = new Group();
  miroir.scale.y = -1;
  sc.add(miroir);
  const couches = formes.map((g, k) => {
    const matiere = (o) => new ShaderMaterial({
      vertexShader: VS_VOLUME, fragmentShader: FS_VOLUME, transparent: o < 1, side: k === 2 ? DoubleSide : FrontSide,
      uniforms: { uB: { value: k === 0 ? 1 : 0 }, uO: { value: o } },
    });
    const a = new InstancedMesh(g, matiere(1), MAX[k]);
    a.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX[k] * 3), 3);
    const b = new InstancedMesh(g, matiere(0.2), MAX[k]);
    b.instanceMatrix = a.instanceMatrix;
    b.instanceColor = a.instanceColor;
    b.renderOrder = -1;
    a.frustumCulled = b.frustumCulled = false;
    a.count = b.count = 0;
    sc.add(a);
    miroir.add(b);
    // c : état affiché, t : état visé (x, y, z, tailles, couleur)
    return { a, b, c: new Float32Array(MAX[k] * 9), t: new Float32Array(MAX[k] * 9), it: [], n: 0 };
  });

  const sol = new Mesh(new PlaneGeometry(90, 90).rotateX(-Math.PI / 2), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { c: { value: new Color() } },
    vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 c;varying vec3 p;void main(){vec2 g=abs(fract(p.xz/2.5-.5)-.5)/fwidth(p.xz/2.5);float l=1.-min(min(g.x,g.y),1.);float f=1.-smoothstep(6.,34.,length(p.xz));gl_FragColor=vec4(mix(vec3(.02,.04,.09),c,l*.55),(.35+l*.35)*f);}',
  }));
  sol.position.y = -0.01;
  sc.add(sol);

  // ── Table holographique de la synthèse ──
  const table = new Group();
  sc.add(table);
  const traits = [];
  const trait = (objet, opacite) => { objet.userData.o = opacite; traits.push(objet); table.add(objet); };
  const encre = (couleur) => new LineBasicMaterial({ color: couleur, transparent: true, opacity: 0 });
  const cercle = (r, x, z, couleur, opacite) => {
    const pts = Array.from({ length: 97 }, (_, i) => new Vector3(Math.cos((i / 48) * Math.PI) * r, 0, Math.sin((i / 48) * Math.PI) * r));
    const l = new Line(new BufferGeometry().setFromPoints(pts), encre(couleur));
    l.position.set(x, 0.02, z);
    trait(l, opacite);
  };
  for (const s of satellites) {
    cercle(2.5, s.x, s.z, s.couleur, s.actif ? 0.95 : 0.3);
    if (s.actif) cercle(2.62, s.x, s.z, s.couleur, 0.5);
  }
  cercle(12.2, 0, 0, '#cfe0ff', 0.8);
  cercle(12.9, 0, 0, '#cfe0ff', 0.45);
  cercle(3.2, 0, 0, '#cfe0ff', 0.5);
  const graduations = [];
  for (let i = 0; i < 180; i++) {
    const t = (i / 90) * Math.PI;
    for (const r of [12.3, i % 5 ? 12.55 : 12.85]) graduations.push(new Vector3(Math.cos(t) * r, 0.02, Math.sin(t) * r));
  }
  trait(new LineSegments(new BufferGeometry().setFromPoints(graduations), encre('#cfe0ff')), 0.8);
  const boule = (r, x, y, z, cible) => {
    const m = new Mesh(new SphereGeometry(r, 8, 8));
    m.position.set(x, y, z);
    m.updateMatrixWorld();
    m.userData = cible;
    return m;
  };
  const cibles = [...satellites.filter((s) => s.actif).map((s) => boule(2.3, s.x, 1, s.z, { aller: s.cle })), boule(2.1, 0, 2.9, 0, { centre: true })];

  // ── Particules ──
  const N = leger ? 4000 : petit() ? 6000 : 12000;
  const P = { position: new Float32Array(N * 3), b: new Float32Array(N * 3), ca: new Float32Array(N * 3).fill(0.8), cb: new Float32Array(N * 3).fill(0.8), s: new Float32Array(N) };
  {
    const r = hasard(5);
    for (let i = 0; i < N; i++) {
      P.s[i] = r();
      for (let j = 0; j < 3; j++) P.position[i * 3 + j] = P.b[i * 3 + j] = (r() - 0.5) * (j === 1 ? 20 : 34) + (j === 1 ? 5 : 0);
    }
  }
  const pg = new BufferGeometry();
  for (const nom of ['position', 'b', 'ca', 'cb']) pg.setAttribute(nom, new BufferAttribute(P[nom], 3));
  pg.setAttribute('s', new BufferAttribute(P.s, 1));
  const u = { k: { value: 1 }, T: { value: 0 }, o: { value: 1 }, e: { value: 1 }, d: { value: 1 }, z: { value: 1 } };
  const nuage = new Points(pg, new ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: VS_POINT, fragmentShader: FS_POINT }));
  nuage.frustumCulled = false;
  nuage.renderOrder = 3;
  sc.add(nuage);

  // Tirage d'un point à la surface des volumes d'une scène
  const poids = (items) => { let s = 0; return items.map((o) => (s += Math.sqrt(Math.max(0.002, o.sx * o.sy * o.sz)) * (o.a < 0.5 ? 0.3 : 1))); };
  const tirer = (r, items, cumul) => {
    const q = r() * cumul[cumul.length - 1];
    let a = 0, z = cumul.length - 1;
    while (a < z) { const h = (a + z) >> 1; if (cumul[h] < q) a = h + 1; else z = h; }
    const o = items[a];
    let x, y, p;
    if (o.k === 0) {
      const f = (r() * 5) | 0, v = r() - 0.5, w = r() - 0.5;
      if (f === 0) [x, y, p] = [v, 1, w];
      else if (f < 3) [x, y, p] = [f === 1 ? -0.5 : 0.5, v + 0.5, w];
      else [x, y, p] = [v, w + 0.5, f === 3 ? 0.5 : -0.5];
    } else {
      const t = r() * 6.2832, h = r(), dessus = o.k === 1 && r() < 0.5;
      const R = (o.k === 1 ? 1 : h < 0.6 ? 0.23 : 0.17) * (dessus ? Math.sqrt(r()) : 1);
      [x, y, p] = [Math.cos(t) * R, dessus ? 1 : h, Math.sin(t) * R];
    }
    return [o.x + x * o.sx, o.y + y * o.sy, o.z + p * o.sz, o];
  };

  function viser(vue, fort) {
    // repartir de la position réellement affichée
    for (let i = 0; i < N; i++) {
      const q = lisse(borner(u.k.value * 1.5 - P.s[i] * 0.5, 0, 1));
      for (let j = i * 3; j < i * 3 + 3; j++) { P.position[j] += (P.b[j] - P.position[j]) * q; P.ca[j] += (P.cb[j] - P.ca[j]) * q; }
    }
    const r = hasard(31);
    let i = 0;
    const poser1 = (x, y, z, couleur, a) => {
      if (i >= N) return;
      P.b.set([x, y, z], i * 3);
      col.set(couleur);
      P.cb.set([col.r * a, col.g * a, col.b * a], i * 3);
      i++;
    };
    if (vue.sphere) {
      // part de chaque domaine : il doit en rester un tiers pour la sphère
      const part = Math.min(0.3, 0.56 / vue.nuages.length);
      for (const n of vue.nuages) {
        if (!n.it.length) continue;
        const cumul = poids(n.it), f = 2.35 / (Math.max(...n.it.map((o) => Math.hypot(o.x, o.z))) + 1);
        for (let q = Math.floor(N * part); q > 0; q--) { const [x, y, z, o] = tirer(r, n.it, cumul); poser1(n.x + x * f, 0.05 + y * f * 1.15, n.z + z * f, o.col, 0.6); }
      }
      const ns = Math.floor(N * 0.32);
      for (let n = 0; n < ns; n++) {
        const y = 1 - (2 * (n + 0.5)) / ns, R = Math.sqrt(1 - y * y), t = n * 2.39996;
        const part = Math.atan2(Math.sin(t), Math.cos(t)) / 6.2832 + 0.5;
        const c = (vue.sphere.find((b) => part <= b[0]) || vue.sphere[vue.sphere.length - 1])[1];
        const g = 1.9 + 0.1 * Math.sin((t % 6.28) * 3 + y * 5);
        poser1(Math.cos(t) * R * g, 2.9 + y * g, Math.sin(t) * R * g, c, 1);
      }
    } else if (vue.it.length) {
      const cumul = poids(vue.it);
      for (let q = Math.floor(N * 0.7); q > 0; q--) { const [x, y, z, o] = tirer(r, vue.it, cumul); poser1(x, y, z, o.col, o.a < 0.5 ? 0.25 : 0.8); }
    }
    while (i < N) { const R = 4 + r() * 24, t = r() * 6.2832; poser1(Math.cos(t) * R, r() * r() * 13, Math.sin(t) * R, vue.couleur, vue.sphere ? 0.25 : 0.55); }
    for (const nom of ['position', 'b', 'ca', 'cb']) pg.attributes[nom].needsUpdate = true;
    u.k.value = calme ? 1 : 0;
    u.e.value = fort ? 1 : 0.12;
  }

  // ── Passage d'une scène à l'autre ──
  let vueCourante = null, suite = null, delai = 0, bouge = true;
  const vue3d = { y: 0.3, p: 0.5, d: 44, ty: 1.5 }, but = { y: 0.3, p: 0.5, d: 25, ty: 1.5 };

  function poser(vue, neuf) {
    const n = [0, 0, 0];
    for (const l of couches) l.it = [];
    for (const o of vue.it) {
      const l = couches[o.k], i = n[o.k];
      if (i >= MAX[o.k]) continue;
      n[o.k]++;
      col.set(o.col);
      const a = 0.25 + 0.75 * o.a, b = 1 - a; // éteint = fondu vers la nuit
      const t = [o.x, o.y, o.z, o.sx, o.sy, o.sz, col.r * a + 0.05 * b, col.g * a + 0.09 * b, col.b * a + 0.17 * b];
      l.t.set(t, i * 9);
      l.it[i] = o;
      if (neuf || i >= l.n) { l.c.set(t, i * 9); l.c.fill(0, i * 9 + 3, i * 9 + 6); } // naît à taille nulle
    }
    couches.forEach((l, k) => {
      for (let i = n[k]; i < l.n; i++) l.t.fill(0, i * 9 + 3, i * 9 + 6);
      l.n = Math.max(n[k], neuf ? 0 : l.n);
    });
    bouge = true;
  }

  function montrer(vue, neuf) {
    vueCourante = vue;
    if (neuf) {
      const [y, p, d] = vue.cam, tour = 2 * Math.PI;
      const ecart = ((((y - but.y + Math.PI) % tour) + tour) % tour) - Math.PI; // au plus court
      const large = (innerWidth - (petit() ? 0 : 210)) / innerHeight;
      Object.assign(but, { y: but.y + ecart, p, d: d * Math.max(1, (petit() ? 1.08 : 1.16) * Math.min(2.5, 1.25 / Math.max(0.45, large))), ty: vue.sphere ? 1.6 : 1.3 });
      for (const l of couches) for (let i = 0; i < l.n; i++) l.t.fill(0, i * 9 + 3, i * 9 + 6);
      bouge = true;
      if (calme) poser(vue, true);
      else { suite = vue; delai = 0.75; }
    } else if (suite) suite = vue;
    else poser(vue, false);
    viser(vue, neuf);
    sol.material.uniforms.c.value.set(vue.couleur);
    poserEtiquettes(vue.lab);
    reveiller();
  }

  // ── Étiquettes : projetées à l'écran, sans chevauchement ──
  let labs = [];
  const v3 = new Vector3();
  function poserEtiquettes(liste) {
    calque.replaceChildren();
    labs = liste.map((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sdc-lab';
      b.append(`${l.n} `);
      const v = document.createElement('span');
      v.textContent = l.v;
      b.append(v);
      b.style.setProperty('--c', l.c);
      b.style.visibility = 'hidden';
      if (l.cible) b.onclick = () => surChoix(l.cible);
      else b.disabled = true;
      calque.append(b);
      return { b, p: l.p, pr: l.w };
    });
    for (const l of labs) { l.w = l.b.offsetWidth; l.h = l.b.offsetHeight; }
    labs.sort((a, b) => b.pr - a.pr);
  }
  let libre = { gauche: 0, haut: 0, bas: innerHeight };
  function placerEtiquettes() {
    const pris = [], L = innerWidth, H = innerHeight;
    for (const l of labs) {
      v3.set(...l.p).project(cam);
      let x = ((v3.x + 1) / 2) * L - l.w / 2, y = ((1 - v3.y) / 2) * H - l.h;
      let ok = v3.z < 1 && x > libre.gauche - l.w * 0.4 && x < L - l.w * 0.6 && y > libre.haut - 30 && y < libre.bas;
      x = borner(x, libre.gauche, L - l.w - 6);
      y = Math.max(libre.haut, y);
      for (let essai = 0; ok; essai++) {
        const choc = pris.find((q) => x < q.x + q.w + 3 && q.x < x + l.w + 3 && y < q.y + q.h + 2 && q.y < y + l.h + 2);
        if (!choc) break;
        y = choc.y - l.h - 3;
        if (essai > 4 || y < libre.haut) ok = false;
      }
      if (ok) { pris.push({ x, y, w: l.w, h: l.h }); l.b.style.transform = `translate(${x | 0}px,${y | 0}px)`; }
      const v = ok ? 'visible' : 'hidden';
      if (l.vis !== v) l.b.style.visibility = l.vis = v;
    }
  }

  // ── Boucle de dessin, seulement quand il le faut ──
  const m4 = new Matrix4();
  let raf = 0, avant = 0, rendu = 0, touche = performance.now(), T = 0, fini = false;
  const mesure = { n: 0, total: 0 };
  function taille() {
    const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio || 1, leger ? 1 : 1.5);
    ren.setPixelRatio(r);
    ren.setSize(w, h, false);
    u.d.value = ((r * h) / 900) * 1.25;
    cam.aspect = w / h;
    cam.setViewOffset(w, h, petit() ? 0 : -106, petit() ? 10 : -18, w, h);
    miroir.visible = !leger;
    libre = zone();
    reveiller();
  }
  function reveiller() {
    touche = performance.now();
    if (!raf && !fini) { avant = touche; raf = requestAnimationFrame(image); }
  }
  function image(t) {
    raf = 0;
    if (fini) return;
    const depuis = t - touche;
    const tourne = !calme && depuis > 3500 && depuis < ROTATION_MS;
    const transition = suite || bouge || u.k.value < 1;
    // rotation douce (ou rendu allégé) : 30 images par seconde suffisent
    if ((leger || (tourne && !transition)) && t - rendu < 30) { raf = requestAnimationFrame(image); return; }
    const brut = t - avant;
    const dt = Math.min(0.1, brut / 1000);
    avant = rendu = t;
    if (!calme) T += dt;

    if (suite && (delai -= dt) <= 0) { const v = suite; suite = null; poser(v, true); }
    const f = calme ? 1 : 1 - Math.exp(-dt * 6);
    if (bouge) {
      let reste = 0;
      for (const l of couches) {
        const { c, t: vise } = l;
        for (let i = 0; i < l.n; i++) {
          const j = i * 9;
          for (let q = j; q < j + 9; q++) { const e = vise[q] - c[q]; if (Math.abs(e) > reste) reste = Math.abs(e); c[q] += e * f; }
          m4.makeScale(Math.max(1e-4, c[j + 3]), Math.max(1e-4, c[j + 4]), Math.max(1e-4, c[j + 5])).setPosition(c[j], c[j + 1], c[j + 2]);
          l.a.setMatrixAt(i, m4);
          l.a.instanceColor.setXYZ(i, c[j + 6], c[j + 7], c[j + 8]);
        }
        l.a.count = l.b.count = l.n;
        l.a.instanceMatrix.needsUpdate = l.a.instanceColor.needsUpdate = true;
        l.a.boundingSphere = null; // recalculée au prochain clic
      }
      if (reste < 0.002) bouge = false;
    }

    u.T.value = T;
    u.k.value = Math.min(1, u.k.value + dt / 1.5);
    const syn = !!vueCourante?.sphere;
    u.z.value += ((syn ? 1.9 : 1) - u.z.value) * f;
    u.o.value += ((syn ? 0.95 : u.k.value < 0.7 ? 0.9 : 0.3) - u.o.value) * f;
    for (const l of traits) l.material.opacity += ((syn ? l.userData.o : 0) - l.material.opacity) * f;
    table.visible = traits[traits.length - 1].material.opacity > 0.01;
    if (tourne) but.y += dt * 0.045;
    let derive = 0;
    const g = calme ? 1 : 1 - Math.exp(-dt * 4);
    for (const k in but) { const e = but[k] - vue3d[k]; derive = Math.max(derive, Math.abs(e)); vue3d[k] += e * g; }
    const c = vue3d;
    cam.position.set(Math.sin(c.y) * Math.cos(c.p) * c.d, c.ty + Math.sin(c.p) * c.d, Math.cos(c.y) * Math.cos(c.p) * c.d);
    cam.lookAt(0, c.ty, 0);
    ren.render(sc, cam);
    placerEtiquettes();

    // Poste lent : mesuré sur 45 images consécutives d'une transition
    if (!leger && transition && brut < 400) {
      mesure.total += brut;
      if (++mesure.n === 45) {
        if (mesure.total / 45 > 36) { leger = true; noteLeger(); taille(); }
        mesure.n = mesure.total = 0;
      }
    }
    if (suite || bouge || u.k.value < 1 || derive > 0.001 || (!calme && depuis < ROTATION_MS)) raf = requestAnimationFrame(image);
  }

  // ── Souris, doigts ──
  const rc = new Raycaster(), v2 = new Vector2(), doigts = new Map();
  let chemin = 0, pince = 0;
  function sous(e) {
    v2.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    rc.setFromCamera(v2, cam);
    if (vueCourante?.sphere) return rc.intersectObjects(cibles)[0]?.object.userData || null;
    const h = rc.intersectObjects(couches.map((l) => l.a))[0];
    const o = h && couches.find((l) => l.a === h.object).it[h.instanceId];
    return o?.info ? { info: o.info } : null;
  }
  const zoomer = (r) => { but.d = borner(but.d * r, 9, 60); reveiller(); };
  const bas = (e) => { canvas.setPointerCapture(e.pointerId); doigts.set(e.pointerId, e); if (doigts.size === 1) chemin = 0; pince = 0; surSurvol(null); };
  let survol = 0;
  const glisse = (e) => {
    const a = doigts.get(e.pointerId);
    if (a) {
      doigts.set(e.pointerId, e);
      if (doigts.size === 2) {
        const [p, q] = [...doigts.values()], d = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY);
        if (pince) zoomer(pince / d);
        pince = d;
        chemin = 99;
        return;
      }
      const dx = e.clientX - a.clientX, dy = e.clientY - a.clientY;
      chemin += Math.abs(dx) + Math.abs(dy);
      if (chemin > 4) { canvas.classList.add('is-drag'); but.y -= dx * 0.006; but.p = borner(but.p + dy * 0.005, 0.12, 1.35); reveiller(); }
      return;
    }
    if (e.pointerType === 'touch' || e.timeStamp - survol < 50) return;
    survol = e.timeStamp;
    const h = vueCourante && sous(e);
    canvas.classList.toggle('is-pick', !!h);
    surSurvol(h?.info || null, e.clientX, e.clientY);
  };
  const haut = (e) => {
    if (!doigts.delete(e.pointerId)) return;
    canvas.classList.remove('is-drag');
    pince = 0;
    if (e.type === 'pointerup' && chemin <= 4 && !doigts.size && vueCourante) surChoix(sous(e));
  };
  const sortie = () => surSurvol(null);
  const roue = (e) => { e.preventDefault(); zoomer(Math.exp(borner(e.deltaY, -60, 60) * 0.002)); };
  const ecoutes = [['pointerdown', bas], ['pointermove', glisse], ['pointerup', haut], ['pointercancel', haut], ['pointerleave', sortie]];
  for (const [n, fn] of ecoutes) canvas.addEventListener(n, fn);
  canvas.addEventListener('wheel', roue, { passive: false });
  addEventListener('resize', taille);
  taille();

  return {
    montrer,
    /** À rappeler quand le titre ou la barre du bas changent de hauteur. */
    mesurerZone() { libre = zone(); reveiller(); },
    /** Dessine-t-il en ce moment ? (contrôle de sobriété) */
    actif: () => raf !== 0,
    detruire() {
      fini = true;
      cancelAnimationFrame(raf);
      removeEventListener('resize', taille);
      for (const [n, fn] of ecoutes) canvas.removeEventListener(n, fn);
      canvas.removeEventListener('wheel', roue);
      calque.replaceChildren();
      sc.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); if (o.isInstancedMesh) o.dispose(); });
      for (const m of cibles) { m.geometry.dispose(); m.material.dispose(); }
      ren.dispose();
    },
  };
}
