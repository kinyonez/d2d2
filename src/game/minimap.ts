import { Ground, type StageLayout, type Vec2 } from '../gen/types';
import type { Exploration } from './exploration';

/**
 * Minimap (design memo: ミニマップ): player-centred, fixed scale, north up, only explored cells drawn.
 * One key toggles an overview of everything explored so far.
 */

const SIZE = 200;
const PX_PER_M = 7;

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  readonly overview: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  private layer!: HTMLCanvasElement;
  private lctx!: CanvasRenderingContext2D;
  private img!: ImageData;
  private layout!: StageLayout;
  private exploration!: Exploration;
  exitKnown = false;
  collectedSpots: Vec2[] = [];
  showOverview = false;

  constructor(parent: HTMLElement) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    this.canvas.width = SIZE * dpr;
    this.canvas.height = SIZE * dpr;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    parent.appendChild(this.canvas);

    this.overview = document.createElement('canvas');
    this.overview.className = 'overview';
    this.octx = this.overview.getContext('2d')!;
    parent.appendChild(this.overview);
  }

  reset(layout: StageLayout, exploration: Exploration): void {
    this.layout = layout;
    this.exploration = exploration;
    this.exitKnown = false;
    this.collectedSpots = [];
    const g = layout.walkable;
    this.layer = document.createElement('canvas');
    this.layer.width = g.w;
    this.layer.height = g.h;
    this.lctx = this.layer.getContext('2d')!;
    this.img = this.lctx.createImageData(g.w, g.h);
  }

  /** Paint newly explored cells into the cell layer. */
  reveal(cells: number[]): void {
    if (cells.length === 0) return;
    const occ = this.layout.occluder.data;
    const walk = this.layout.walkable.data;
    const ground = this.layout.ground.data;
    const d = this.img.data;
    for (const i of cells) {
      const o = i * 4;
      if (occ[i]) {
        d[o] = 70;
        d[o + 1] = 68;
        d[o + 2] = 78;
      } else if (ground[i] === Ground.Water) {
        d[o] = 96;
        d[o + 1] = 150;
        d[o + 2] = 200;
      } else if (!walk[i]) {
        // Blocked but low (dune flanks, free-standing doors): seen over, not walkable.
        d[o] = 150;
        d[o + 1] = 144;
        d[o + 2] = 140;
      } else {
        d[o] = 236;
        d[o + 1] = 232;
        d[o + 2] = 220;
      }
      d[o + 3] = 255;
    }
    this.lctx.putImageData(this.img, 0, 0);
  }

  draw(player: Vec2, yaw: number): void {
    this.drawInto(this.ctx, SIZE, SIZE, player, PX_PER_M, yaw, true);
    this.overview.style.display = this.showOverview ? 'block' : 'none';
    if (this.showOverview) this.drawOverview(player, yaw);
  }

  private drawOverview(player: Vec2, yaw: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(window.innerWidth * 0.8);
    const h = Math.floor(window.innerHeight * 0.8);
    if (this.overview.width !== w * dpr || this.overview.height !== h * dpr) {
      this.overview.width = w * dpr;
      this.overview.height = h * dpr;
      this.overview.style.width = `${w}px`;
      this.overview.style.height = `${h}px`;
    }
    this.octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fit the explored extent.
    const g = this.layout.walkable;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    const ex = this.exploration.explored;
    for (let i = 0; i < ex.length; i++) {
      if (!ex[i]) continue;
      const x = i % g.w;
      const z = (i - x) / g.w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    if (!isFinite(x0)) return;
    const wx0 = g.ox + x0 * g.cell;
    const wz0 = g.oz + z0 * g.cell;
    const ww = (x1 - x0 + 1) * g.cell;
    const wd = (z1 - z0 + 1) * g.cell;
    const scale = Math.min((w - 40) / ww, (h - 40) / wd);
    this.drawInto(this.octx, w, h, { x: wx0 + ww / 2, z: wz0 + wd / 2 }, scale, yaw, false, player);
  }

  private drawInto(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    centre: Vec2,
    ppm: number,
    yaw: number,
    round: boolean,
    playerPos: Vec2 = centre,
  ) {
    const g = this.layout.walkable;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (round) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 1, 0, Math.PI * 2);
      ctx.clip();
    }
    ctx.fillStyle = 'rgba(20, 20, 28, 0.55)';
    ctx.fillRect(0, 0, w, h);
    const sx = (x: number) => w / 2 + (x - centre.x) * ppm;
    const sz = (z: number) => h / 2 + (z - centre.z) * ppm;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.layer, sx(g.ox), sz(g.oz), g.w * g.cell * ppm, g.h * g.cell * ppm);

    // Collected key spots: small marks.
    ctx.fillStyle = '#c9a85a';
    for (const s of this.collectedSpots) {
      ctx.beginPath();
      ctx.arc(sx(s.x), sz(s.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // Exit icon, fixed once seen.
    if (this.exitKnown) {
      const e = this.layout.markers.exit.pos;
      ctx.fillStyle = '#d23c3c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.fillRect(sx(e.x) - 5, sz(e.z) - 7, 10, 14);
      ctx.strokeRect(sx(e.x) - 5, sz(e.z) - 7, 10, 14);
    }
    // Player arrow (north-up map, so it rotates with yaw).
    ctx.translate(sx(playerPos.x), sz(playerPos.z));
    ctx.rotate(yaw);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#202028';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (round) {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 1, 0, Math.PI * 2);
      ctx.stroke();
      // North tick.
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', w / 2, 13);
    }
  }
}
