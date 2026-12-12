import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { scoreColorExpr } from '../lib/format';
import type { OsmLayers } from '../api';
import { useI18n, type Lang } from '../i18n';

export interface MapPoint { id: string; name: string; lat: number; lon: number; score: number | null; waterType: string; fav: boolean }
export interface LayerVisibility { slipway: boolean; fishing_spot: boolean; protected: boolean }

interface Props {
  points: MapPoint[];
  selectedId: string | null;
  heatmap: boolean;
  me: { lat: number; lon: number } | null;
  osm: OsmLayers | null;
  layers: LayerVisibility;
  onSelect: (id: string) => void;
  flyTo: { lat: number; lon: number; zoom?: number; seq: number } | null;
}

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const GEORGIA_BOUNDS: [[number, number], [number, number]] = [[39.9, 41.0], [46.8, 43.6]];
const OWN_LAYERS = new Set(['heat', 'clusters', 'cluster-count', 'sel-halo', 'points', 'point-label', 'point-name', 'fav-star', 'me-halo', 'me',
  'osm-area-fill', 'osm-area-line', 'osm-slipway', 'osm-spot']);
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe7ea' } }],
};

function toGeoJSON(points: MapPoint[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: { id: p.id, name: p.name, score: p.score ?? -1, label: p.score == null ? '–' : String(Math.round(p.score)), wt: p.waterType, fav: p.fav ? 1 : 0 },
    })),
  };
}

/** Switch basemap labels to Georgian or English names where OSM has them. */
function localizeBasemap(map: MLMap, lang: Lang) {
  const field: any = lang === 'ka'
    ? ['coalesce', ['get', 'name:ka'], ['get', 'name']]
    : ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== 'symbol' || OWN_LAYERS.has(layer.id)) continue;
    const tf = map.getLayoutProperty(layer.id, 'text-field');
    if (tf && JSON.stringify(tf).includes('name')) map.setLayoutProperty(layer.id, 'text-field', field);
  }
}

export function MapView({ points, selectedId, heatmap, me, osm, layers, onSelect, flyTo }: Props) {
  const { lang, t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const latest = useRef({ points, selectedId, heatmap, me, osm, layers, lang });
  latest.current = { points, selectedId, heatmap, me, osm, layers, lang };
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const map = new maplibregl.Map({
      container: ref.current!,
      style: STYLE,
      bounds: GEORGIA_BOUNDS,
      fitBoundsOptions: { padding: window.innerWidth > 860 ? { top: 40, bottom: 120, left: 370, right: 40 } : { top: 200, bottom: 110, left: 20, right: 20 } },
      attributionControl: { compact: true },
      maxPitch: 0,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    let setupDone = false;
    const setup = () => {
      if (setupDone) return;
      setupDone = true;
      const data = toGeoJSON(latest.current.points);
      map.addSource('osm-areas', { type: 'geojson', data: EMPTY });
      map.addSource('osm-points', { type: 'geojson', data: EMPTY });
      map.addSource('locs', {
        type: 'geojson', data, cluster: true, clusterRadius: 42, clusterMaxZoom: 9,
        clusterProperties: { maxScore: ['max', ['get', 'score']] },
      });
      map.addSource('heat', { type: 'geojson', data });
      map.addSource('me', { type: 'geojson', data: EMPTY });

      map.addLayer({ id: 'osm-area-fill', type: 'fill', source: 'osm-areas', paint: { 'fill-color': '#2e9e5b', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'osm-area-line', type: 'line', source: 'osm-areas', paint: { 'line-color': '#1f7a45', 'line-width': 1.4, 'line-dasharray': [3, 2] } });
      map.addLayer({
        id: 'osm-spot', type: 'circle', source: 'osm-points', filter: ['==', ['get', 'kind'], 'fishing_spot'], minzoom: 7,
        paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0b6e99', 'circle-stroke-width': 2 },
      });
      map.addLayer({
        id: 'osm-slipway', type: 'circle', source: 'osm-points', filter: ['==', ['get', 'kind'], 'slipway'], minzoom: 7,
        paint: { 'circle-radius': 5.5, 'circle-color': '#3898ff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
      });

      map.addLayer({
        id: 'heat', type: 'heatmap', source: 'heat', layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['max', 0, ['get', 'score']], 0, 0, 100, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 11, 2.5],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 30, 11, 60],
          'heatmap-opacity': 0.75,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(0,0,0,0)', 0.2, '#d73027', 0.4, '#f46d43', 0.6, '#fee08b', 0.8, '#a6d96a', 1, '#1a9850'],
        },
      });
      map.addLayer({
        id: 'clusters', type: 'circle', source: 'locs', filter: ['has', 'point_count'],
        paint: {
          'circle-color': scoreColorExpr(['get', 'maxScore']),
          'circle-radius': ['step', ['get', 'point_count'], 18, 5, 22, 10, 26],
          'circle-stroke-width': 3, 'circle-stroke-color': 'rgba(11,26,36,0.85)',
        },
      });
      map.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'locs', filter: ['has', 'point_count'],
        layout: { 'text-field': ['concat', ['get', 'point_count_abbreviated'], ' · ', ['to-string', ['round', ['get', 'maxScore']]]], 'text-font': ['Noto Sans Bold'], 'text-size': 11 },
        paint: { 'text-color': '#0b1a24' },
      });
      map.addLayer({
        id: 'sel-halo', type: 'circle', source: 'locs', filter: ['==', ['get', 'id'], ''],
        paint: { 'circle-radius': 22, 'circle-color': 'rgba(255,255,255,0)', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
      });
      map.addLayer({
        id: 'points', type: 'circle', source: 'locs', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['<', ['get', 'score'], 0], '#6b7d8a', scoreColorExpr(['get', 'score'])],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 12, 12, 17],
          'circle-stroke-width': ['case', ['==', ['get', 'fav'], 1], 3.5, 2.5],
          'circle-stroke-color': ['case', ['==', ['get', 'fav'], 1], '#ffd54f', 'rgba(11,26,36,0.9)'],
        },
      });
      map.addLayer({
        id: 'point-label', type: 'symbol', source: 'locs', filter: ['!', ['has', 'point_count']],
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
        paint: { 'text-color': '#0b1a24' },
      });
      map.addLayer({
        id: 'point-name', type: 'symbol', source: 'locs', filter: ['!', ['has', 'point_count']], minzoom: 8,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.8], 'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': '#0b1a24', 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.5 },
      });
      map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 14, 'circle-color': 'rgba(56,152,255,0.25)' } });
      map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 6, 'circle-color': '#3898ff', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });

      map.on('click', 'clusters', async (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = map.getSource('locs') as GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(f.properties!.cluster_id);
        map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
      });
      map.on('click', 'points', (e) => { const id = e.features?.[0]?.properties?.id; if (id) onSelectRef.current(id); });

      const popup = (e: maplibregl.MapLayerMouseEvent) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['points', 'clusters'] }).length) return;
        const f = e.features?.[0];
        if (!f) return;
        const kind = f.properties?.kind as string;
        const el = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = f.properties?.name || tRef.current(`osm.${kind}`);
        const s = document.createElement('div');
        s.className = 'pop-sub';
        s.textContent = `${tRef.current(`osm.${kind}`)} · © OpenStreetMap`;
        el.append(b, s);
        new maplibregl.Popup({ closeButton: false, maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(el).addTo(map);
      };
      for (const l of ['osm-slipway', 'osm-spot', 'osm-area-fill']) map.on('click', l, popup);
      for (const l of ['clusters', 'points', 'osm-slipway', 'osm-spot']) {
        map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
      }
      readyRef.current = true;
      localizeBasemap(map, latest.current.lang);
      sync();
      syncOsm();
    };
    // Add our layers as soon as the style is ready — don't wait for every basemap tile ('load').
    map.on('style.load', setup);
    // If the basemap style can't be fetched, keep the app usable on a plain background.
    const fallback = setTimeout(() => { if (!setupDone) map.setStyle(FALLBACK_STYLE); }, 10_000);
    return () => { clearTimeout(fallback); readyRef.current = false; map.remove(); };
  }, []);

  function sync() {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const { points, selectedId, heatmap, me } = latest.current;
    const data = toGeoJSON(points);
    (map.getSource('locs') as GeoJSONSource).setData(data);
    (map.getSource('heat') as GeoJSONSource).setData(data);
    map.setFilter('sel-halo', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId ?? '']]);
    map.setLayoutProperty('heat', 'visibility', heatmap ? 'visible' : 'none');
    map.setPaintProperty('clusters', 'circle-opacity', heatmap ? 0.35 : 1);
    map.setPaintProperty('cluster-count', 'text-opacity', heatmap ? 0.35 : 1);
    (map.getSource('me') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: me ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [me.lon, me.lat] }, properties: {} }] : [],
    });
  }

  function syncOsm() {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const { osm, layers } = latest.current;
    (map.getSource('osm-areas') as GeoJSONSource).setData(osm?.areas ?? EMPTY);
    (map.getSource('osm-points') as GeoJSONSource).setData(osm?.points ?? EMPTY);
    const vis = (v: boolean) => (v ? 'visible' : 'none');
    map.setLayoutProperty('osm-area-fill', 'visibility', vis(layers.protected));
    map.setLayoutProperty('osm-area-line', 'visibility', vis(layers.protected));
    map.setLayoutProperty('osm-slipway', 'visibility', vis(layers.slipway));
    map.setLayoutProperty('osm-spot', 'visibility', vis(layers.fishing_spot));
  }

  useEffect(sync, [points, selectedId, heatmap, me]);
  useEffect(syncOsm, [osm, layers]);
  useEffect(() => { if (mapRef.current && readyRef.current) localizeBasemap(mapRef.current, lang); }, [lang]);

  useEffect(() => {
    if (flyTo && mapRef.current) mapRef.current.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: flyTo.zoom ?? 10, speed: 1.4 });
  }, [flyTo?.seq]);

  return <div ref={ref} className="map" />;
}
