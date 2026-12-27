// The map of the phone. The app talks to MapLibre Native through React components; here the same
// components drive MapLibre GL JS, which draws the same style, sources and camera in the browser.
import * as React from 'react';
import maplibregl, { type Map as GlMap } from 'maplibre-gl';

type Props = Record<string, any>;
type LngLat = [number, number];
type SourceEntry = { id: string; spec: () => Props; added: boolean };
type LayerEntry = { id: string; source: () => string; spec: () => Props; below?: string; added: boolean };

const LAYOUT = /^(visibility|line-(cap|join|miter-limit|round-limit|sort-key)|fill-sort-key|circle-sort-key|symbol-.*|(icon|text)-(?!opacity$|color$|halo|translate).*)$/;
const kebab = (name: string) => name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
const isAsset = (value: unknown): value is { uri: string; width: number; height: number; scale?: number } => !!value && typeof value === 'object' && 'uri' in value;

/** Dots per point of the drawn phone: it is smaller than a real one, and dots nobody can see cost frames. */
const density = () => devicePixelRatio;

/** One browser map together with everything the app has declared on it. */
class MapController {
  map!: GlMap; ready = false; generation = 0;
  private sources = new Map<string, SourceEntry>(); private layers: LayerEntry[] = []; private images = new Map<string, { uri: string; width: number; height: number; scale?: number }>();
  private scheduled = false; markers = new Set<() => void>();
  schedule() { if (this.scheduled) return; this.scheduled = true; queueMicrotask(() => { this.scheduled = false; this.flush(); }); }
  private flush() {
    if (!this.ready) return;
    for (const entry of this.sources.values()) if (!entry.added && !this.map.getSource(entry.id)) { this.map.addSource(entry.id, entry.spec() as never); entry.added = true; }
    for (const layer of this.layers) {
      if (layer.added || !this.map.getSource(layer.source())) continue;
      this.map.addLayer({ ...layer.spec(), id: layer.id, source: layer.source() } as never, layer.below && this.map.getLayer(layer.below) ? layer.below : undefined);
      layer.added = true;
      // A layer asked to lie under one that did not exist yet takes its place now.
      for (const other of this.layers) if (other.added && other.below === layer.id) this.map.moveLayer(other.id, layer.id);
    }
  }
  styleLoaded() {
    this.ready = true; this.generation++;
    for (const entry of this.sources.values()) entry.added = false;
    for (const layer of this.layers) layer.added = false;
    for (const [name, image] of this.images) this.loadImage(name, image);
    this.flush();
  }
  addSource(entry: SourceEntry) {
    this.sources.set(entry.id, entry); this.schedule();
    return () => {
      if (this.sources.get(entry.id) !== entry) return;
      this.sources.delete(entry.id);
      if (!this.ready) return;
      for (const layer of this.layers) if (layer.added && layer.source() === entry.id) { if (this.map.getLayer(layer.id)) this.map.removeLayer(layer.id); layer.added = false; }
      if (entry.added && this.map.getSource(entry.id)) this.map.removeSource(entry.id);
    };
  }
  addLayer(layer: LayerEntry) {
    this.layers.push(layer); this.schedule();
    return () => { this.layers = this.layers.filter(item => item !== layer); if (layer.added && this.ready && this.map.getLayer(layer.id)) this.map.removeLayer(layer.id); };
  }
  addImage(name: string, image: { uri: string; width: number; height: number; scale?: number }) { if (this.images.has(name)) return; this.images.set(name, image); if (this.ready) this.loadImage(name, image); }
  private loadImage(name: string, { uri, scale = 1 }: { uri: string; scale?: number }) {
    const { generation } = this;
    void this.map.loadImage(uri).then(async ({ data }) => {
      // Android декодирует картинку машины сразу уменьшенной (scale); здесь то же самое, но с запасом на плотность съёмки.
      let picture = data as ImageBitmap | HTMLImageElement | ImageData, pixelRatio = 1;
      if (scale > 1) { pixelRatio = Math.max(1, devicePixelRatio * .5); const width = Math.round(data.width / scale * pixelRatio), height = Math.round(data.height / scale * pixelRatio);
        const canvas = new OffscreenCanvas(width, height), pen = canvas.getContext('2d')!; pen.imageSmoothingQuality = 'high'; pen.drawImage(data as ImageBitmap, 0, 0, width, height); picture = pen.getImageData(0, 0, width, height); }
      if (generation === this.generation && !this.map.hasImage(name)) this.map.addImage(name, picture as never, { pixelRatio });
    }).catch(error => console.warn('картинка карты', String(error)));
  }
  /** An image passed straight in a style becomes a named one. */
  style(value: Props) {
    const paint: Props = {}, layout: Props = {};
    for (const [name, item] of Object.entries(value ?? {})) {
      if (item === undefined || name.endsWith('Transition')) continue;
      const key = kebab(name); let next = item;
      if (isAsset(item)) { next = item.uri; this.addImage(item.uri, item); }
      (LAYOUT.test(key) ? layout : paint)[key] = next;
    }
    return { paint, layout };
  }
}
const MapContext = React.createContext<MapController | null>(null);
const SourceContext = React.createContext('');
const useMap = () => React.useContext(MapContext)!;

/** The same arguments for a camera move as the native SDK takes, including a framed area. */
function moveCamera(map: GlMap, stop: { center?: LngLat; zoom?: number; pitch?: number; heading?: number; padding?: Props; bounds?: { ne: LngLat; sw: LngLat }; duration?: number; mode?: string }) {
  const padding = stop.padding && { top: stop.padding.paddingTop ?? 0, bottom: stop.padding.paddingBottom ?? 0, left: stop.padding.paddingLeft ?? 0, right: stop.padding.paddingRight ?? 0 };
  const target: Props = { ...(padding ? { padding } : {}), ...(stop.pitch != null ? { pitch: stop.pitch } : {}), ...(stop.heading != null ? { bearing: stop.heading } : {}) };
  if (stop.bounds) {
    const a = maplibregl.MercatorCoordinate.fromLngLat(stop.bounds.sw), b = maplibregl.MercatorCoordinate.fromLngLat(stop.bounds.ne), { clientWidth, clientHeight } = map.getContainer();
    const width = Math.max(40, clientWidth - (padding?.left ?? 0) - (padding?.right ?? 0)), height = Math.max(40, clientHeight - (padding?.top ?? 0) - (padding?.bottom ?? 0));
    target.zoom = Math.min(map.getMaxZoom(), Math.log2(Math.min(width / Math.max(1e-9, Math.abs(b.x - a.x)), height / Math.max(1e-9, Math.abs(b.y - a.y))) / 512));
    target.center = new maplibregl.MercatorCoordinate((a.x + b.x) / 2, (a.y + b.y) / 2).toLngLat();
  } else { if (stop.center) target.center = stop.center; if (stop.zoom != null) target.zoom = stop.zoom; }
  if (!stop.duration || stop.mode === 'moveTo') map.jumpTo(target);
  else if (stop.mode === 'flyTo') map.flyTo({ ...target, duration: stop.duration, essential: true });
  else map.easeTo({ ...target, duration: stop.duration, essential: true, ...(stop.mode === 'linearTo' ? { easing: (t: number) => t } : {}) });
}

const feature = (map: GlMap, extra: Props = {}) => { const { lng, lat } = map.getCenter(); return { type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { zoomLevel: map.getZoom(), heading: (map.getBearing() + 360) % 360, pitch: map.getPitch(), isUserInteraction: false, animated: false, ...extra } }; };

export const MapView = React.forwardRef<unknown, Props>(function MapView(props, ref) {
  const holder = React.useRef<HTMLDivElement>(null), latest = React.useRef(props); latest.current = props;
  const [controller] = React.useState(() => new MapController()), [mounted, setMounted] = React.useState(false);
  const style = () => typeof latest.current.mapStyle === 'string' && latest.current.mapStyle.startsWith('{') ? JSON.parse(latest.current.mapStyle) : latest.current.mapStyle;
  React.useLayoutEffect(() => {
    // The first camera is applied by <Camera> in the same commit, before anything is drawn.
    const map = new maplibregl.Map({ container: holder.current!, style: style(), attributionControl: false, maxPitch: 60, fadeDuration: 300, dragRotate: true,
      pixelRatio: density(), center: [72.18, 41.1965], zoom: 14, localIdeographFontFamily: false, canvasContextAttributes: { antialias: true } });
    controller.map = map;
    (window as unknown as Props).__phoneMap = map;
    map.touchZoomRotate.enableRotation();
    let settle: ReturnType<typeof setTimeout>, byHand = false, loaded = false;
    const user = (event: Props) => !!event.originalEvent;
    map.on('style.load', () => { controller.styleLoaded(); latest.current.onDidFinishLoadingStyle?.(); });
    map.on('idle', () => { if (!loaded) { loaded = true; latest.current.onDidFinishLoadingMap?.(); } });
    map.on('error', event => { if (!controller.ready) latest.current.onDidFailLoadingMap?.(); console.warn('map:', event.error?.message); });
    map.on('movestart', event => { clearTimeout(settle); byHand = user(event); latest.current.onRegionWillChange?.(feature(map, { isUserInteraction: byHand, animated: !byHand })); });
    map.on('move', event => { byHand ||= user(event); latest.current.onRegionIsChanging?.(feature(map, { isUserInteraction: byHand, animated: !byHand })); });
    map.on('moveend', () => { clearTimeout(settle); settle = setTimeout(() => latest.current.onRegionDidChange?.(feature(map, { isUserInteraction: byHand })), latest.current.regionDidChangeDebounceTime ?? 80); });
    const press = (event: Props, handler: string) => latest.current[handler]?.({ type: 'Feature', geometry: { type: 'Point', coordinates: [event.lngLat.lng, event.lngLat.lat] }, properties: { screenPointX: event.point.x, screenPointY: event.point.y } });
    map.on('click', event => {
      const taken = [...sourcePresses.entries()].some(([id, onPress]) => {
        const ids = map.getStyle().layers.filter(layer => 'source' in layer && layer.source === id).map(layer => layer.id);
        const features = ids.length ? map.queryRenderedFeatures([[event.point.x - 22, event.point.y - 22], [event.point.x + 22, event.point.y + 22]], { layers: ids }) : [];
        if (features.length) onPress({ features, coordinates: { latitude: event.lngLat.lat, longitude: event.lngLat.lng }, point: event.point });
        return features.length > 0;
      });
      if (!taken) press(event, 'onPress');
    });
    map.on('contextmenu', event => press(event, 'onLongPress'));
    map.on('render', () => controller.markers.forEach(place => place()));
    // The app notices a finger by touch events. A mouse drags the same map, so it reports the same.
    const canvas = map.getCanvasContainer(), wrapper = holder.current!.parentElement!;
    let held = false;
    const touch = (name: string, event: MouseEvent, touches: number) => { const point = { pageX: event.pageX, pageY: event.pageY, clientX: event.clientX, clientY: event.clientY, identifier: 0, target: wrapper };
      wrapper.dispatchEvent(Object.assign(new Event(name, { bubbles: true }), { touches: Array(touches).fill(point), changedTouches: [point], targetTouches: Array(touches).fill(point) })); };
    const down = (event: MouseEvent) => { held = true; touch('touchstart', event, event.button === 2 || event.ctrlKey ? 2 : 1); };
    const move = (event: MouseEvent) => { if (held) touch('touchmove', event, 1); };
    const up = (event: MouseEvent) => { if (held) { held = false; touch('touchend', event, 0); } };
    const wheel = (event: WheelEvent) => { touch('touchstart', event, 2); touch('touchend', event, 0); };
    canvas.addEventListener('mousedown', down); window.addEventListener('mousemove', move); window.addEventListener('mouseup', up); canvas.addEventListener('wheel', wheel, { passive: true });
    const observer = new ResizeObserver(() => map.resize()); observer.observe(holder.current!);
    const refit = 0;
    setMounted(true);
    return () => { clearTimeout(settle); clearInterval(refit); observer.disconnect(); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); controller.ready = false; map.remove(); };
  }, []);
  const first = React.useRef(true);
  React.useEffect(() => { if (first.current) { first.current = false; return; } controller.ready = false; controller.map.setStyle(style(), { diff: false }); }, [props.mapStyle]);
  React.useEffect(() => { const { map } = controller; if (props.pitchEnabled === false) { map.touchPitch.disable(); } else map.touchPitch.enable(); }, [props.pitchEnabled]);
  React.useImperativeHandle(ref, () => ({
    async getPointInView(coordinate: LngLat) { const p = controller.map.project(coordinate); return [p.x, p.y]; },
    async getCoordinateFromView([x, y]: LngLat) { return controller.map.unproject([x, y]).toArray(); },
    async getVisibleBounds() { const b = controller.map.getBounds(); return [b.getNorthEast().toArray(), b.getSouthWest().toArray()]; },
    async getCenter() { return controller.map.getCenter().toArray(); },
    async getZoom() { return controller.map.getZoom(); },
    async queryRenderedFeaturesInRect(rect: number[], filter?: unknown, layerIds?: string[]) {
      const scale = devicePixelRatio, [top, right, bottom, left] = rect.map(v => v / scale), { map } = controller, layers = layerIds?.filter(id => map.getLayer(id));
      if (!controller.ready || layerIds && !layers!.length) return { type: 'FeatureCollection', features: [] };
      const found = map.queryRenderedFeatures([[Math.min(left, right), Math.min(top, bottom)], [Math.max(left, right), Math.max(top, bottom)]], { ...(layers ? { layers } : {}), ...(filter ? { filter: filter as never } : {}) });
      return { type: 'FeatureCollection', features: found.map(({ type, id, properties, geometry }) => ({ type, id, properties, geometry })) };
    },
  }), []);
  return <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} data-testid="phone-map">
    <div ref={holder} style={{ position: 'absolute', inset: 0 }}/>
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      {mounted && <MapContext.Provider value={controller}>{props.children}</MapContext.Provider>}
    </div>
  </div>;
});

export const CameraModes = { Flight: 'flyTo', Move: 'moveTo', Ease: 'easeTo', Linear: 'linearTo', None: 'moveTo' };
export class Camera extends React.Component<Props> {
  static contextType = MapContext; declare context: MapController;
  componentDidMount() {
    const { defaultSettings: s, maxZoomLevel } = this.props, { map } = this.context;
    if (maxZoomLevel) map.setMaxZoom(maxZoomLevel);
    if (s) moveCamera(map, { center: s.centerCoordinate, zoom: s.zoomLevel, pitch: s.pitch ?? 0, heading: s.heading ?? 0 });
  }
  setCamera = (stop: Props) => moveCamera(this.context.map, { center: stop.centerCoordinate, zoom: stop.zoomLevel, pitch: stop.pitch, heading: stop.heading,
    padding: stop.padding ?? (stop.bounds && 'paddingTop' in stop.bounds ? stop.bounds : undefined), bounds: stop.bounds, duration: stop.animationDuration, mode: stop.animationMode ?? 'easeTo' });
  fitBounds = (ne: LngLat, sw: LngLat, padding: number | number[] = 0, duration = 0) => {
    const p = Array.isArray(padding) ? padding : [padding], [top, right, bottom, left] = p.length === 4 ? p : p.length === 2 ? [p[0], p[1], p[0], p[1]] : [p[0], p[0], p[0], p[0]];
    moveCamera(this.context.map, { bounds: { ne, sw }, padding: { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left }, duration, heading: 0, pitch: 0 });
  };
  flyTo = (center: LngLat, duration = 2000) => moveCamera(this.context.map, { center, duration, mode: 'flyTo' });
  moveTo = (center: LngLat, duration = 0) => moveCamera(this.context.map, { center, duration });
  zoomTo = (zoom: number, duration = 2000) => moveCamera(this.context.map, { zoom, duration });
  /** The camera of guidance: published from the app's frame loop, past React. */
  setNativeProps({ stop }: Props) {
    if (!stop) return;
    moveCamera(this.context.map, { center: JSON.parse(stop.centerCoordinate).geometry.coordinates, zoom: stop.zoom, pitch: stop.pitch, heading: stop.heading, padding: stop, duration: stop.duration, mode: stop.mode });
  }
  render() { return null; }
}

const sourcePresses = new Map<string, (event: Props) => void>();
export class ShapeSource extends React.Component<Props> {
  static contextType = MapContext; declare context: MapController;
  private remove?: () => void; private data: unknown = this.read(this.props.shape ?? this.props.url);
  private read(shape: unknown) { const value = typeof shape === 'string' && shape.startsWith('{') ? JSON.parse(shape) : shape; return value ?? { type: 'FeatureCollection', features: [] }; }
  componentDidMount() {
    const { id, tolerance, buffer, maxZoomLevel, lineMetrics } = this.props;
    this.remove = this.context.addSource({ id, added: false, spec: () => ({ type: 'geojson', data: this.data, ...(tolerance != null ? { tolerance } : {}), ...(buffer != null ? { buffer } : {}), ...(maxZoomLevel ? { maxzoom: maxZoomLevel } : {}), ...(lineMetrics ? { lineMetrics } : {}) }) });
    this.listen();
  }
  private listen() { if (this.props.onPress) sourcePresses.set(this.props.id, this.props.onPress); else sourcePresses.delete(this.props.id); }
  componentDidUpdate(previous: Props) { if (previous.shape !== this.props.shape) this.setNativeProps({ shape: this.props.shape }); if (previous.onPress !== this.props.onPress) this.listen(); }
  componentWillUnmount() { sourcePresses.delete(this.props.id); this.remove?.(); }
  setNativeProps({ shape }: Props) {
    if (shape === undefined) return;
    this.data = this.read(shape);
    if (this.context.ready) (this.context.map.getSource(this.props.id) as Props | undefined)?.setData(this.data);
  }
  render() { return <SourceContext.Provider value={this.props.id}>{this.props.children}</SourceContext.Provider>; }
}

const layer = (type: string) => React.memo(function Layer(props: Props) {
  const controller = useMap(), parent = React.useContext(SourceContext), latest = React.useRef(props); latest.current = props;
  const shown = React.useRef<{ paint: Props; layout: Props }>({ paint: {}, layout: {} });
  React.useEffect(() => controller.addLayer({ id: props.id, added: false, below: props.belowLayerID, source: () => latest.current.sourceID ?? parent, spec: () => {
    const p = latest.current; shown.current = controller.style(p.style);
    return { type, ...shown.current, ...(p.filter ? { filter: p.filter } : {}), ...(p.minZoomLevel != null ? { minzoom: p.minZoomLevel } : {}), ...(p.maxZoomLevel != null ? { maxzoom: p.maxZoomLevel } : {}) };
  } }), [props.id, props.belowLayerID]);
  React.useEffect(() => {
    if (!controller.ready || !controller.map.getLayer(props.id)) return;
    const next = controller.style(props.style), { map } = controller;
    for (const group of ['paint', 'layout'] as const) for (const key of new Set([...Object.keys(next[group]), ...Object.keys(shown.current[group])])) {
      if (JSON.stringify(next[group][key]) === JSON.stringify(shown.current[group][key])) continue;
      if (group === 'paint') map.setPaintProperty(props.id, key, next.paint[key]); else map.setLayoutProperty(props.id, key, next.layout[key]);
    }
    shown.current = next;
  }, [props.style]);
  React.useEffect(() => { if (controller.ready && controller.map.getLayer(props.id)) controller.map.setFilter(props.id, props.filter ?? null); }, [JSON.stringify(props.filter)]);
  return null;
});
export const LineLayer = layer('line'), FillLayer = layer('fill'), SymbolLayer = layer('symbol'), CircleLayer = layer('circle'), FillExtrusionLayer = layer('fill-extrusion');

export function Images({ images }: Props) {
  const controller = useMap();
  React.useEffect(() => { for (const [name, image] of Object.entries(images ?? {})) if (isAsset(image)) controller.addImage(name, image); else if (isAsset((image as Props)?.source)) controller.addImage(name, (image as Props).source); }, [images]);
  return null;
}

type Geometry = { faces: { path: string; color: string; visible: boolean }[]; shadow: string; shadowOpacity: number; size: number; yaw: number };
/** Views standing on the map: the driver's arrow, the ends of the route, road signs. */
class Annotation extends React.Component<Props> {
  static contextType = MapContext; declare context: MapController;
  private box = React.createRef<HTMLDivElement>(); private canvas = React.createRef<HTMLCanvasElement>();
  private point: LngLat = this.props.coordinate; private geometry: Geometry | null = this.props.atlasArrowGeometry ? JSON.parse(this.props.atlasArrowGeometry) : null;
  private bearing: number = this.props.atlasArrowBearing ?? 0; private drawn: Geometry | null = null;
  protected layer = 1;
  componentDidMount() { this.context.markers.add(this.place); this.place(); }
  componentDidUpdate(previous: Props) { if (previous.coordinate !== this.props.coordinate && !this.geometry) { this.point = this.props.coordinate; } this.place(); }
  componentWillUnmount() { this.context.markers.delete(this.place); }
  refresh() { this.place(); }
  setNativeProps(props: Props) {
    if (typeof props.coordinate === 'string') this.point = JSON.parse(props.coordinate).geometry.coordinates; else if (props.coordinate) this.point = props.coordinate;
    if (props.atlasArrowGeometry) this.geometry = JSON.parse(props.atlasArrowGeometry);
    if (props.atlasArrowBearing != null) this.bearing = props.atlasArrowBearing;
    this.place();
  }
  private draw(geometry: Geometry) {
    const canvas = this.canvas.current, context = canvas?.getContext('2d');
    if (!canvas || !context || this.drawn === geometry) return;
    this.drawn = geometry;
    const scale = canvas.width / 96;
    context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, 96, 96);
    context.globalAlpha = geometry.shadowOpacity; context.fillStyle = '#10335D'; context.fill(new Path2D(geometry.shadow)); context.globalAlpha = 1;
    for (const face of geometry.faces) if (face.visible) { const path = new Path2D(face.path); context.fillStyle = context.strokeStyle = face.color; context.lineWidth = .35; context.fill(path); context.stroke(path); }
  }
  place = () => {
    const box = this.box.current, { map } = this.context;
    if (!box || !map || !this.point) return;
    const p = map.project(this.point), { anchor = { x: .5, y: .5 } } = this.props;
    if (this.geometry) {
      this.draw(this.geometry);
      (window as unknown as Props).__phoneArrow = { point: this.point, bearing: this.bearing }; // For checks: where the app has put the driver's arrow.
      box.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${this.bearing - map.getBearing() - this.geometry.yaw}deg)`;
    } else box.style.transform = `translate(${p.x}px, ${p.y}px) translate(${-anchor.x * 100}%, ${-anchor.y * 100}%)`;
  };
  render() {
    const { children, onSelected, atlasArrowGeometry } = this.props;
    return <div ref={this.box} onClick={onSelected ? () => onSelected({ geometry: { coordinates: this.point } }) : undefined}
      style={{ position: 'absolute', left: 0, top: 0, display: 'flex', willChange: 'transform', zIndex: atlasArrowGeometry ? 2 : this.layer, pointerEvents: onSelected ? 'auto' : 'none' }}>
      {atlasArrowGeometry ? <canvas ref={this.canvas} width={288} height={288} data-testid="driver-arrow" style={{ width: 96, height: 96 }}/> : children}
    </div>;
  }
}
export class PointAnnotation extends Annotation {}
export class MarkerView extends Annotation { protected layer = 3; }
export const UserLocation = () => null;
export const addCustomHeader = () => undefined, removeCustomHeader = () => undefined;
export default { addCustomHeader };
