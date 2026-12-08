'use strict';
/*
 * L'onglet « Cépages » : la liste, filtrée par couleur de baie ou par nom.
 *
 * Le champ et les filtres restent en haut de l'écran pendant que la liste
 * défile ; sur le bord droit, un index des initiales : on y pose le doigt, on
 * le fait glisser, la liste suit.
 */
(function (racine) {

  const { element, bouton, normaliser } = Outils;
  let couleur = 'tous';
  let requete = '';
  let pret = false;

  function dessinerListe() {
    const tous = Guide.donnees.cepages;
    const zone = document.getElementById('cepages-liste');
    const index = document.getElementById('cepages-index');
    zone.textContent = '';
    index.textContent = '';
    const q = normaliser(requete);
    const liste = tous.filter((c) => (couleur === 'tous' || c.coul === couleur || (couleur === 'gris' && c.coul === 'rose'))
      && (!q || normaliser(c.nom).includes(q) || normaliser(c.alias || '').includes(q)));
    if (!liste.length) {
      const rien = element('div', 'rien');
      rien.appendChild(element('p', 'rien-titre', 'Aucun cépage ne correspond.'));
      rien.appendChild(element('p', 'discret', 'Essayez un autre nom, ou une autre couleur de baie.'));
      zone.appendChild(rien);
      return;
    }
    let lettre = '';
    let groupe = null;
    for (const c of liste) {
      const l = normaliser(c.nom).charAt(0).toUpperCase();
      if (l !== lettre) {
        lettre = l;
        const titre = element('h3', 'lettre', l);
        titre.id = 'cepages-' + l;
        zone.appendChild(titre);
        groupe = zone.appendChild(element('div', 'groupe'));
        const b = bouton(null, l);
        b.setAttribute('data-lettre', l);
        b.setAttribute('aria-label', 'Aller à la lettre ' + l);
        index.appendChild(b);
      }
      const emplois = Guide.appsDeCepage(c.id).length;
      groupe.appendChild(Rendu.ligne('c', c, {
        requete: q ? requete : undefined,
        marque: emplois ? Outils.pluriel(emplois, 'appellation', 'appellations') : undefined,
      }));
    }
    /* une poignée de noms : l'index n'apporte plus rien */
    index.hidden = liste.length < 12;
  }

  function dessiner() {
    const tous = Guide.donnees.cepages;
    const compte = (c) => tous.filter((x) => x.coul === c).length;
    Rendu.filtres(document.getElementById('cepages-filtres'), [
      ['tous', 'Tous', tous.length], ['noir', 'Noirs', compte('noir')], ['blanc', 'Blancs', compte('blanc')],
      ['gris', 'Gris et roses', compte('gris') + compte('rose')],
    ], couleur, (v) => { couleur = v; dessiner(); Outils.remonter(document.getElementById('cepages-liste')); });
    dessinerListe();
  }

  /* L'index : un toucher ou un glissement mène à la lettre sous le doigt. */
  function brancherIndex() {
    const index = document.getElementById('cepages-index');
    let derniere = '';
    const viser = (e) => {
      const sous = document.elementFromPoint(e.clientX, e.clientY);
      const l = sous && sous.getAttribute ? sous.getAttribute('data-lettre') : null;
      if (!l || l === derniere) return;
      derniere = l;
      const titre = document.getElementById('cepages-' + l);
      if (titre) titre.scrollIntoView({ block: 'start' });
    };
    index.addEventListener('pointerdown', (e) => { derniere = ''; index.setPointerCapture(e.pointerId); viser(e); });
    index.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') viser(e); });
    /* au clavier : le bouton de la lettre */
    index.addEventListener('click', (e) => {
      const l = e.target.getAttribute && e.target.getAttribute('data-lettre');
      const titre = l && document.getElementById('cepages-' + l);
      if (titre) titre.scrollIntoView({ block: 'start' });
    });
  }

  racine.Cepages = {
    brancher() {
      const champ = document.getElementById('cepages-q');
      champ.addEventListener('input', () => { requete = champ.value.trim(); dessinerListe(); Outils.remonter(document.getElementById('cepages-liste')); });
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') champ.blur(); });
      brancherIndex();
      document.addEventListener('favoris-changes', () => { if (pret) dessiner(); });
    },
    montrer() { pret = true; dessiner(); },
  };

})(window);
