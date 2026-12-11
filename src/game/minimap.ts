import { Ground, type StageLayout, type Vec2 } from '../gen/types';

/**
 * Minimap (design memo: ミニマップ): player-centred, fixed scale, north up, only explored cells drawn.
 * One key toggles a full-stage map (the whole stage fitted to the screen, unexplored parts dark).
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
  exitKnown = false;
  collectedSpots: Vec2[] = [];
  /** Where the black cat was met on this map. */
  pawSpots: Vec2[] = [];
  showOverview = false;
  /** Hard mode: no map at all, neither the corner map nor the overview. */
  private disabled = false;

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

  reset(layout: StageLayout): void {
    this.layout = layout;
    this.exitKnown = false;
    this.collectedSpots = [];
    this.pawSpots = [];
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

  /** Hidden for one stage (at home), unlike disable(). */
  hidden = false;

  disable(): void {
    this.disabled = true;
    this.showOverview = false;
    this.canvas.style.display = 'none';
    this.overview.style.display = 'none';
  }

  draw(player: Vec2, yaw: number): void {
    if (this.disabled) return;
    this.canvas.style.display = this.hidden ? 'none' : '';
    if (this.hidden) {
      this.overview.style.display = 'none';
      return;
    }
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
    // The whole stage, fitted to the panel: explored cells drawn, the rest left dark.
    const b = this.layout.bounds;
    const ww = b.x1 - b.x0;
    const wd = b.z1 - b.z0;
    const scale = Math.min((w - 40) / ww, (h - 40) / wd);
    this.drawInto(this.octx, w, h, { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }, scale, yaw, false, player);
    // Stage outline.
    const o = this.octx;
    o.strokeStyle = 'rgba(255,255,255,0.35)';
    o.lineWidth = 1;
    o.strokeRect(w / 2 - (ww * scale) / 2, h / 2 - (wd * scale) / 2, ww * scale, wd * scale);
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
    ctx.fillStyle = round ? 'rgba(20, 20, 28, 0.55)' : 'rgba(16, 16, 22, 0.9)';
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
    // Paw prints where the cat was met.
    for (const s of this.pawSpots) drawPaw(ctx, sx(s.x), sz(s.z));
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

/** A black cat's paw print: the pad and four toes, dark with a light rim so it shows on any floor. */
function drawPaw(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#16161c';
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.2;
  const blob = (cx: number, cy: number, rx: number, ry: number) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  blob(0, 2.5, 4, 3.2);
  blob(-4.6, -2.2, 1.6, 2);
  blob(-1.6, -4.6, 1.6, 2);
  blob(1.6, -4.6, 1.6, 2);
  blob(4.6, -2.2, 1.6, 2);
  ctx.restore();
}
