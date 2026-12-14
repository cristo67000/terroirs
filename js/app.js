'use strict';
/*
 * Le chef d'orchestre : les réglages, les onglets, l'historique.
 *
 * Six onglets (Vins, Cépages, Carte, Accords, Millésimes, Album), deux écrans
 * ouverts depuis l'en-tête (Guide, Réglages) et une fiche qui s'ouvre
 * par-dessus. Tout déplacement passe par `aller`, qui tient l'historique.
 */
(function (racine) {

  let reglages = Memoire.reglages();
  let vue = 'vins';
  const VUES = ['vins', 'cepages', 'carte', 'accords', 'millesimes', 'album', 'guide', 'reglages'];
  const ANNEXES = ['guide', 'reglages'];   // ouverts depuis l'en-tête, par-dessus l'onglet
  const TAILLES = [14.5, 16, 18, 20.5];
  const defilement = {};

  /* La carte et l'album pèsent lourd et ne servent qu'à leur onglet : leur
   * script ne vient qu'à la première demande. D'ici là, une façade tient leur
   * place sous le même nom : elle fait venir le script, puis passe l'appel au
   * module, qui la remplace en s'installant. Le reste de l'application les
   * appelle donc comme s'ils étaient là.
   * ⚠ `build/essais_statiques.mjs` lit ces adresses pour la liste de sw.js. */
  const TARDIFS = { Carte: 'js/carte.js', Etiquettes: 'js/etiquettes.js' };
  const venues = {};

  function faireVenir(nom) {
    if (!venues[nom]) {
      venues[nom] = new Promise((resoudre, rejeter) => {
        const script = document.createElement('script');
        script.src = TARDIFS[nom];
        script.onload = () => { racine[nom].brancher(); resoudre(racine[nom]); };
        script.onerror = () => {
          script.remove();
          delete venues[nom];   // on pourra réessayer
          rejeter(new Error(TARDIFS[nom]));
        };
        document.head.appendChild(script);
      });
    }
    return venues[nom];
  }

  function facade(nom, methodes, reste) {
    const f = Object.assign({ brancher() { /* le module se branche à son arrivée */ } }, reste);
    for (const m of methodes) {
      f[m] = (...arguments_) => faireVenir(nom).then(
        (module) => module[m](...arguments_),
        () => Outils.annoncer('Cet écran n’a pas pu se charger. Vérifiez la connexion, puis réessayez.'));
    }
    racine[nom] = f;
  }

  facade('Carte', ['montrer', 'montrerAppellation', 'montrerRegion'],
    { etat: { pret: false, zoom: 0, selection: null, dessin: 0, regions: [], fines: [] } });
  facade('Etiquettes', ['montrer', 'surRetour']);

  function appliquerReglages() {
    const html = document.documentElement;
    if (reglages.theme === 'clair' || reglages.theme === 'sombre') html.setAttribute('data-theme', reglages.theme);
    else html.removeAttribute('data-theme');
    html.setAttribute('data-police', reglages.police === 'sans' ? 'sans' : 'serif');
    html.style.fontSize = (TAILLES[reglages.taille] || 16) + 'px';
    document.dispatchEvent(new CustomEvent('reglages-changes'));
  }

  function ecrireReglage(cle, valeur) {
    reglages = Memoire.ecrireReglage(cle, valeur);
    return valeur;
  }

  function rechargerReglages() {
    reglages = Memoire.reglages();
    appliquerReglages();
  }

  /* Montre un écran, sans toucher à l'historique. `retour` : on y revient,
   * et l'on retrouve la page où on l'avait laissée. */
  function afficher(nom, options) {
    const o = options || {};
    if (vue !== nom) defilement[vue] = racine.scrollY;
    vue = nom;
    for (const v of VUES) document.getElementById('vue-' + v).hidden = v !== nom;
    for (const b of document.querySelectorAll('#onglets button, #barre button[data-vue]')) {
      if (b.getAttribute('data-vue') === nom) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    document.body.setAttribute('data-vue', nom);
    if (nom === 'cepages') Cepages.montrer();
    if (nom === 'carte') Carte.montrer();
    if (nom === 'accords') Accords.montrer();
    if (nom === 'millesimes') Millesimes.montrer();
    if (nom === 'album') Etiquettes.montrer();
    if (nom === 'guide') GuideVue.montrer();
    if (nom === 'reglages') Reglages.dessiner();
    racine.scrollTo(0, o.retour ? (defilement[nom] || 0) : 0);
    document.dispatchEvent(new CustomEvent('vue-changee'));
  }

  function etat() { try { return racine.history.state || {}; } catch (e) { return {}; } }
  function noter(methode, s) { try { racine.history[methode](s, ''); } catch (e) { /* rien */ } }

  /* Change d'écran, et tient l'historique pour que le geste « retour » du
   * téléphone ne sorte jamais de l'application par surprise.
   *
   * « Vins » est le point de départ : il n'a pas d'entrée à lui. Un autre
   * onglet en ajoute une seule, que l'onglet suivant remplace : « retour »
   * ramène donc à « Vins », puis quitte. Le Guide et les Réglages s'ouvrent
   * par-dessus l'onglet courant, et « retour » y ramène. Quitter une fiche
   * pour un écran (« Voir sur la carte ») laisse la fiche dans l'historique :
   * « retour » la rouvre.
   *
   * Chaque entrée dit l'écran qu'elle montre (`vue`) et, s'il y a lieu, ce
   * qu'elle recouvre (`dessus` : un écran, « fiche » ou « album* »). */
  function aller(nom) {
    if (!VUES.includes(nom)) return;
    const s = etat();
    const nue = !!s.vue && !s.fiche && !s.album;
    if (Fiche.ouverte) {
      Fiche.ranger();
      noter('pushState', { vue: nom, dessus: 'fiche' });
    } else if (nom === vue) {
      /* déjà là : on redessine seulement */
    } else if (nue && (s.dessus || 'vins') === nom) {
      afficher(nom, { retour: true });
      Outils.reculer(1);
      return;
    } else if (ANNEXES.includes(nom) && !ANNEXES.includes(vue)) {
      noter('pushState', { vue: nom, dessus: s.album ? 'album*' : vue });
    } else if (!s.vue && !s.fiche && !s.album) {
      noter('pushState', { vue: nom });
    } else if (s.album) {
      noter('replaceState', { vue: nom, dessus: 'album*' });
    } else {
      noter('replaceState', { vue: nom, dessus: s.dessus });
    }
    afficher(nom);
  }

  function surRetour(e) {
    /* Un recul que nous avons nous-mêmes provoqué, l'écran étant déjà fermé :
     * rien à défaire (voir Outils.reculer). */
    if (racine.reculsAttendus > 0) { racine.reculsAttendus -= 1; return; }
    const s = e.state || {};
    const cible = VUES.includes(s.vue) ? s.vue : 'vins';
    if (cible !== vue) afficher(cible, { retour: true });
    if (s.fiche) Fiche.revenirA(s);
    else if (Fiche.ouverte) Fiche.fermerSansHistorique();
    if (cible === 'album' && !s.fiche) Etiquettes.surRetour(s);
  }

  /* Sur un ordinateur : « / » ou Ctrl+K pour chercher, Échap pour refermer. */
  function surTouche(e) {
    if (e.defaultPrevented || e.altKey) return;
    if (e.key === 'Escape') {
      if (Fiche.ouverte) { e.preventDefault(); Fiche.fermer(); }
      return;
    }
    const chercher = ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')
      || (e.key === '/' && !e.ctrlKey && !e.metaKey && !Outils.saisieEnCours(e));
    if (!chercher) return;
    e.preventDefault();
    chercher();
  }

  /* La recherche, d'où que l'on soit : l'onglet « Vins », le champ sous les doigts. */
  function chercher() {
    /* sur un grand écran la fiche n'occupe qu'un volet : le champ reste visible */
    const volet = racine.matchMedia && racine.matchMedia('(min-width: 64rem)').matches;
    if (vue !== 'vins' || (Fiche.ouverte && !volet)) aller('vins');
    racine.scrollTo(0, 0);
    Vins.focaliser();
  }

  function brancher(donnees) {
    appliquerReglages();

    Fiche.brancher();
    Vins.brancher();
    Cepages.brancher();
    Accords.brancher();
    Millesimes.brancher();
    GuideVue.brancher();
    Reglages.brancher({ manifeste: donnees.manifeste });

    for (const b of document.querySelectorAll('#onglets button, #barre button[data-vue]')) {
      b.addEventListener('click', () => {
        const nom = b.getAttribute('data-vue');
        if (nom !== vue) aller(nom);
        else if (ANNEXES.includes(nom) && !Fiche.ouverte) racine.history.back();
        else racine.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    document.getElementById('b-retour').addEventListener('click', () => racine.history.back());
    document.getElementById('b-chercher').addEventListener('click', chercher);
    racine.addEventListener('popstate', surRetour);
    document.addEventListener('keydown', surTouche);
    document.body.setAttribute('data-vue', vue);

    // « ?fiche=a:pauillac » ouvre directement la fiche ; « ?vue=carte » l'onglet
    const parametres = new URLSearchParams(racine.location.search);
    const demande = parametres.get('fiche');
    const vueDemandee = parametres.get('vue');
    try { racine.history.replaceState(null, '', racine.location.pathname + (parametres.has('sans-sw') ? '?sans-sw' : '')); } catch (e) { /* rien */ }
    if (vueDemandee && VUES.includes(vueDemandee)) aller(vueDemandee);
    if (demande && demande.includes(':')) {
      const [t, id] = demande.split(':');
      if (Guide.get(t, id)) Fiche.ouvrir(t, id);
    }
  }

  racine.App = {
    brancher, aller, chercher, appliquerReglages, ecrireReglage, rechargerReglages,
    get reglages() { return reglages; },
    get vue() { return vue; },
  };

})(window);
