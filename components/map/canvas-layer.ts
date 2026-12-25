import L from "leaflet";

export interface Frame { ctx: CanvasRenderingContext2D; width: number; height: number; zoom: number; /** World pixels of the top-left corner */ origin: L.Point }
type Draw = (f: Frame) => void;
const PAD = 0.25;

/** A canvas that covers the view plus a margin, redrawn when the map stops moving. */
export class CanvasLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private zoom = 0;
  private center = L.latLng(0, 0);
  private queued = 0;
  private draw: Draw;
  private paneName: string;
  constructor(draw: Draw, pane: string) {
    super();
    this.draw = draw;
    this.paneName = pane;
  }
  onAdd(map: L.Map): this {
    this.canvas = L.DomUtil.create("canvas", "leaflet-zoom-animated", map.getPane(this.paneName));
    this.canvas.style.pointerEvents = "none";
    this.redraw();
    return this;
  }
  onRemove(): this {
    cancelAnimationFrame(this.queued);
    this.canvas?.remove();
    this.canvas = null;
    return this;
  }
  getEvents() {
    return {
      moveend: () => this.redraw(),
      resize: () => this.redraw(),
      zoom: () => this.follow(this._map.getCenter(), this._map.getZoom()),
      zoomanim: (e: L.LeafletEvent) => { const { center, zoom } = e as L.ZoomAnimEvent; this.follow(center, zoom); },
    };
  }
  setDraw(draw: Draw) { this.draw = draw; this.redraw(); }
  redraw() {
    cancelAnimationFrame(this.queued);
    this.queued = requestAnimationFrame(() => this.paint());
  }
  private corner(center: L.LatLng, zoom: number): L.Point {
    return this._map.project(center, zoom).subtract(this._map.getSize().divideBy(2)).add(L.DomUtil.getPosition(this._map.getPane("mapPane")!));
  }
  /** While zooming, stretch the last drawing until the new one is ready. */
  private follow(center: L.LatLng, zoom: number) {
    if (!this.canvas) return;
    const scale = this._map.getZoomScale(zoom, this.zoom);
    const half = this._map.getSize().multiplyBy(0.5 + PAD);
    const at = half.multiplyBy(-scale).add(this._map.project(this.center, zoom)).subtract(this.corner(center, zoom));
    L.DomUtil.setTransform(this.canvas, at, scale);
  }
  private paint() {
    const map = this._map, c = this.canvas;
    if (!map || !c) return;
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const width = Math.ceil(size.x * (1 + 2 * PAD)), height = Math.ceil(size.y * (1 + 2 * PAD));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.zoom = map.getZoom();
    this.center = map.getCenter();
    if (c.width !== width * dpr || c.height !== height * dpr) {
      c.width = width * dpr; c.height = height * dpr;
      c.style.width = `${width}px`; c.style.height = `${height}px`;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const margin = L.point(size.x * PAD, size.y * PAD);
    L.DomUtil.setTransform(c, map.containerPointToLayerPoint(L.point(0, 0).subtract(margin)), 1);
    this.draw({ ctx, width, height, zoom: this.zoom, origin: map.project(this.center, this.zoom).subtract(size.divideBy(2)).subtract(margin) });
  }
}
