# -*- coding: utf-8 -*-
"""
Étape 3 de la carte : l'eau. À lancer après l'étape 2, dont elle complète les fichiers.

    python -I -X utf8 build/carte/etape3_eaux.py

Entrées (build/.sources-carte/) : la BD Carthage 2017 du Sandre (Licence Ouverte),
    carthage-cours/CoursEau_FXX.shp             les cours d'eau, classés de 1 (les plus longs) à 7
    carthage-surfaces/EltHydroSurface_FXX.shp   les surfaces en eau : estuaires, fleuves larges, lacs
et Natural Earth 10 m pour les fleuves hors de France.

Elle récrit, dans data/carte/ :
  fond.json          « eaux »    : estuaires, fleuves larges et grands lacs (surfaces, à 15 m près),
                                   dessinés à toutes les échelles par-dessus la terre ;
                     « fleuves » : les grands cours d'eau de France (plus de 80 km), allégés pour
                                   la vue d'ensemble, et ceux des pays voisins (Natural Earth)
  <région>-fin.json  « cours »   : les cours d'eau des classes 1 à 4 au voisinage des vignes,
                                   à 20 m près, que la carte trace quand on s'approche

Les contours administratifs (départements) englobent les estuaires : sans les surfaces en
eau, la Gironde serait dessinée comme de la terre.
"""
import json, math, os, re, sys
import shapefile
from shapely.geometry import shape, box, LineString, MultiLineString, MultiPolygon, Polygon
from shapely.ops import unary_union, transform, linemerge
from shapely.strtree import STRtree

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import etape2_tracer as E  # noqa: E402

SOURCES, SORTIE = E.SOURCES, E.SORTIE

# Ce qui n'est pas une rivière : on ne le nomme pas sur la vue d'ensemble.
ARTIFICIEL = re.compile(r'^(canal|aqueduc|bras|chenal|courant|rigole|d[ée]rivation|foss[ée]|ancien|contre|ecluse|écluse)\b', re.I)
SOUTERRAIN = re.compile(r'^aqueduc\b', re.I)


def lignes(g):
    if g.is_empty:
        return []
    if g.geom_type == 'LineString':
        return [g]
    return [l for l in getattr(g, 'geoms', []) if l.geom_type == 'LineString' and not l.is_empty]


def plat(forme):
    """Une forme du shapefile (avec altitude) → géométrie à deux dimensions."""
    geo = forme.__geo_interface__
    def sans_z(c):
        if isinstance(c[0], (int, float)):
            return (c[0], c[1])
        return [sans_z(x) for x in c]
    return shape({'type': geo['type'], 'coordinates': sans_z(geo['coordinates'])})


def souder(g):
    """Réunit bout à bout les tronçons d'un même cours d'eau."""
    return linemerge(g) if g.geom_type == 'MultiLineString' else g


def beau_nom(nom):
    """« la Vienne », « Le cher », « Fleuve la loire » → « La Vienne », « Le Cher », « La Loire »."""
    nom = re.sub(r'^(fleuve|rivi[eè]re)\s+', '', nom.strip(), flags=re.I)
    nom = nom[:1].upper() + nom[1:]
    m = re.match(r"^(La |Le |Les |L')(.)(.*)$", nom)
    return m.group(1) + m.group(2).upper() + m.group(3) if m else nom


def lire_cours():
    """Les cours d'eau, réunis par entité : {code: {nom, classe, geoms, km}}."""
    r = shapefile.Reader(os.path.join(SOURCES, 'carthage-cours', 'CoursEau_FXX'), encoding='utf-8', encodingErrors='replace')
    entites = {}
    for sr in r.iterShapeRecords():
        d = sr.record.as_dict()
        classe = int(d['Classe'] or 9)
        nom = beau_nom(d['NomEntiteH'] or '')
        if classe > 4 or SOUTERRAIN.match(nom):
            continue
        g = plat(sr.shape)
        if g.is_empty:
            continue
        cle = d['CdEntiteHy'] or ('?' + str(d['gid']))
        e = entites.setdefault(cle, {'nom': nom, 'classe': classe, 'geoms': [], 'km': 0.0})
        e['geoms'].append(g)
        e['km'] += g.length / 1000
        e['classe'] = min(e['classe'], classe)
    return entites


def lire_surfaces(france):
    """Les surfaces qui comptent sur une carte des vignobles, réunies (Lambert-93)."""
    r = shapefile.Reader(os.path.join(SOURCES, 'carthage-surfaces', 'EltHydroSurface_FXX'), encoding='utf-8', encodingErrors='replace')
    gardees = []
    for sr in r.iterShapeRecords():
        d = sr.record.as_dict()
        sorte, nature = d['Type'], d['Nature']
        if sorte in ("Cours d'eau", "Nappe d'eau", "Ecoulement d'eau"):
            g = E.propre(plat(sr.shape))
        elif sorte == "Plan d'eau, bassin, réservoir" and nature == 'Eau douce permanente':
            g = E.propre(plat(sr.shape))
            if g.area < 1e6:           # les lacs de plus d'un kilomètre carré
                continue
        elif sorte == 'Pleine mer':
            # la mer n'a besoin d'être peinte que là où les contours administratifs la recouvrent
            g = E.propre(plat(sr.shape))
            if not g.intersects(france):
                continue
            g = E.propre(g.intersection(france))
            if g.area < 2e5:
                continue
        else:
            continue
        if not g.is_empty:
            gardees.append(g)
    tout = E.propre(unary_union(gardees))
    tout = E.propre(tout.buffer(6, resolution=2, join_style=2).buffer(-6, resolution=2, join_style=2))   # soude les tronçons d'un même fleuve
    morceaux = []
    for p in E.polygones(tout):
        if p.area < 4e4:
            continue
        trous = [t for t in p.interiors if Polygon(t).area >= 2e4]     # les îles de plus de deux hectares
        morceaux.append(Polygon(p.exterior, trous))
    return E.propre(E.propre(MultiPolygon(morceaux)).simplify(15))


def france_l93():
    deps = json.load(open(os.path.join(SOURCES, 'departements.geojson'), encoding='utf-8'))
    formes = []
    for f in deps['features']:
        code = f['properties']['code']
        if len(code) > 2 and not code.startswith('2'):
            continue
        formes.append(E.propre(shape(f['geometry'])))
    wgs = E.propre(unary_union(formes))
    return wgs, E.propre(transform(E.vers_l93, wgs))


def coder_lignes_l93(g, tolerance, echelle):
    sortie = []
    for l in lignes(g.simplify(tolerance)):
        l = transform(E.vers_wgs, l)
        code = E.coder_anneau(l.coords, echelle)
        if len(code) >= 4:
            sortie.append(code)
    return sortie


def fleuves_du_fond(entites, france_wgs):
    """La vue d'ensemble : les rivières de plus de 80 km, et les fleuves étrangers."""
    sortie = []
    for e in entites.values():
        if not e['nom'] or ARTIFICIEL.match(e['nom']) or e['km'] < 80:
            continue
        rang = 5 if e['km'] >= 350 else (8 if e['km'] >= 200 else 10)
        g = souder(unary_union(e['geoms']))
        l = coder_lignes_l93(g, 150, 10000)
        if l:
            sortie.append({'nom': e['nom'], 'rang': rang, 'l': l})
    # hors de France : Natural Earth, comme à l'étape 2, moins ce que la France couvre déjà
    cadre = box(*E.CADRE)
    dedans = france_wgs.buffer(0.02)
    etrangers = {}
    for nom_fichier in ('ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe'):
        r = shapefile.Reader(os.path.join(SOURCES, 'ne', nom_fichier), encoding='utf-8')
        for sr in r.iterShapeRecords():
            b = sr.shape.bbox
            if b[2] < E.CADRE[0] or b[0] > E.CADRE[2] or b[3] < E.CADRE[1] or b[1] > E.CADRE[3]:
                continue
            d = sr.record.as_dict()
            g = shape(sr.shape.__geo_interface__).intersection(cadre)
            if g.is_empty:
                continue
            g = g.difference(dedans)
            if g.is_empty:
                continue
            nom = (d.get('name_fr') or d.get('name') or '').strip()
            rang = int(d.get('scalerank') or 12)
            cle = (nom, rang <= 9)
            etrangers.setdefault(cle, {'nom': nom, 'rang': rang, 'l': []})
            etrangers[cle]['rang'] = min(etrangers[cle]['rang'], rang)
            etrangers[cle]['l'] += E.lignes_codees(g.simplify(0.002))
    sortie += [f for f in etrangers.values() if f['l']]
    sortie.sort(key=lambda f: f['rang'])
    return sortie


def decoder(polygones, diviseur):
    """Les polygones codés d'un fichier de carte → géométrie Lambert-93."""
    formes = []
    for polygone in polygones:
        anneaux = []
        for anneau in polygone:
            x = y = 0
            pts = []
            for i in range(0, len(anneau), 2):
                x += anneau[i]
                y += anneau[i + 1]
                pts.append((x / diviseur, y / diviseur))
            if len(pts) >= 3:
                anneaux.append(pts)
        if anneaux:
            formes.append(Polygon(anneaux[0], anneaux[1:]))
    return transform(E.vers_l93, E.propre(unary_union([E.propre(f) for f in formes])))


def zone_de(reg, fond):
    """Le voisinage des vignes d'une région : son emprise, élargie de quatre
    kilomètres, et les abords de ses petites appellations isolées."""
    parts = [decoder(fond['regions'][reg]['g'], 10000).buffer(4000, resolution=2)]
    carte = json.load(open(os.path.join(SORTIE, reg + '.json'), encoding='utf-8'))
    for a in carte['appellations']:
        if a['ha'] < 3000:
            parts.append(transform(E.vers_l93, box(*a['b'])).buffer(2000, resolution=2))
    return E.propre(unary_union(parts)).simplify(200)


def main():
    france_wgs, france = france_l93()
    fond = json.load(open(os.path.join(SORTIE, 'fond.json'), encoding='utf-8'))

    eaux = lire_surfaces(france)
    fond['eaux'] = E.coder_polygones(eaux)
    print('surfaces en eau :', round(eaux.area / 1e6), 'km²,', len(E.polygones(eaux)), 'polygones,',
          round(len(json.dumps(fond['eaux'], separators=(',', ':'))) / 1024), 'Ko', flush=True)

    entites = lire_cours()
    fond['fleuves'] = fleuves_du_fond(entites, france_wgs)
    print('vue d\'ensemble :', len(fond['fleuves']), 'cours d\'eau,',
          round(len(json.dumps(fond['fleuves'], separators=(',', ':'))) / 1024), 'Ko', flush=True)

    liste = [e for e in entites.values()]
    reunions = [unary_union(e['geoms']) for e in liste]
    arbre = STRtree(reunions)
    for reg in sorted(fond['regions']):
        chemin = os.path.join(SORTIE, reg + '-fin.json')
        fin = json.load(open(chemin, encoding='utf-8'))
        zone = zone_de(reg, fond)
        cours = []
        for i in arbre.query(zone, predicate='intersects'):
            e = liste[i]
            g = reunions[i].intersection(zone)
            if g.is_empty:
                continue
            g = souder(g)
            l = coder_lignes_l93(g, 20, 100000)
            if l:
                cours.append({'nom': '' if ARTIFICIEL.match(e['nom'] or '') and e['classe'] > 2 else e['nom'], 'c': e['classe'], 'l': l})
        cours.sort(key=lambda c: c['c'])
        fin['cours'] = cours
        json.dump(fin, open(chemin, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print('→', reg, len(cours), 'cours d\'eau,', round(len(json.dumps(cours, separators=(',', ':'))) / 1024), 'Ko ; fichier fin',
              round(os.path.getsize(chemin) / 1024), 'Ko', flush=True)

    chemin = os.path.join(SORTIE, 'fond.json')
    json.dump(fond, open(chemin, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('→ fond', round(os.path.getsize(chemin) / 1024), 'Ko')


if __name__ == '__main__':
    main()
