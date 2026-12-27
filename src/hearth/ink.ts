import type { Ink } from './game.ts';

export const tau = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function glow(c: Ink, x: number, y: number, radius: number, color: string) {
  const g = c.createRadialGradient(x,y,0,x,y,radius);
  g.addColorStop(0,color); g.addColorStop(1,'transparent');
  c.fillStyle=g; c.fillRect(x-radius,y-radius,radius*2,radius*2);
}

export function circle(c: Ink, x: number, y: number, radius: number, fill: string, stroke?: string, width=2) {
  c.beginPath(); c.arc(x,y,radius,0,tau); c.fillStyle=fill; c.fill();
  if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.stroke(); }
}

/** Four-point glint on gold leaf. */
export function glint(c: Ink, x: number, y: number, r: number, color='#fff3bd') {
  c.beginPath();
  c.moveTo(x,y-r); c.quadraticCurveTo(x,y,x+r*.72,y);
  c.quadraticCurveTo(x,y,x,y+r); c.quadraticCurveTo(x,y,x-r*.72,y);
  c.quadraticCurveTo(x,y,x,y-r); c.fillStyle=color; c.fill();
}

export function label(c: Ink, text: string, x: number, y: number, size=24, color='#fff0cb', width=570) {
  c.save();
  c.textAlign='center'; c.textBaseline='middle';
  c.font='700 '+size+'px "Alegreya Sans", sans-serif';
  c.strokeStyle='#0a0d1fdf'; c.lineWidth=5; c.lineJoin='round'; c.strokeText(text,x,y,width);
  c.fillStyle=color; c.fillText(text,x,y,width); c.restore();
}
