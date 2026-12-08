'use strict';
/*
 * Le guide en mémoire : régions, appellations, cépages, plats, millésimes,
 * fiches du guide — et les index qui les relient.
 *
 * Une fiche se désigne partout par son type et son identifiant :
 *   a = appellation, c = cépage, r = région, p = plat, g = fiche du guide.
 */
(function (racine) {

  const { normaliser } = Outils;

  const G = {
    regions: [], appellations: [], cepages: [], plats: [], millesimes: [], guide: [],
    styles: [], familles: [], rubriques: [],
  };
  const parType = { a: new Map(), c: new Map(), r: new Map(), p: new Map(), g: new Map() };
  const index = {
    appsDeRegion: new Map(), appsDeCepage: new Map(), platsDeApp: new Map(), platsDeStyle: new Map(),
    appsDeStyle: new Map(), zonesDeRegion: new Map(),
  };
  let recherche = [];

  const NOMS_TYPE = { a: 'Appellation', c: 'Cépage', r: 'Région', p: 'Accord', g: 'Guide' };

  function ajouter(carte, cle, valeur) {
    if (!carte.has(cle)) carte.set(cle, []);
    carte.get(cle).push(valeur);
  }

  async function charger() {
    const reponse = await fetch('data/guide.json');
    if (!reponse.ok) throw new Error('guide : ' + reponse.status);
    Object.assign(G, await reponse.json());

    for (const r of G.regions) parType.r.set(r.id, r);
    for (const a of G.appellations) parType.a.set(a.id, a);
    for (const c of G.cepages) parType.c.set(c.id, c);
    for (const p of G.plats) parType.p.set(p.id, p);
    for (const g of G.guide) parType.g.set(g.id, g);

    for (const a of G.appellations) {
      ajouter(index.appsDeRegion, a.r, a);
      for (const [c, principal] of a.cep) ajouter(index.appsDeCepage, c, { a, principal: !!principal });
      for (const s of a.sty) ajouter(index.appsDeStyle, s, a);
    }
    for (const p of G.plats) {
      for (const v of p.vins) ajouter(index.platsDeApp, v, { p, audace: false });
      for (const v of p.aud) ajouter(index.platsDeApp, v, { p, audace: true });
      for (const s of p.sty) ajouter(index.platsDeStyle, s, p);
    }
    for (const z of G.millesimes) ajouter(index.zonesDeRegion, z.r, z);

    const fr = (x, y) => x.nom.localeCompare(y.nom, 'fr');
    G.cepages.sort(fr);
    G.plats.sort(fr);

    recherche = [];
    const entrer = (t, f, extra, poids) => recherche.push({
      t, f, nom: normaliser(f.nom), extra: normaliser(extra || ''), def: normaliser(f.def || f.conseil || ''), poids,
    });
    for (const r of G.regions) entrer('r', r, r.sous.map((s) => s[0]).join(' '), 5);
    for (const a of G.appellations) entrer('a', a, a.sous + ' ' + a.crus, 4);
    for (const c of G.cepages) entrer('c', c, c.alias, 4);
    for (const p of G.plats) entrer('p', p, '', 3);
    for (const g of G.guide) entrer('g', g, '', g.rub === 'lexique' ? 1 : 2);
  }

  /* Les mots qui ne disent rien de ce que l'on cherche : « un vin pour la
   * raclette » se réduit à « raclette ». */
  const MOTS_VIDES = new Set(('vin vins pour avec sans de du des le la les un une et ou au aux en sur dans '
    + 'quel quels quelle quelles que quoi boire servir accord accords mets plat a d l').split(' '));

  /* Ce que vaut une fiche pour un mot (ou un groupe de mots) : le nom d'abord
   * (début, puis milieu), puis les autres noms (alias, crus, sous-régions),
   * puis la définition. Zéro : rien. */
  function noteDe(e, q) {
    if (e.nom === q) return 100;
    if (e.nom.startsWith(q)) return 80;
    if ((' ' + e.nom).includes(' ' + q) || e.nom.includes('-' + q)) return 65;
    if (e.nom.includes(q)) return 50;
    if (e.extra.includes(q)) return 35;
    if (q.length >= 4 && e.def.includes(q)) return 15;
    return 0;
  }

  /* L'année qu'une requête mentionne, si le guide a des millésimes pour elle :
   * « chablis 2019 » → 2019. */
  function anneeDe(requete) {
    const m = /\b(19|20)\d\d\b/.exec(String(requete || ''));
    if (!m || !G.millesimes.length) return null;
    const an = Number(m[0]);
    return G.millesimes[0].annees.some((a) => a[0] === an) ? an : null;
  }

  /* Recherche dans tout le guide. La requête entière d'abord ; puis, s'il y a
   * plusieurs mots, les fiches qui les contiennent tous, où que ce soit ; à
   * défaut, les noms à une faute de frappe près. Une année ne compte pas : elle
   * sert à proposer le millésime (voir `anneeDe`). */
  function chercher(requete, limite) {
    const q = normaliser(normaliser(requete).replace(/\b(19|20)\d\d\b/g, ' '));
    if (q.length < 2) return [];
    const trouves = [];
    const vus = new Set();
    const retenir = (e, note, via) => { vus.add(e); trouves.push({ t: e.t, f: e.f, note: note + e.poids, via }); };
    /* « saint emilion » doit trouver « Saint-Émilion » */
    const lie = q.includes(' ') ? q.replace(/ /g, '-') : null;
    for (const e of recherche) {
      const note = Math.max(noteDe(e, q), lie ? noteDe(e, lie) : 0);
      if (note) retenir(e, note, note === 35 ? 'extra' : (note === 15 ? 'def' : 'nom'));
    }
    const mots = q.split(/[ ']/).filter((m) => m.length >= 2 && !MOTS_VIDES.has(m));
    if (mots.length && mots.join(' ') !== q) {
      for (const e of recherche) {
        if (vus.has(e)) continue;
        let somme = 0;
        let tous = true;
        for (const m of mots) {
          const note = noteDe(e, m);
          if (!note) { tous = false; break; }
          somme += note;
        }
        /* un peu en retrait de la requête entière : 60 % de la note moyenne */
        if (tous) retenir(e, 0.6 * somme / mots.length, 'mots');
      }
    }
    if (!trouves.length) {
      for (const mot of (mots.length ? mots : [q])) {
        if (mot.length < 4) continue;
        const plafond = mot.length >= 7 ? 2 : 1;
        for (const e of recherche) {
          if (vus.has(e)) continue;
          for (const partie of e.nom.split(/[ -]/)) {
            if (partie.length >= 4 && Outils.distance(partie, mot, plafond) <= plafond) {
              retenir(e, 10, 'proche');
              break;
            }
          }
        }
      }
    }
    trouves.sort((x, y) => y.note - x.note || x.f.nom.localeCompare(y.f.nom, 'fr'));
    return trouves.slice(0, limite || 60);
  }

  /* Le nom d'une fiche tel qu'il se lit au fil d'une phrase : « le merlot »,
   * mais « Pauillac ». Les cépages perdent leur majuscule et leur parenthèse. */
  function nomCourant(t, f) {
    if (t !== 'c') return f.nom;
    const nu = f.nom.replace(/\s*\(.*\)$/, '');
    return nu.charAt(0).toLowerCase() + nu.slice(1);
  }

  racine.Guide = {
    charger, chercher, anneeDe, nomCourant, NOMS_TYPE,
    get: (t, id) => (parType[t] ? parType[t].get(id) : undefined),
    get donnees() { return G; },
    appsDeRegion: (id) => index.appsDeRegion.get(id) || [],
    appsDeCepage: (id) => index.appsDeCepage.get(id) || [],
    appsDeStyle: (id) => index.appsDeStyle.get(id) || [],
    platsDeApp: (id) => index.platsDeApp.get(id) || [],
    platsDeStyle: (id) => index.platsDeStyle.get(id) || [],
    zonesDeRegion: (id) => index.zonesDeRegion.get(id) || [],
    style: (id) => G.styles.find((s) => s[0] === id),
    famille: (id) => G.familles.find((s) => s[0] === id),
  };

})(window);
