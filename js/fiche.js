'use strict';
/*
 * La fiche : une page qui s'ouvre par-dessus l'écran courant, pour une
 * appellation, un cépage, une région, un accord ou une fiche du guide.
 *
 * Chaque fiche ouverte ajoute une entrée à l'historique : le geste « retour »
 * du téléphone remonte de fiche en fiche, puis referme. « Fermer » referme
 * tout d'un coup. Les boutons qui mènent à un écran (« Voir sur la carte »,
 * un millésime, un accord) rangent la fiche sans l'oublier : « retour » la
 * rouvre.
 */
(function (racine) {

  const { element, bouton } = Outils;
  let ouverte = false;
  let profondeur = 0;
  let courante = null;
  let clicHorsFiche = false;     // le clic en cours vient-il d'ailleurs que de la fiche ?

  const zone = () => document.getElementById('fiche');
  const contenu = () => document.getElementById('fiche-contenu');

  /* ————— les morceaux communs ————— */

  function tete(t, f) {
    const barre = element('div', 'fiche-tete');
    const retour = bouton('fiche-fermer', profondeur > 1 ? '‹ Retour' : '‹ Fermer', () => racine.history.back());
    barre.appendChild(retour);
    barre.appendChild(element('span', 'espace'));
    const cle = t + ':' + f.id;
    const garder = bouton('bouton-etat' + (Memoire.favoris.a(cle) ? ' actif' : ''), Memoire.favoris.a(cle) ? '★ Gardée' : '☆ Garder', () => {
      const oui = Memoire.favoris.basculer(cle);
      garder.textContent = oui ? '★ Gardée' : '☆ Garder';
      garder.classList.toggle('actif', oui);
      garder.classList.remove('pop');
      void garder.offsetWidth;
      garder.classList.add('pop');
      document.dispatchEvent(new CustomEvent('favoris-changes'));
    });
    barre.appendChild(garder);
    if (profondeur > 1) {
      const tout = bouton('bouton-rond', '✕', fermer);
      tout.setAttribute('aria-label', 'Tout fermer');
      barre.appendChild(tout);
    }
    return barre;
  }

  function pastille(texte, classe, action) {
    const p = action ? bouton('pastille ' + (classe || ''), texte, action) : element('span', 'pastille ' + (classe || ''), texte);
    return p;
  }

  function enBref(lignes) {
    const dl = element('dl', 'en-bref');
    for (const [terme, valeur] of lignes) {
      if (!valeur || (valeur.childNodes && !valeur.childNodes.length)) continue;
      dl.appendChild(element('dt', null, terme));
      const dd = element('dd');
      if (typeof valeur === 'string') dd.textContent = valeur; else dd.appendChild(valeur);
      dl.appendChild(dd);
    }
    return dl;
  }

  function definition(texte) {
    const d = element('div', 'definition');
    d.appendChild(element('p', 'definition-texte')).appendChild(Rendu.fragment(texte));
    return d;
  }

  /* Un long texte : le début, puis « Lire la suite ». On replie dès qu'il
   * reste au moins deux paragraphes après les neuf cents premiers signes ; les
   * fiches courtes se lisent d'une traite. */
  function texteReplie(textes) {
    const tous = textes || [];
    let n = 0;
    let signes = 0;
    while (n < tous.length && (n === 0 || signes + tous[n].length <= 900)) { signes += tous[n].length; n += 1; }
    const bloc = Rendu.paragraphes(tous);
    if (tous.length - n < 2) return bloc;
    const caches = Array.from(bloc.children).slice(n);
    caches.forEach((p) => { p.hidden = true; });
    const suite = bouton('lien-discret lire-suite', 'Lire la suite (' + Outils.pluriel(caches.length, 'paragraphe', 'paragraphes') + ')', () => {
      caches.forEach((p) => { p.hidden = false; });
      suite.remove();
    });
    bloc.appendChild(suite);
    return bloc;
  }

  /* Les familles de couleur et les niveaux, pour filtrer les appellations
   * d'une région. */
  const GENRES = [
    ['rouge', 'Rouges', ['rouge']], ['rose', 'Rosés', ['rosé']], ['blanc', 'Blancs', ['blanc', 'vin jaune']],
    ['bulles', 'Effervescents', ['effervescent']],
    ['doux', 'Doux', ['moelleux', 'liquoreux', 'vin doux naturel', 'vin de paille', 'vin de liqueur']],
  ];
  const RANGS = [
    ['régionale', 'Régionales'], ['sous-régionale', 'Sous-régionales'], ['communale', 'Communales'],
    ['cru', 'Crus'], ['grand cru', 'Grands crus'], ['IGP', 'IGP'],
  ];

  function liensCepages(liste) {
    const frag = document.createDocumentFragment();
    liste.forEach(([id, principal], i) => {
      const c = Guide.get('c', id);
      if (!c) return;
      if (i) frag.appendChild(document.createTextNode(', '));
      const lien = Rendu.renvoi('c', id);
      if (principal) lien.classList.add('principal');
      frag.appendChild(lien);
    });
    return frag;
  }

  function puces(type, ids) {
    const zoneP = element('div', 'voisins');
    for (const id of ids) {
      const f = Guide.get(type, id);
      if (!f) continue;
      const b = bouton('voisin' + (type === 'a' ? ' region-' + f.r : (type === 'r' ? ' region-' + f.id : '')), f.nom.replace(/\s*\(.*\)$/, ''), () => ouvrir(type, id));
      zoneP.appendChild(b);
    }
    return zoneP;
  }

  function zonesMillesimes(regionId) {
    const zones = Guide.zonesDeRegion(regionId);
    if (!zones.length) return null;
    const bloc = element('section', 'bloc-fiche');
    bloc.appendChild(Rendu.titre('Les millésimes'));
    const z = element('div', 'voisins');
    for (const zoneM of zones) {
      z.appendChild(bouton('voisin', zoneM.nom, () => Millesimes.montrerZone(zoneM.id)));
    }
    bloc.appendChild(z);
    return bloc;
  }

  /* ————— une fiche par type ————— */

  function appellation(a, page) {
    const region = Guide.get('r', a.r);
    page.classList.add('region-' + a.r);
    const infos = element('div', 'fiche-infos');
    if (region) infos.appendChild(pastille(region.nom, 'pastille-region', () => ouvrir('r', region.id)));
    if (a.sous) infos.appendChild(pastille(a.sous));
    infos.appendChild(pastille(a.signe === 'IGP' ? 'IGP' : (Rendu.NIVEAUX[a.niv] || 'AOC'), 'pastille-niveau'));
    page.appendChild(infos);
    page.appendChild(element('h2', 'article-nom', a.nom));
    page.appendChild(Rendu.pastillesCouleur(a.coul, true));
    page.appendChild(definition(a.def));

    if (a.trace) {
      const voir = bouton('bouton-principal bouton-carte-fiche', 'Voir sur la carte', () => { App.aller('carte'); Carte.montrerAppellation(a.id); });
      page.appendChild(voir);
    }

    page.appendChild(enBref([
      ['Cépages', liensCepages(a.cep)],
      ['Au nez, en bouche', a.gout],
      ['Garde', a.garde],
      ['Service', a.serv],
      ['Surface', a.surf],
      ['Reconnue en', a.dep],
      ['À connaître', a.crus],
    ]));
    if (a.cep.some((c) => c[1])) page.appendChild(element('p', 'discret petit note-cepages', 'Soulignés d’un trait plein : les cépages principaux.'));

    page.appendChild(texteReplie(a.texte));

    const plats = Guide.platsDeApp(a.id);
    const table = element('section', 'bloc-fiche');
    table.appendChild(Rendu.titre('À table'));
    if (plats.length) {
      const classiques = plats.filter((x) => !x.audace).map((x) => x.p);
      const audaces = plats.filter((x) => x.audace).map((x) => x.p);
      if (classiques.length) table.appendChild(puces('p', classiques.map((p) => p.id)));
      if (audaces.length) {
        table.appendChild(element('p', 'discret petit', 'Plus inattendu :'));
        table.appendChild(puces('p', audaces.map((p) => p.id)));
      }
    }
    const styles = element('div', 'voisins');
    for (const s of a.sty) {
      const st = Guide.style(s);
      if (st) styles.appendChild(bouton('voisin style', 'Accords : ' + st[1].toLowerCase(), () => Accords.montrerStyle(s)));
    }
    table.appendChild(styles);
    page.appendChild(table);

    const mil = zonesMillesimes(a.r);
    if (mil) page.appendChild(mil);

    if (a.voir.length) {
      const voisins = element('section', 'bloc-fiche');
      voisins.appendChild(Rendu.titre('Voir aussi'));
      voisins.appendChild(puces('a', a.voir));
      page.appendChild(voisins);
    }
  }

  function cepage(c, page) {
    const infos = element('div', 'fiche-infos');
    const p = pastille(Rendu.BAIES[c.coul] || 'Cépage');
    p.prepend(Rendu.pastilleBaie(c.coul));
    infos.appendChild(p);
    page.appendChild(infos);
    page.appendChild(element('h2', 'article-nom', c.nom));
    if (c.alias) page.appendChild(element('p', 'article-role', 'Aussi appelé : ' + c.alias));
    page.appendChild(definition(c.def));
    page.appendChild(enBref([
      ['Arômes', c.aro],
      ['Origine', c.orig ? Rendu.fragment(c.orig) : ''],
      ['Surface', c.surf],
    ]));
    page.appendChild(texteReplie(c.texte));

    if (c.reg.length) {
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre('Ses régions'));
      b.appendChild(puces('r', c.reg));
      page.appendChild(b);
    }
    if (c.app.length) {
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre('Où il s’exprime le mieux'));
      b.appendChild(puces('a', c.app));
      page.appendChild(b);
    }
    const emplois = Guide.appsDeCepage(c.id);
    if (emplois.length) {
      const b = element('section', 'bloc-fiche');
      const principaux = emplois.filter((e) => e.principal).length;
      b.appendChild(Rendu.titre('Toutes les appellations qui l’emploient'));
      b.appendChild(element('p', 'discret petit', Outils.pluriel(emplois.length, 'appellation', 'appellations')
        + (principaux ? ', dont ' + principaux + ' comme cépage principal.' : '.')));
      const details = element('details', 'repli');
      details.appendChild(element('summary', null, 'Afficher la liste'));
      const tri = emplois.slice().sort((x, y) => (y.principal - x.principal) || x.a.r.localeCompare(y.a.r) || x.a.nom.localeCompare(y.a.nom, 'fr'));
      const groupe = element('div', 'groupe');
      for (const e of tri) groupe.appendChild(Rendu.ligne('a', e.a, { apercu: false, marque: e.principal ? 'principal' : undefined }));
      details.appendChild(groupe);
      b.appendChild(details);
      page.appendChild(b);
    }
    if (c.voir.length) {
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre('Cépages voisins'));
      b.appendChild(puces('c', c.voir));
      page.appendChild(b);
    }
  }

  function region(r, page) {
    page.classList.add('region-' + r.id);
    const apps = Guide.appsDeRegion(r.id);
    const infos = element('div', 'fiche-infos');
    infos.appendChild(pastille('Région viticole', 'pastille-region'));
    infos.appendChild(pastille(Outils.pluriel(apps.length, 'appellation', 'appellations')));
    page.appendChild(infos);
    page.appendChild(element('h2', 'article-nom', r.nom));
    page.appendChild(definition(r.def));
    page.appendChild(bouton('bouton-principal bouton-carte-fiche', 'Voir sur la carte', () => { App.aller('carte'); Carte.montrerRegion(r.id); }));

    /* Le sommaire reste sous la barre de la fiche : d'un toucher, la
     * présentation, un secteur du vignoble, les millésimes. */
    const sommaire = element('nav', 'filtres sommaire');
    sommaire.setAttribute('aria-label', 'Dans cette fiche');
    page.appendChild(sommaire);
    const vers = (cible) => () => {
      if (cible) cible.scrollIntoView({ block: 'start', behavior: 'smooth' });
      else zone().scrollTo({ top: 0, behavior: 'smooth' });
    };

    page.appendChild(enBref([
      ['En chiffres', r.chiffres],
      ['Climat', r.climat ? Rendu.fragment(r.climat) : ''],
      ['Sols', r.sols ? Rendu.fragment(r.sols) : ''],
      ['Cépages', liensCepages(r.cep.map((c) => [c]))],
    ]));
    page.appendChild(texteReplie(r.texte));

    /* Les appellations : filtrées par couleur et par niveau, rangées par
     * secteur. */
    const bloc = element('section', 'bloc-fiche');
    bloc.appendChild(element('h3', 'titre-sous titre-appellations', 'Les appellations'));
    const filtresGenre = element('div', 'filtres');
    filtresGenre.setAttribute('role', 'group');
    filtresGenre.setAttribute('aria-label', 'Filtrer par couleur');
    const filtresRang = element('div', 'filtres');
    filtresRang.setAttribute('role', 'group');
    filtresRang.setAttribute('aria-label', 'Filtrer par niveau');
    const compte = element('p', 'discret petit compte');
    const listes = element('div');
    bloc.appendChild(filtresGenre);
    bloc.appendChild(filtresRang);
    bloc.appendChild(compte);
    bloc.appendChild(listes);
    page.appendChild(bloc);

    const mil = zonesMillesimes(r.id);
    if (mil) page.appendChild(mil);

    const ordre = RANGS.map((x) => x[0]);
    const rang = (a) => (a.signe === 'IGP' ? 'IGP' : a.niv);
    const duGenre = (a, g) => g === 'tous' || GENRES.find((x) => x[0] === g)[2].some((c) => a.coul.includes(c));
    const duRang = (a, n) => n === 'tous' || rang(a) === n;
    const secteurs = r.sous.map((x) => x[0]);
    for (const a of apps) if (!secteurs.includes(a.sous)) secteurs.push(a.sous);
    const definitions = new Map(r.sous);
    let genre = 'tous';
    let niveau = 'tous';

    const lister = () => {
      /* chaque rangée de filtres compte ce que l'autre laisse passer */
      Rendu.filtres(filtresGenre, [['tous', 'Toutes', apps.filter((a) => duRang(a, niveau)).length]].concat(
        GENRES.filter((g) => apps.some((a) => duGenre(a, g[0]))).map((g) => [g[0], g[1], apps.filter((a) => duGenre(a, g[0]) && duRang(a, niveau)).length])),
      genre, (v) => { genre = v; lister(); });
      const rangs = RANGS.filter((x) => apps.some((a) => rang(a) === x[0]));
      filtresRang.hidden = rangs.length < 2;
      Rendu.filtres(filtresRang, [['tous', 'Tous les niveaux']].concat(
        rangs.map((x) => [x[0], x[1], apps.filter((a) => rang(a) === x[0] && duGenre(a, genre)).length])),
      niveau, (v) => { niveau = v; lister(); });

      const retenues = apps.filter((a) => duGenre(a, genre) && duRang(a, niveau));
      compte.textContent = retenues.length === apps.length
        ? Outils.pluriel(apps.length, 'appellation', 'appellations')
        : Outils.pluriel(retenues.length, 'appellation', 'appellations') + ' sur ' + apps.length;
      listes.textContent = '';
      sommaire.textContent = '';
      sommaire.appendChild(bouton('filtre', 'Présentation', vers(null)));
      const titres = [];
      for (const nom of secteurs) {
        const dans = retenues.filter((a) => a.sous === nom).sort((x, y) => (ordre.indexOf(rang(x)) - ordre.indexOf(rang(y))) || x.nom.localeCompare(y.nom, 'fr'));
        if (!dans.length) continue;
        const b = element('section', 'secteur');
        b.appendChild(element('h4', 'titre-secteur', nom || 'Appellations'));
        const def = definitions.get(nom);
        if (def) b.appendChild(element('p', 'discret def-sous')).appendChild(Rendu.fragment(def));
        const groupe = element('div', 'groupe');
        for (const a of dans) groupe.appendChild(Rendu.ligne('a', a, { sous: Rendu.NIVEAUX[a.niv] || '' }));
        b.appendChild(groupe);
        listes.appendChild(b);
        titres.push([nom || 'Appellations', dans.length, b]);
      }
      if (!retenues.length) listes.appendChild(element('p', 'rien rien-titre', 'Aucune appellation ne répond à ces deux filtres.'));
      if (titres.length > 1) {
        for (const [nom, n, cible] of titres) {
          const puce = bouton('filtre', null, vers(cible));
          puce.appendChild(element('span', null, nom));
          puce.appendChild(element('span', 'nombre-filtre', String(n)));
          sommaire.appendChild(puce);
        }
      } else {
        sommaire.appendChild(bouton('filtre', 'Appellations', vers(bloc)));
      }
      if (mil) sommaire.appendChild(bouton('filtre', 'Millésimes', vers(mil)));
    };
    lister();
  }

  function plat(p, page) {
    const infos = element('div', 'fiche-infos');
    infos.appendChild(pastille((Guide.famille(p.fam) || [])[1] || 'Accord'));
    page.appendChild(infos);
    page.appendChild(element('h2', 'article-nom', p.nom));
    page.appendChild(definition(p.conseil));
    if (p.sty.length) {
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre('Quel genre de vin ?'));
      for (const s of p.sty) {
        const st = Guide.style(s);
        if (!st) continue;
        const ligne = bouton('style-ligne', null, () => Accords.montrerStyle(s));
        ligne.appendChild(element('span', 'style-nom', st[1]));
        ligne.appendChild(element('span', 'apercu', st[2]));
        b.appendChild(ligne);
      }
      page.appendChild(b);
    }
    const vins = (ids, titre) => {
      const liste = ids.map((id) => Guide.get('a', id)).filter(Boolean);
      if (!liste.length) return;
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre(titre));
      const groupe = element('div', 'groupe');
      for (const a of liste) groupe.appendChild(Rendu.ligne('a', a, { apercu: false }));
      b.appendChild(groupe);
      page.appendChild(b);
    };
    vins(p.vins, 'Les vins qui vont bien');
    vins(p.aud, 'Pour sortir des sentiers battus');
  }

  function guide(g, page) {
    const rub = Guide.donnees.rubriques.find((r) => r[0] === g.rub);
    const infos = element('div', 'fiche-infos');
    infos.appendChild(pastille(rub ? rub[1] : 'Guide'));
    page.appendChild(infos);
    page.appendChild(element('h2', 'article-nom', g.nom));
    if (g.def) page.appendChild(definition(g.def));
    page.appendChild(Rendu.paragraphes(g.texte));
    for (const [titre, items] of g.listes || []) {
      const b = element('section', 'bloc-fiche');
      b.appendChild(Rendu.titre(titre));
      const ul = element('ul', 'liste-guide');
      for (const it of items) ul.appendChild(element('li', null, it));
      b.appendChild(ul);
      page.appendChild(b);
    }
  }

  const DESSINS = { a: appellation, c: cepage, r: region, p: plat, g: guide };

  function dessiner(t, id) {
    const f = Guide.get(t, id);
    const c = contenu();
    c.textContent = '';
    c.className = 'type-' + t;
    if (!f) { c.appendChild(element('p', null, 'Fiche introuvable.')); return; }
    courante = { t, id };
    c.appendChild(tete(t, f));
    DESSINS[t](f, c);
    if (t === 'a' || t === 'c' || t === 'r') {
      c.appendChild(element('p', 'sante', 'L’abus d’alcool est dangereux pour la santé. À consommer avec modération.'));
    }
    Memoire.lus.ajouter(t + ':' + id);
    Memoire.recents.mettre(t + ':' + id);
    zone().scrollTop = 0;
    c.classList.remove('change');
    void c.offsetWidth;
    c.classList.add('change');
  }

  function ouvrir(t, id) {
    if (!Guide.get(t, id)) return;
    /* Sur un grand écran la fiche est un volet, la liste reste à côté : y
     * choisir une autre ligne remplace la fiche au lieu d'en empiler une. Un
     * renvoi suivi dans la fiche elle-même, lui, s'empile toujours. */
    if (ouverte && clicHorsFiche) {
      try { racine.history.replaceState({ fiche: { t, id }, n: profondeur, vue: App.vue }, ''); } catch (e) { /* rien */ }
      dessiner(t, id);
      return;
    }
    profondeur += 1;
    try { racine.history.pushState({ fiche: { t, id }, n: profondeur, vue: App.vue }, ''); } catch (e) { /* rien */ }
    montrerZone();
    dessiner(t, id);
  }

  function montrerZone() {
    if (ouverte) return;
    ouverte = true;
    zone().hidden = false;
    zone().classList.add('entree');
    document.body.classList.add('fiche-ouverte');
  }

  /* « Retour » du téléphone : l'historique a déjà reculé. La fiche peut avoir
   * été rangée entre-temps (« Voir sur la carte ») : on la rouvre. */
  function revenirA(etat) {
    profondeur = etat.n || 1;
    montrerZone();
    dessiner(etat.fiche.t, etat.fiche.id);
  }

  function fermerSansHistorique() {
    ouverte = false;
    profondeur = 0;
    courante = null;
    zone().hidden = true;
    zone().classList.remove('entree');
    document.body.classList.remove('fiche-ouverte');
    document.dispatchEvent(new CustomEvent('fiche-fermee'));
  }

  function fermer() {
    if (!ouverte) return;
    const n = profondeur;
    fermerSansHistorique();
    Outils.reculer(n);
  }

  racine.Fiche = {
    ouvrir, fermer, fermerSansHistorique, revenirA,
    /* Quitter la fiche pour un écran en la laissant dans l'historique. */
    ranger: fermerSansHistorique,
    get ouverte() { return ouverte; },
    get courante() { return courante; },
    brancher() {
      /* noté à la descente du clic, avant que le bouton n'agisse ; oublié aussitôt après */
      document.addEventListener('click', (e) => {
        clicHorsFiche = !zone().contains(e.target);
        setTimeout(() => { clicHorsFiche = false; }, 0);
      }, true);
    },
  };

})(window);
