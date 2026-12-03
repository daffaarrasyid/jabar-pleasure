import type * as maplibregl from 'maplibre-gl';
import type { TimelapseStop } from '@/lib/api';

export interface TimelapseRecorderFrameState {
  title: string;
  phase: string;
  stops: TimelapseStop[];
  visitedStopIndices: number[];
  activeStopIndex: number;
  activeArrivalStop: TimelapseStop | null;
  carCoord: [number, number] | null;
  carBearing?: number;
  progressRatio: number;
}

export interface TimelapseRecorderOptions {
  map: maplibregl.Map;
  getCarCanvas: () => HTMLCanvasElement | null;
  getFrameState: () => TimelapseRecorderFrameState;
  width?: number;
  height?: number;
  fps?: number;
}

export interface RecorderFormat {
  mimeType: string;
  extension: 'mp4' | 'webm';
}

const PREFERRED_MIME_TYPES: RecorderFormat[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

export function pickBestRecorderMimeType(): RecorderFormat | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  for (const fmt of PREFERRED_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(fmt.mimeType)) {
        return fmt;
      }
    } catch {
      // ignore unsupported check errors
    }
  }
  return { mimeType: '', extension: 'webm' };
}

export function isTimelapseRecordingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  if (typeof HTMLCanvasElement === 'undefined') return false;
  const proto = HTMLCanvasElement.prototype as HTMLCanvasElement & {
    captureStream?: (fps?: number) => MediaStream;
  };
  return typeof proto.captureStream === 'function';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}...`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}...`;
}

function preloadImageSafe(url: string, timeoutMs = 2500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url || typeof window === 'undefined') {
      resolve(null);
      return;
    }

    const img = new Image();
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    // Enable CORS for external URLs (e.g. Supabase Storage) so offscreen canvas stays untainted
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function slugifyFilename(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'jabarpleasure-trip';
}

export class TimelapseVideoRecorder {
  private options: TimelapseRecorderOptions;
  private width: number;
  private height: number;
  private fps: number;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private mapSnapshotCanvas: HTMLCanvasElement;
  private mapSnapshotCtx: CanvasRenderingContext2D | null;
  private hasMapSnapshot = false;
  private useReadPixelsFallback = false;
  private hasCheckedMapReadback = false;
  private readbackCanvas: HTMLCanvasElement | null = null;
  private readbackCtx: CanvasRenderingContext2D | null = null;
  private readbackImageData: ImageData | null = null;
  private readbackBuffer: Uint8Array | null = null;
  private carReadbackCanvas: HTMLCanvasElement | null = null;
  private carReadbackCtx: CanvasRenderingContext2D | null = null;
  private carReadbackImageData: ImageData | null = null;
  private carReadbackBuffer: Uint8Array | null = null;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private rafId: number | null = null;
  private isRecording = false;
  private lastDrawTs = 0;
  private format: RecorderFormat = { mimeType: 'video/webm', extension: 'webm' };
  private imageCache = new Map<string, HTMLImageElement>();

  constructor(options: TimelapseRecorderOptions) {
    this.options = options;
    this.width = options.width ?? 720;
    this.height = options.height ?? 1280;
    this.fps = options.fps ?? 30;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    Object.assign(this.canvas.style, {
      position: 'fixed',
      left: '-9999px',
      top: '-9999px',
      width: `${this.width}px`,
      height: `${this.height}px`,
      opacity: '0.001',
      pointerEvents: 'none',
      zIndex: '-1',
    });
    this.ctx = this.canvas.getContext('2d', { alpha: false });

    this.mapSnapshotCanvas = document.createElement('canvas');
    this.mapSnapshotCanvas.width = this.width;
    this.mapSnapshotCanvas.height = this.height;
    this.mapSnapshotCtx = this.mapSnapshotCanvas.getContext('2d', { willReadFrequently: true });
  }

  private hasVisiblePixels(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
    try {
      const samplePoints = [
        [Math.floor(w * 0.5), Math.floor(h * 0.5)],
        [Math.floor(w * 0.25), Math.floor(h * 0.25)],
        [Math.floor(w * 0.75), Math.floor(h * 0.25)],
        [Math.floor(w * 0.25), Math.floor(h * 0.75)],
        [Math.floor(w * 0.75), Math.floor(h * 0.75)],
      ];
      for (const [x, y] of samplePoints) {
        const px = ctx.getImageData(x, y, 1, 1).data;
        if (px[3] > 0 && (px[0] > 2 || px[1] > 2 || px[2] > 2)) {
          return true;
        }
      }
    } catch {
      return true;
    }
    return false;
  }

  private drawWebGLViaReadPixels(
    webglCanvas: HTMLCanvasElement,
    destCtx: CanvasRenderingContext2D,
    destX: number,
    destY: number,
    destW: number,
    destH: number,
    isCar: boolean
  ): boolean {
    const gl = (webglCanvas.getContext('webgl2') ||
      webglCanvas.getContext('webgl')) as WebGL2RenderingContext | WebGLRenderingContext | null;
    if (!gl) return false;

    const w = gl.drawingBufferWidth || webglCanvas.width;
    const h = gl.drawingBufferHeight || webglCanvas.height;
    if (!w || !h) return false;

    try {
      let tmpCanvas = isCar ? this.carReadbackCanvas : this.readbackCanvas;
      let tmpCtx = isCar ? this.carReadbackCtx : this.readbackCtx;
      let imgData = isCar ? this.carReadbackImageData : this.readbackImageData;
      let buf = isCar ? this.carReadbackBuffer : this.readbackBuffer;

      if (!tmpCanvas || tmpCanvas.width !== w || tmpCanvas.height !== h || !tmpCtx || !imgData || !buf) {
        tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = w;
        tmpCanvas.height = h;
        tmpCtx = tmpCanvas.getContext('2d');
        if (!tmpCtx) return false;
        imgData = tmpCtx.createImageData(w, h);
        buf = new Uint8Array(w * h * 4);
        if (isCar) {
          this.carReadbackCanvas = tmpCanvas;
          this.carReadbackCtx = tmpCtx;
          this.carReadbackImageData = imgData;
          this.carReadbackBuffer = buf;
        } else {
          this.readbackCanvas = tmpCanvas;
          this.readbackCtx = tmpCtx;
          this.readbackImageData = imgData;
          this.readbackBuffer = buf;
        }
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      imgData.data.set(buf);
      tmpCtx.putImageData(imgData, 0, 0);

      // Flip vertically because WebGL origin (0,0) is bottom-left while 2D Canvas is top-left
      destCtx.save();
      destCtx.translate(destX, destY + destH);
      destCtx.scale(1, -1);
      destCtx.drawImage(tmpCanvas, 0, 0, w, h, 0, 0, destW, destH);
      destCtx.restore();
      return true;
    } catch {
      return false;
    }
  }

  private handleMapRender = (): void => {
    const map = this.options.map;
    const snapCtx = this.mapSnapshotCtx;
    if (!map || !snapCtx) return;

    const mapCanvas = map.getCanvas();
    if (!mapCanvas || mapCanvas.width === 0 || mapCanvas.height === 0) return;

    const outW = this.width;
    const outH = this.height;
    const mapCssW = mapCanvas.clientWidth || mapCanvas.width || outW;
    const mapCssH = mapCanvas.clientHeight || mapCanvas.height || outH;
    const srcW = mapCanvas.width;
    const srcH = mapCanvas.height;

    const scale = Math.max(outW / mapCssW, outH / mapCssH);
    const drawW = mapCssW * scale;
    const drawH = mapCssH * scale;
    const offsetX = (outW - drawW) / 2;
    const offsetY = (outH - drawH) / 2;

    try {
      snapCtx.clearRect(0, 0, outW, outH);

      if (this.useReadPixelsFallback) {
        if (this.drawWebGLViaReadPixels(mapCanvas, snapCtx, offsetX, offsetY, drawW, drawH, false)) {
          this.hasMapSnapshot = true;
        }
        return;
      }

      snapCtx.drawImage(mapCanvas, 0, 0, srcW, srcH, offsetX, offsetY, drawW, drawH);

      // Verify on initial frames that drawImage(webgl2Canvas) actually copied visible pixels
      if (!this.hasCheckedMapReadback) {
        const visible = this.hasVisiblePixels(snapCtx, outW, outH);
        if (!visible) {
          snapCtx.clearRect(0, 0, outW, outH);
          const ok = this.drawWebGLViaReadPixels(mapCanvas, snapCtx, offsetX, offsetY, drawW, drawH, false);
          if (ok && this.hasVisiblePixels(snapCtx, outW, outH)) {
            this.useReadPixelsFallback = true;
            this.hasCheckedMapReadback = true;
            this.hasMapSnapshot = true;
            return;
          }
        } else {
          this.hasCheckedMapReadback = true;
        }
      }

      this.hasMapSnapshot = true;
    } catch {
      if (this.drawWebGLViaReadPixels(mapCanvas, snapCtx, offsetX, offsetY, drawW, drawH, false)) {
        this.useReadPixelsFallback = true;
        this.hasMapSnapshot = true;
      }
    }
  };

  public async preloadStopMedia(stops: TimelapseStop[]): Promise<void> {
    const urls = new Set<string>();
    for (const stop of stops) {
      if (!Array.isArray(stop.media)) continue;
      for (const m of stop.media) {
        if (m.type !== 'video' && m.url) {
          urls.add(m.url);
        }
      }
    }

    await Promise.all(
      Array.from(urls).map(async (url) => {
        if (this.imageCache.has(url)) return;
        const img = await preloadImageSafe(url);
        if (img) {
          this.imageCache.set(url, img);
        }
      })
    );
  }

  public async start(): Promise<void> {
    if (!isTimelapseRecordingSupported()) {
      throw new Error('Browser tidak mendukung perekaman video (MediaRecorder/captureStream).');
    }

    const picked = pickBestRecorderMimeType();
    if (!picked) {
      throw new Error('Format perekaman video tidak didukung di browser ini.');
    }
    this.format = picked;

    const initialState = this.options.getFrameState();
    await this.preloadStopMedia(initialState.stops);

    // Attach compositor canvas to DOM (hidden) so Chromium's GPU compositor flushes WebGL->2D frames for captureStream
    if (typeof document !== 'undefined' && !this.canvas.parentNode) {
      document.body.appendChild(this.canvas);
    }

    // Hook synchronously into MapLibre's render event so WebGL framebuffer is captured before buffer swap
    this.hasMapSnapshot = false;
    this.options.map.on('render', this.handleMapRender);
    this.options.map.triggerRepaint();
    this.handleMapRender();

    this.chunks = [];
    this.stream = this.canvas.captureStream(this.fps);

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: 4_000_000,
    };
    if (picked.mimeType) {
      recorderOptions.mimeType = picked.mimeType;
    }

    this.recorder = new MediaRecorder(this.stream, recorderOptions);
    this.recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    // Draw first frame immediately before starting recorder
    this.renderFrame();

    this.isRecording = true;
    this.lastDrawTs = performance.now();
    this.recorder.start(250);

    const frameInterval = 1000 / this.fps;
    const loop = (now: number) => {
      if (!this.isRecording) return;
      if (now - this.lastDrawTs >= frameInterval * 0.85) {
        this.lastDrawTs = now;
        this.renderFrame();
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private renderFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { map, getCarCanvas, getFrameState } = this.options;
    const state = getFrameState();
    const outW = this.width;
    const outH = this.height;

    // 1. Base background
    ctx.fillStyle = '#0B0F19';
    ctx.fillRect(0, 0, outW, outH);

    // 2. MapLibre GL canvas with aspect-preserving cover fit (prefer synchronous render-event snapshot)
    const mapCanvas = map.getCanvas();
    const mapCssW = mapCanvas.clientWidth || mapCanvas.width || outW;
    const mapCssH = mapCanvas.clientHeight || mapCanvas.height || outH;
    const srcW = mapCanvas.width || outW;
    const srcH = mapCanvas.height || outH;

    const scale = Math.max(outW / mapCssW, outH / mapCssH);
    const drawW = mapCssW * scale;
    const drawH = mapCssH * scale;
    const offsetX = (outW - drawW) / 2;
    const offsetY = (outH - drawH) / 2;

    try {
      if (this.hasMapSnapshot) {
        ctx.drawImage(this.mapSnapshotCanvas, 0, 0, outW, outH);
      } else if (srcW > 0 && srcH > 0) {
        ctx.drawImage(mapCanvas, 0, 0, srcW, srcH, offsetX, offsetY, drawW, drawH);
      }
    } catch {
      // Ignore transient WebGL read error
    }

    const projectToOutput = (coord: [number, number]): { x: number; y: number } => {
      const pt = map.project(coord);
      return {
        x: offsetX + pt.x * scale,
        y: offsetY + pt.y * scale,
      };
    };

    // 3. Draw destination pins
    const visitedSet = new Set(state.visitedStopIndices);
    state.stops.forEach((stop, idx) => {
      if (stop.is_start_point) return;
      const pos = projectToOutput(stop.coordinates);
      if (pos.x < -40 || pos.x > outW + 40 || pos.y < -40 || pos.y > outH + 40) return;

      const isVisited = visitedSet.has(idx);
      const radius = 17;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;

      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isVisited ? '#60CE9F' : '#4941EC';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isVisited ? '✓' : String(idx), pos.x, pos.y + 1);
      ctx.restore();
    });

    // 4. Draw 3D Car Marker canvas (rotated relative to map bearing, using readPixels fallback if needed)
    const carCanvas = getCarCanvas();
    if (carCanvas && carCanvas.width > 0 && carCanvas.height > 0 && state.carCoord && state.phase !== 'INTRO_JABAR') {
      const carPos = projectToOutput(state.carCoord);
      const carCssW = parseFloat(carCanvas.style.width) || 92;
      const carCssH = parseFloat(carCanvas.style.height) || 92;
      const carDrawW = carCssW * scale;
      const carDrawH = carCssH * scale;
      const relativeAngleRad = (((state.carBearing ?? 0) - map.getBearing()) * Math.PI) / 180;

      ctx.save();
      ctx.translate(carPos.x, carPos.y);
      ctx.rotate(relativeAngleRad);
      try {
        if (this.useReadPixelsFallback) {
          this.drawWebGLViaReadPixels(
            carCanvas,
            ctx,
            -carDrawW / 2,
            -carDrawH / 2,
            carDrawW,
            carDrawH,
            true
          );
        } else {
          ctx.drawImage(
            carCanvas,
            -carDrawW / 2,
            -carDrawH / 2,
            carDrawW,
            carDrawH
          );
        }
      } catch {
        // ignore transient draw error
      }
      ctx.restore();
    }

    // 5. Top HUD gradient + trip badge & title
    const topGrad = ctx.createLinearGradient(0, 0, 0, 150);
    topGrad.addColorStop(0, 'rgba(11, 15, 25, 0.85)');
    topGrad.addColorStop(1, 'rgba(11, 15, 25, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, outW, 150);

    const totalDestinations = Math.max(1, state.stops.length - 1);
    const currentDestNum = Math.max(0, Math.min(totalDestinations, state.activeStopIndex));
    const pillText = `Destinasi ${currentDestNum}/${totalDestinations}`;

    ctx.save();
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    const pillMetrics = ctx.measureText(pillText);
    const pillW = pillMetrics.width + 32;
    const pillH = 34;
    const pillX = (outW - pillW) / 2;
    const pillY = 34;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 17);
    ctx.fillStyle = 'rgba(11, 15, 25, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(96, 206, 159, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#60CE9F';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, outW / 2, pillY + pillH / 2 + 1);

    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 8;
    ctx.fillText(truncateText(ctx, state.title || '3D Timelapse Perjalanan', outW - 80), outW / 2, 94);
    ctx.restore();

    // 6. Arrival Popup Card with User Destination Photo
    if (state.phase === 'DESTINATION_ARRIVED' && state.activeArrivalStop) {
      this.drawArrivalCard(ctx, state.activeArrivalStop, state.activeStopIndex, totalDestinations, state.carCoord, projectToOutput);
    }

    // 7. Finish Celebration Banner
    if (state.phase === 'FINISH_CELEBRATION') {
      this.drawFinishBanner(ctx, state.title, totalDestinations);
    }

    // 8. Bottom progress bar & JabarPleasure watermark
    const botGrad = ctx.createLinearGradient(0, outH - 120, 0, outH);
    botGrad.addColorStop(0, 'rgba(11, 15, 25, 0)');
    botGrad.addColorStop(1, 'rgba(11, 15, 25, 0.8)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, outH - 120, outW, 120);

    const barW = outW - 96;
    const barX = 48;
    const barY = outH - 64;
    drawRoundedRect(ctx, barX, barY, barW, 8, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fill();

    const fillW = Math.max(8, barW * Math.max(0, Math.min(1, state.progressRatio)));
    drawRoundedRect(ctx, barX, barY, fillW, 8, 4);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, '#4941EC');
    barGrad.addColorStop(1, '#60CE9F');
    ctx.fillStyle = barGrad;
    ctx.fill();

    ctx.save();
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.textAlign = 'center';
    ctx.fillText('JabarPleasure • 3D Travel Timelapse', outW / 2, outH - 32);
    ctx.restore();
  }

  private drawArrivalCard(
    ctx: CanvasRenderingContext2D,
    stop: TimelapseStop,
    stopIndex: number,
    totalDestinations: number,
    carCoord: [number, number] | null,
    projectToOutput: (coord: [number, number]) => { x: number; y: number }
  ): void {
    const outW = this.width;
    const outH = this.height;

    const firstPhoto = Array.isArray(stop.media)
      ? stop.media.find((m) => m.type !== 'video' && m.url)
      : undefined;
    const preloadedImg = firstPhoto?.url ? this.imageCache.get(firstPhoto.url) : undefined;
    const mediaCount = Array.isArray(stop.media) ? stop.media.length : 0;

    const cardW = Math.min(520, outW - 80);
    const photoH = preloadedImg ? 220 : 0;
    const headerH = preloadedImg ? 0 : 72;
    const bodyH = 124;
    const cardH = photoH + headerH + bodyH;

    const anchorPt = carCoord ? projectToOutput(carCoord) : { x: outW / 2, y: outH * 0.56 };
    const cardX = (outW - cardW) / 2;
    const cardY = Math.max(140, Math.min(outH - cardH - 130, anchorPt.y - cardH - 42));

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;

    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
    ctx.fill();
    ctx.restore();

    // Clip card content inside rounded rect
    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.clip();

    if (preloadedImg) {
      // Draw cover-fitted user destination photo
      const imgAspect = preloadedImg.naturalWidth / preloadedImg.naturalHeight;
      const boxAspect = cardW / photoH;
      let sx = 0;
      let sy = 0;
      let sw = preloadedImg.naturalWidth;
      let sh = preloadedImg.naturalHeight;

      if (imgAspect > boxAspect) {
        sw = preloadedImg.naturalHeight * boxAspect;
        sx = (preloadedImg.naturalWidth - sw) / 2;
      } else {
        sh = preloadedImg.naturalWidth / boxAspect;
        sy = (preloadedImg.naturalHeight - sh) / 2;
      }

      try {
        ctx.drawImage(preloadedImg, sx, sy, sw, sh, cardX, cardY, cardW, photoH);
      } catch {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(cardX, cardY, cardW, photoH);
      }

      // Photo gradient scrim
      const scrim = ctx.createLinearGradient(cardX, cardY, cardX, cardY + photoH);
      scrim.addColorStop(0, 'rgba(0,0,0,0.35)');
      scrim.addColorStop(0.55, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, 'rgba(0,0,0,0.75)');
      ctx.fillStyle = scrim;
      ctx.fillRect(cardX, cardY, cardW, photoH);

      // Media count badge (top-left)
      const mediaBadgeText = `${mediaCount} foto`;
      ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
      const mbW = ctx.measureText(mediaBadgeText).width + 24;
      drawRoundedRect(ctx, cardX + 16, cardY + 16, mbW, 30, 10);
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fill();
      ctx.fillStyle = '#60CE9F';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(mediaBadgeText, cardX + 28, cardY + 31);

      // Stop pill (top-right)
      const stopLabel = `Stop ${Math.max(1, stopIndex)}/${totalDestinations}`;
      const sbW = ctx.measureText(stopLabel).width + 24;
      drawRoundedRect(ctx, cardX + cardW - sbW - 16, cardY + 16, sbW, 30, 10);
      ctx.fillStyle = 'rgba(73, 65, 236, 0.92)';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(stopLabel, cardX + cardW - sbW - 4, cardY + 31);

      // Caption at bottom of photo
      if (firstPhoto?.caption) {
        ctx.font = '500 17px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.textAlign = 'left';
        ctx.fillText(
          truncateText(ctx, `"${firstPhoto.caption}"`, cardW - 36),
          cardX + 18,
          cardY + photoH - 18
        );
      }
    } else {
      // Compact indigo header when no photo available
      const headGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
      headGrad.addColorStop(0, '#EEF2FF');
      headGrad.addColorStop(1, '#E0E7FF');
      ctx.fillStyle = headGrad;
      ctx.fillRect(cardX, cardY, cardW, headerH);

      ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#4941EC';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        truncateText(ctx, stop.category || 'Destinasi Wisata', cardW - 140),
        cardX + 24,
        cardY + 26
      );

      ctx.font = '500 15px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#6B7280';
      ctx.fillText(`Pemberhentian ke-${Math.max(1, stopIndex)}`, cardX + 24, cardY + 50);

      const stopLabel = `${Math.max(1, stopIndex)}/${totalDestinations}`;
      ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
      const sbW = ctx.measureText(stopLabel).width + 24;
      drawRoundedRect(ctx, cardX + cardW - sbW - 20, cardY + 20, sbW, 32, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = '#4941EC';
      ctx.textAlign = 'center';
      ctx.fillText(stopLabel, cardX + cardW - sbW / 2 - 20, cardY + 37);
    }

    // Card Body
    const bodyY = cardY + photoH + headerH;

    // "Sudah Sampai" pill
    drawRoundedRect(ctx, cardX + 24, bodyY + 18, 136, 30, 8);
    ctx.fillStyle = '#ECFDF5';
    ctx.fill();
    ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#10B981';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('✓ Sudah Sampai', cardX + 36, bodyY + 34);

    // Destination Name
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#111827';
    ctx.fillText(truncateText(ctx, stop.name, cardW - 48), cardX + 24, bodyY + 80);

    // Bottom accent stripe
    const stripeGrad = ctx.createLinearGradient(cardX, cardY + cardH - 6, cardX + cardW, cardY + cardH - 6);
    stripeGrad.addColorStop(0, '#4941EC');
    stripeGrad.addColorStop(1, '#60CE9F');
    ctx.fillStyle = stripeGrad;
    ctx.fillRect(cardX, cardY + cardH - 6, cardW, 6);

    ctx.restore();

    // Speech bubble caret pointing toward car
    const caretX = Math.max(cardX + 36, Math.min(cardX + cardW - 36, anchorPt.x));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(caretX - 14, cardY + cardH);
    ctx.lineTo(caretX + 14, cardY + cardH);
    ctx.lineTo(caretX, cardY + cardH + 14);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
    ctx.fill();
    ctx.restore();
  }

  private drawFinishBanner(
    ctx: CanvasRenderingContext2D,
    title: string,
    totalDestinations: number
  ): void {
    const outW = this.width;
    const outH = this.height;
    const cardW = Math.min(540, outW - 80);
    const cardH = 190;
    const cardX = (outW - cardW) / 2;
    const cardY = outH - cardH - 120;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 24;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(17, 24, 39, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(96, 206, 159, 0.5)';
    ctx.stroke();

    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#60CE9F';
    ctx.fillText('PERJALANAN SELESAI', outW / 2, cardY + 46);

    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(truncateText(ctx, title || 'Jejak Perjalanan Jawa Barat', cardW - 48), outW / 2, cardY + 94);

    ctx.font = '500 18px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillText(`${totalDestinations} Destinasi Berhasil Dikunjungi`, outW / 2, cardY + 138);
    ctx.restore();
  }

  public async stopAndDownload(title: string): Promise<{ filename: string; mimeType: string }> {
    this.isRecording = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const recorder = this.recorder;
    if (!recorder) {
      this.cleanup();
      throw new Error('Perekaman belum dimulai.');
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      const handleStop = () => {
        const mimeType = recorder.mimeType || this.format.mimeType || 'video/webm';
        const outputBlob = new Blob(this.chunks, { type: mimeType });
        resolve(outputBlob);
      };

      const handleError = () => {
        reject(new Error('Terjadi kesalahan saat menyelesaikan rekaman video.'));
      };

      if (recorder.state === 'inactive') {
        handleStop();
        return;
      }

      recorder.addEventListener('stop', handleStop, { once: true });
      recorder.addEventListener('error', handleError, { once: true });
      try {
        recorder.stop();
      } catch (err) {
        reject(err);
      }
    });

    const resolvedMime = blob.type || this.format.mimeType || 'video/webm';
    const ext: 'mp4' | 'webm' = resolvedMime.includes('mp4') ? 'mp4' : 'webm';
    const filename = `timelapse-${slugifyFilename(title)}.${ext}`;

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

    this.cleanup();
    return { filename, mimeType: resolvedMime };
  }

  public cancel(): void {
    this.isRecording = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanup();
  }

  private cleanup(): void {
    try {
      this.options.map.off('render', this.handleMapRender);
    } catch {
      // ignore if map already removed
    }
    if (this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.recorder = null;
    this.chunks = [];
    this.hasMapSnapshot = false;
    this.useReadPixelsFallback = false;
    this.hasCheckedMapReadback = false;
  }
}
