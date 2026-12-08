'use strict';
/*
 * L'onglet « Vins » : l'accueil du guide et la recherche.
 *
 * Sans requête : de quoi reprendre sa lecture (les dernières fiches ouvertes,
 * les fiches gardées), puis les régions, les genres de vin, quelques portes
 * d'entrée. Avec une requête : les résultats de tout le guide, appellations,
 * cépages, accords et lexique mêlés, les plus proches d'abord, que l'on peut
 * réduire à un seul type ; une année dans la requête propose le millésime.
 */
(function (racine) {

  const { element, bouton } = Outils;
  const GARDEES_VISIBLES = 4;
  let style = null;
  let minuterie = null;
  let typeChoisi = 'tous';
  let toutesGardees = false;

  const fiches = (cles) => cles.map((cle) => { const [t, id] = cle.split(':'); return [t, Guide.get(t, id)]; }).filter((x) => x[1]);

  function carteRegion(r) {
    const apps = Guide.appsDeRegion(r.id);
    const b = bouton('carte-region region-' + r.id, null, () => Fiche.ouvrir('r', r.id));
    b.appendChild(element('span', 'carte-region-nom', r.nom));
    b.appendChild(element('span', 'carte-region-nombre', Outils.pluriel(apps.length, 'appellation', 'appellations')));
    const cepages = r.cep.slice(0, 3).map((id) => Guide.get('c', id)).filter(Boolean).map((c) => Guide.nomCourant('c', c));
    if (cepages.length) b.appendChild(element('span', 'carte-region-cepages', cepages.join(', ')));
    return b;
  }

  /* Une petite carte pour une fiche déjà ouverte : son type, son nom. */
  function carteReprise(t, f) {
    const region = t === 'a' ? f.r : (t === 'r' ? f.id : null);
    const b = bouton('reprise type-' + t + (region ? ' region-' + region : ''), null, () => Fiche.ouvrir(t, f.id));
    b.appendChild(element('span', 'reprise-type', Guide.NOMS_TYPE[t]));
    b.appendChild(element('span', 'reprise-nom', f.nom.replace(/\s*\(.*\)$/, '')));
    return b;
  }

  function lancer(q) {
    const champ = document.getElementById('q');
    champ.value = q;
    surSaisie();
    racine.scrollTo(0, 0);
  }

  function dessinerAccueil() {
    const zone = document.getElementById('vins-accueil');
    zone.textContent = '';
    const G = Guide.donnees;

    const recherches = Memoire.recherches.toutes();
    if (recherches.length) {
      const tete = element('div', 'rubrique-tete');
      tete.appendChild(Rendu.titre('Recherches récentes'));
      tete.appendChild(bouton('lien-discret', 'Effacer', () => { Memoire.recherches.vider(); dessinerAccueil(); }));
      zone.appendChild(tete);
      const rangee = element('div', 'filtres');
      for (const q of recherches) rangee.appendChild(bouton('filtre', q, () => lancer(q)));
      zone.appendChild(rangee);
    }

    const recents = fiches(Memoire.recents.toutes()).slice(0, 8);
    if (recents.length) {
      zone.appendChild(Rendu.titre('Reprendre'));
      const rangee = element('div', 'reprises');
      for (const [t, f] of recents) rangee.appendChild(carteReprise(t, f));
      zone.appendChild(rangee);
    }

    const gardees = fiches(Memoire.favoris.tous());
    if (gardees.length) {
      zone.appendChild(Rendu.titre('Vos fiches gardées'));
      const groupe = element('div', 'groupe');
      const montrees = toutesGardees ? gardees : gardees.slice(0, GARDEES_VISIBLES);
      for (const [t, f] of montrees) groupe.appendChild(Rendu.ligne(t, f, { apercu: false }));
      zone.appendChild(groupe);
      if (gardees.length > GARDEES_VISIBLES) {
        zone.appendChild(bouton('lien-discret', toutesGardees ? 'N’en montrer que quelques-unes' : 'Voir les ' + gardees.length + ' fiches gardées',
          () => { toutesGardees = !toutesGardees; dessinerAccueil(); }));
      }
    }

    zone.appendChild(Rendu.titre('Les régions'));
    const grille = element('div', 'grille-regions');
    const ordre = G.regions.slice().sort((x, y) => x.nom.localeCompare(y.nom, 'fr'));
    for (const r of ordre) grille.appendChild(carteRegion(r));
    zone.appendChild(grille);

    zone.appendChild(Rendu.titre('Par genre de vin'));
    const filtres = element('div', 'filtres');
    Rendu.filtres(filtres, G.styles.map((s) => [s[0], s[1]]), style, (v) => { style = style === v ? null : v; dessinerAccueil(); if (style) document.getElementById('liste-style').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    zone.appendChild(filtres);
    const listeStyle = element('div');
    listeStyle.id = 'liste-style';
    if (style) {
      const st = Guide.style(style);
      listeStyle.appendChild(element('p', 'discret', st[2]));
      const apps = Guide.appsDeStyle(style);
      for (const r of ordre) {
        const dans = apps.filter((a) => a.r === r.id).sort((x, y) => (x.sty.indexOf(style) - y.sty.indexOf(style)) || x.nom.localeCompare(y.nom, 'fr'));
        if (!dans.length) continue;
        listeStyle.appendChild(element('h4', 'titre-groupe region-' + r.id, r.nom));
        const groupe = element('div', 'groupe');
        for (const a of dans) groupe.appendChild(Rendu.ligne('a', a, { apercu: false, sous: a.sous }));
        listeStyle.appendChild(groupe);
      }
    }
    zone.appendChild(listeStyle);

    zone.appendChild(Rendu.titre('À découvrir'));
    const acces = element('div', 'acces');
    const porte = (titre, texte, action) => {
      const b = bouton('acces-bouton', null, action);
      b.appendChild(element('span', 'acces-titre', titre));
      b.appendChild(element('span', 'acces-texte', texte));
      acces.appendChild(b);
    };
    porte('Une appellation au hasard', 'Pour sortir de ses habitudes', () => {
      const a = G.appellations[Math.floor(Math.random() * G.appellations.length)];
      Fiche.ouvrir('a', a.id);
    });
    porte('La carte des vignobles', 'Les vignes, appellation par appellation', () => App.aller('carte'));
    porte('Que boire avec… ?', G.plats.length + ' plats et fromages', () => App.aller('accords'));
    porte('Le guide du vin', 'Étiquette, service, classements, lexique', () => App.aller('guide'));
    zone.appendChild(acces);

    zone.appendChild(element('p', 'sante', 'L’abus d’alcool est dangereux pour la santé. À consommer avec modération.'));
  }

  /* L'accueil se redessine quand la lecture a changé (une fiche ouverte, une
   * fiche gardée). Ce qui s'ajoute en haut ne doit pas faire sauter la page
   * sous les yeux : on rattrape la différence de hauteur. */
  function rafraichirAccueil() {
    const zone = document.getElementById('vins-accueil');
    const avant = zone.offsetHeight;
    dessinerAccueil();
    const ecart = zone.offsetHeight - avant;
    if (ecart && App.vue === 'vins' && !zone.hidden && racine.scrollY > 120) racine.scrollBy(0, ecart);
  }

  /* Une année dans la requête : le millésime des vignobles concernés, ou de
   * tous quand l'année est seule. */
  function millesimes(zone, an, trouves) {
    const G = Guide.donnees;
    let zones = G.millesimes;
    const premier = trouves.find((r) => r.t === 'a' || r.t === 'r');
    if (trouves.length) {
      if (!premier) return;
      zones = Guide.zonesDeRegion(premier.t === 'a' ? premier.f.r : premier.f.id);
    }
    if (!zones.length) return;
    zone.appendChild(Rendu.titre('Le millésime ' + an));
    const groupe = element('div', 'groupe');
    for (const z of zones) {
      const annee = z.annees.find((a) => a[0] === an);
      if (!annee) continue;
      const b = bouton('fiche-ligne type-m' + (z.r ? ' region-' + z.r : ''), null, () => Millesimes.montrerAnnee(z.id, an));
      const tete = element('span', 'fiche-ligne-tete');
      tete.appendChild(element('span', 'fiche-ligne-nom', z.nom));
      tete.appendChild(element('span', 'etiquette', annee[1] ? annee[1] + ' sur 5' : 'pas encore noté'));
      b.appendChild(tete);
      b.appendChild(element('span', 'apercu', Rendu.nu(annee[3])));
      groupe.appendChild(b);
    }
    zone.appendChild(groupe);
  }

  function dessinerResultats(q) {
    const zone = document.getElementById('vins-resultats');
    zone.textContent = '';
    const trouves = Guide.chercher(q, 120);
    const an = Guide.anneeDe(q);
    if (an) millesimes(zone, an, trouves);
    if (!trouves.length) {
      if (zone.firstChild) return;   // une année seule : les millésimes suffisent
      const rien = element('div', 'rien');
      rien.appendChild(element('p', 'rien-titre', 'Rien ne correspond.'));
      rien.appendChild(element('p', 'discret', 'Essayez une autre orthographe, ou un mot plus court.'));
      zone.appendChild(rien);
      return;
    }

    /* un filtre par type, quand les résultats en mêlent plusieurs */
    const compte = {};
    for (const r of trouves) compte[r.t] = (compte[r.t] || 0) + 1;
    const types = ['a', 'c', 'r', 'p', 'g'].filter((t) => compte[t]);
    if (!compte[typeChoisi]) typeChoisi = 'tous';
    if (types.length > 1) {
      const pluriels = { a: 'Appellations', c: 'Cépages', r: 'Régions', p: 'Accords', g: 'Guide' };
      const filtres = element('div', 'filtres filtres-types');
      Rendu.filtres(filtres, [['tous', 'Tout', trouves.length]].concat(types.map((t) => [t, pluriels[t], compte[t]])), typeChoisi,
        (v) => { typeChoisi = v; dessinerResultats(q); });
      zone.appendChild(filtres);
    } else {
      zone.appendChild(element('p', 'discret compte', Outils.pluriel(trouves.length, 'résultat', 'résultats')));
    }

    const groupe = element('div', 'groupe');
    for (const r of trouves) {
      if (typeChoisi !== 'tous' && r.t !== typeChoisi) continue;
      groupe.appendChild(Rendu.ligne(r.t, r.f, { requete: q, marque: Guide.NOMS_TYPE[r.t] }));
    }
    zone.appendChild(groupe);
  }

  function surSaisie() {
    const champ = document.getElementById('q');
    const q = champ.value.trim();
    document.getElementById('q-vider').hidden = !champ.value;
    const chercher = q.length >= 2;
    if (!chercher) typeChoisi = 'tous';
    document.getElementById('vins-accueil').hidden = chercher;
    document.getElementById('vins-resultats').hidden = !chercher;
    if (chercher) dessinerResultats(q);
  }

  /* Une recherche qui a servi (on a validé, ou ouvert un résultat) se garde. */
  function retenir() {
    const q = document.getElementById('q').value.trim();
    if (q.length < 2) return;
    Memoire.recherches.mettre(q);
    dessinerAccueil();
  }

  function brancher() {
    const champ = document.getElementById('q');
    champ.addEventListener('input', () => {
      if (minuterie) clearTimeout(minuterie);
      minuterie = setTimeout(surSaisie, 120);
    });
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { retenir(); champ.blur(); } });
    document.getElementById('q-vider').addEventListener('click', () => { champ.value = ''; surSaisie(); champ.focus(); });
    document.getElementById('vins-resultats').addEventListener('click', (e) => { if (e.target.closest('.fiche-ligne')) retenir(); });
    document.addEventListener('favoris-changes', rafraichirAccueil);
    document.addEventListener('fiche-fermee', rafraichirAccueil);
    dessinerAccueil();
  }

  racine.Vins = {
    brancher,
    focaliser() { const c = document.getElementById('q'); c.focus(); c.select(); },
  };

})(window);
