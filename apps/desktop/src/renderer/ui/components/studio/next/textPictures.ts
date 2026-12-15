import {
  filmSpans,
  STUDIO_EXPORT_SIZES,
  voiceCaptionLines,
  type StudioExportOptions,
  type StudioTextPicture,
  type StudioTextPictures,
  type StudioTrack,
  type TextStyle,
  type TrackText,
} from '../../../../../shared/studio-track.js';
import { studioNext } from './flags';

/**
 * The export's title, captions and end card drawn here, in the editor, as PNGs laid over the film by ffmpeg.
 * Many ffmpeg builds (Homebrew's ffmpeg 8 among them) cannot draw text at all; pictures work with every build
 * and look like the preview. Sizes and places follow the ones ffmpeg uses when it draws the text itself.
 */

type Font = { css: string; size: number };
export type Block = { lines: Array<{ text: string; font: Font; box: boolean }>; step: number[] };

/** One piece of text laid out for a frame: its lines, and where its top sits. */
export type TextLayer = { block: Block; top: number };

/** Measures `text` in `font`; a canvas in the editor, a stand-in in tests. */
export type MeasureText = (text: string, font: string) => number;

const BOX_FILL = 'rgba(0, 0, 0, 0.55)';
const END_CARD_FILL = '#0f1210';
/** The brand kit's end card: night paper, near-white words, the night green for the address. */
const END_CARD_NIGHT = '#0f1312';
const END_CARD_INK = '#eceee9';
const END_CARD_GREEN = '#98c463';

export function monoFamily(): string {
  const family = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() : '';
  return family || 'ui-monospace, Menlo, monospace';
}

let lockup: Promise<HTMLImageElement | null> | null = null;

/** The near-white Antseed lockup from the kit's logo files, loaded once; null where it cannot load. */
export function loadLockup(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  lockup ??= new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = new URL('../../../../assets/v4/logos/antseed-lockup-near-white.svg', import.meta.url).href;
  });
  return lockup;
}

function sansFamily(): string {
  const family = typeof document !== 'undefined' ? getComputedStyle(document.body).fontFamily : '';
  return family || 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
}

function fonts(style: TextStyle, sans: string): { title: (size: number) => Font; body: (size: number) => Font } {
  if (style === 'storybook') {
    return {
      title: (size) => ({ css: `italic 700 ${String(size)}px Georgia, "Times New Roman", serif`, size }),
      body: (size) => ({ css: `italic 600 ${String(size)}px Georgia, "Times New Roman", serif`, size }),
    };
  }
  return {
    title: (size) => ({ css: style === 'bold' ? `900 ${String(size)}px "Arial Black", ${sans}` : `700 ${String(size)}px ${sans}`, size }),
    body: (size) => ({ css: `600 ${String(size)}px ${sans}`, size }),
  };
}

/** Words into lines no wider than `width` (a single long word keeps its own line). */
export function wrapText(text: string, font: string, width: number, measure: MeasureText): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, font) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function blockHeight(block: Block): number {
  return block.step.reduce((sum, step) => sum + step, 0);
}

/** The opening title (and its second line) for a frame of width × height, or null when there is no title. */
export function titleLayer(words: TrackText, width: number, height: number, measure: MeasureText, sans = 'sans-serif'): TextLayer | null {
  const title = words.title.trim();
  if (!title) return null;
  const short = Math.min(width, height);
  const tall = height > width;
  const style = words.style;
  const font = fonts(style, sans);
  const big = Math.round(short * (style === 'bold' ? 0.085 : 0.072));
  const titleFont = font.title(big);
  const subFont = font.body(Math.round(big * 0.48));
  const titleLines = wrapText(title, titleFont.css, width * (tall ? 0.84 : 0.8), measure);
  const subtitle = words.subtitle.trim();
  const subLines = subtitle ? wrapText(subtitle, subFont.css, width * (tall ? 0.84 : 0.8), measure) : [];
  const titleStep = Math.round(big * (style === 'bold' ? 1.55 : 1.22));
  const block: Block = {
    lines: [...titleLines.map((text) => ({ text, font: titleFont, box: style === 'bold' })), ...subLines.map((text) => ({ text, font: subFont, box: false }))],
    step: [
      ...titleLines.map(() => titleStep),
      ...subLines.map((_, index) => Math.round(subFont.size * 1.22) + (index === 0 ? Math.round(big * 0.35) : 0)),
    ],
  };
  return { block, top: (height - blockHeight(block)) / 2 };
}

/** One caption for a frame of width × height. */
export function captionLayer(style: TextStyle, words: string, width: number, height: number, measure: MeasureText, sans = 'sans-serif'): TextLayer {
  const short = Math.min(width, height);
  const tall = height > width;
  const captionFont = fonts(style, sans).body(Math.round(short * (tall ? 0.05 : 0.045)));
  const lines = wrapText(words, captionFont.css, width * 0.86, measure);
  const block: Block = { lines: lines.map((text) => ({ text, font: captionFont, box: true })), step: lines.map(() => Math.round(captionFont.size * 1.55)) };
  return { block, top: tall ? height * 0.7 : height * 0.88 - blockHeight(block) };
}

/** The pieces of text an export with these options shows, laid out for a frame of width × height. */
export function layoutTextPictures(track: StudioTrack, options: StudioExportOptions, measure: MeasureText, sans = 'sans-serif') {
  const shape = options.shape && STUDIO_EXPORT_SIZES[options.shape] ? options.shape : track.aspectRatio;
  const [width, height] = STUDIO_EXPORT_SIZES[shape] ?? STUDIO_EXPORT_SIZES['16:9']!;
  const short = Math.min(width, height);
  const filmSeconds = filmSpans(track, { stills: options.stills === true }).reduce((sum, span) => sum + span.seconds, 0);
  const pieces: Array<{ block: Block; top: number; from: number; to: number; fade: boolean }> = [];

  const titled = options.title !== false && filmSeconds > 0 ? titleLayer(track.text, width, height, measure, sans) : null;
  if (titled) pieces.push({ ...titled, from: 0, to: Math.min(track.text.titleSeconds, filmSeconds), fade: true });

  if (options.captions !== false && track.text.captions && track.sound.voice) {
    for (const line of voiceCaptionLines(track)) {
      if (line.start >= filmSeconds) break;
      pieces.push({ ...captionLayer(track.text.style, line.text, width, height, measure, sans), from: line.start, to: Math.min(line.end, filmSeconds), fade: false });
    }
  }

  // The end card is Antseed's, the same in every text style.
  const endCard = options.endCard === true
    ? { title: { css: `700 ${String(Math.round(short * 0.06))}px ${sans}`, size: Math.round(short * 0.06) }, site: { css: `500 ${String(Math.round(short * 0.036))}px ${sans}`, size: Math.round(short * 0.036) } }
    : null;
  return { width, height, pieces: pieces.filter((piece) => piece.to > piece.from), endCard };
}

function canvas(width: number, height: number): { element: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  return context ? { element, context } : null;
}

function png(element: HTMLCanvasElement): string {
  return element.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

function drawBlock(context: CanvasRenderingContext2D, block: Block, width: number, pad: number): void {
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let y = pad;
  for (const [index, line] of block.lines.entries()) {
    const step = block.step[index]!;
    // The line sits at the bottom of its step: a subtitle's step includes the gap above it.
    const lineHeight = Math.round(line.font.size * (line.box ? 1.55 : 1.22));
    const middle = y + step - lineHeight / 2;
    context.font = line.font.css;
    if (line.box) {
      const textWidth = context.measureText(line.text).width;
      const boxPad = line.font.size * 0.35;
      const boxHeight = line.font.size * 1.32;
      context.save();
      context.fillStyle = BOX_FILL;
      context.beginPath();
      context.roundRect(width / 2 - textWidth / 2 - boxPad, middle - boxHeight / 2, textWidth + boxPad * 2, boxHeight, line.font.size * 0.18);
      context.fill();
      context.restore();
    } else {
      context.shadowColor = 'rgba(0, 0, 0, 0.6)';
      context.shadowBlur = line.font.size / 6;
      context.shadowOffsetY = Math.max(2, line.font.size / 18);
    }
    context.fillStyle = '#fff';
    context.fillText(line.text, width / 2, middle);
    context.shadowColor = 'transparent';
    y += step;
  }
}

/** Draws laid-out text onto a context whose units are the layout's own pixels. */
export function drawLayers(context: CanvasRenderingContext2D, layers: ReadonlyArray<TextLayer | null>, width: number): void {
  for (const layer of layers) {
    if (!layer) continue;
    context.save();
    context.translate(0, layer.top);
    drawBlock(context, layer.block, width, 0);
    context.restore();
  }
}

/** The brand kit's end card for a frame of width × height: the lockup file, one line, the address. */
export function drawEndCard(context: CanvasRenderingContext2D, width: number, height: number, sans: string, mono: string, logo: HTMLImageElement | null): void {
  const short = Math.min(width, height);
  context.fillStyle = END_CARD_NIGHT;
  context.fillRect(0, 0, width, height);
  const logoWidth = width * 0.4;
  const logoHeight = logo && logo.naturalWidth > 0 ? logoWidth * (logo.naturalHeight / logo.naturalWidth) : 0;
  const titleSize = Math.round(short * 0.042);
  const siteSize = Math.round(short * 0.03);
  // The space under the lockup is its own height, so never less than its capitals.
  let y = (height - (logoHeight * 2 + titleSize * 1.5 + siteSize)) / 2;
  if (logo && logoHeight > 0) {
    context.drawImage(logo, (width - logoWidth) / 2, y, logoWidth, logoHeight);
    y += logoHeight * 2;
  }
  context.textAlign = 'center';
  context.textBaseline = 'top';
  context.fillStyle = END_CARD_INK;
  context.font = `500 ${String(titleSize)}px ${sans}`;
  context.fillText('Made with Antseed Studio', width / 2, y);
  context.fillStyle = END_CARD_GREEN;
  context.font = `400 ${String(siteSize)}px ${mono}`;
  context.fillText('antseed.com', width / 2, y + titleSize * 1.5);
}

export type PreviewFrame = { width: number; height: number; measure: MeasureText; sans: string };
export type PreviewPaint = (context: CanvasRenderingContext2D, frame: PreviewFrame) => void;

/** The export frame a preview of this shape stands for: its short side is 1080, as in every export size. */
export function previewFrame(cssWidth: number, cssHeight: number): [number, number] {
  const ratio = cssWidth / cssHeight;
  return ratio >= 1 ? [Math.round(1080 * ratio), 1080] : [1080, Math.round(1080 / ratio)];
}

/**
 * Paints a preview canvas with the export's own drawing code: the canvas is sized to its box, and `paint` draws
 * in export pixels, scaled down to fit. `zoom` above 1 enlarges around the centre, for a small sample.
 */
export function paintPreview(element: HTMLCanvasElement, zoom: number, paint: PreviewPaint): void {
  const cssWidth = element.clientWidth;
  const cssHeight = element.clientHeight;
  const context = element.getContext('2d');
  if (!context || cssWidth <= 0 || cssHeight <= 0) return;
  const ratio = window.devicePixelRatio || 1;
  element.width = Math.round(cssWidth * ratio);
  element.height = Math.round(cssHeight * ratio);
  const [width, height] = previewFrame(cssWidth, cssHeight);
  const scale = (element.width / width) * zoom;
  context.setTransform(scale, 0, 0, scale, (element.width - width * scale) / 2, (element.height - height * scale) / 2);
  const measure: MeasureText = (text, font) => {
    context.font = font;
    return context.measureText(text).width;
  };
  paint(context, { width, height, measure, sans: sansFamily() });
}

/**
 * The export's text as pictures, or null when the export shows no text or this window cannot draw (the export
 * then asks ffmpeg to draw the text itself).
 */
export async function drawTextPictures(track: StudioTrack, options: StudioExportOptions): Promise<StudioTextPictures | null> {
  if (typeof document === 'undefined') return null;
  const probe = canvas(1, 1);
  if (!probe) return null;
  const sans = sansFamily();
  const measure: MeasureText = (text, font) => {
    probe.context.font = font;
    return probe.context.measureText(text).width;
  };
  const layout = layoutTextPictures(track, options, measure, sans);
  if (layout.pieces.length === 0 && !layout.endCard) return null;
  const used = new Set([...layout.pieces.flatMap((piece) => piece.block.lines.map((line) => line.font.css)), ...(layout.endCard ? [layout.endCard.title.css, layout.endCard.site.css] : [])]);
  await Promise.all([...used].map((font) => document.fonts.load(font).catch(() => undefined)));
  await document.fonts.ready;

  const layers: StudioTextPicture[] = [];
  for (const piece of layout.pieces) {
    const biggest = Math.max(...piece.block.lines.map((line) => line.font.size));
    const pad = Math.round(biggest * 0.6);
    const top = Math.max(0, Math.round(piece.top) - pad);
    const height = Math.min(layout.height - top, Math.round(blockHeight(piece.block)) + pad * 2);
    const drawn = canvas(layout.width, height);
    if (!drawn) return null;
    drawBlock(drawn.context, piece.block, layout.width, Math.round(piece.top) - top);
    layers.push({ png: png(drawn.element), x: 0, y: top, from: Math.round(piece.from * 100) / 100, to: Math.round(piece.to * 100) / 100, fade: piece.fade });
  }

  let endCard: string | null = null;
  if (layout.endCard) {
    const drawn = canvas(layout.width, layout.height);
    if (!drawn) return null;
    const { context } = drawn;
    if (studioNext('design')) {
      const mono = monoFamily();
      await Promise.all([document.fonts.load(`500 40px ${sans}`), document.fonts.load(`400 40px ${mono}`)].map((loading) => loading.catch(() => undefined)));
      drawEndCard(context, layout.width, layout.height, sans, mono, await loadLockup());
    } else {
      context.fillStyle = END_CARD_FILL;
      context.fillRect(0, 0, layout.width, layout.height);
      context.textAlign = 'center';
      context.fillStyle = '#fff';
      context.textBaseline = 'middle';
      context.font = layout.endCard.title.css;
      context.fillText('Made with Antseed Studio', layout.width / 2, layout.height / 2 - layout.height * 0.03);
      context.textBaseline = 'top';
      context.font = layout.endCard.site.css;
      context.fillStyle = 'rgba(255, 255, 255, 0.78)';
      context.fillText('antseed.com', layout.width / 2, layout.height / 2 + layout.height * 0.04);
    }
    endCard = png(drawn.element);
  }
  return { width: layout.width, height: layout.height, layers, endCard };
}
