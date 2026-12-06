import { kvGet, kvSet } from './storage.js';

// Smart materials: a stack of procedural layers applied as one group (masked to the selection if any).
// Each item: { type: 'gen'|'adjust', gen|adj, name?, params?, blend?, opacity?, mask? }
export const SMART_MATERIALS = [
  { id: 'rusty-mil', name: 'Metal militar enferrujado', icon: 'shield', items: [
    { type: 'gen', gen: 'fill', name: 'Pintura verde', params: { color: '#4b5238' } },
    { type: 'gen', gen: 'grunge', params: { color: '#2e3322', amount: 0.45, scale: 6 }, opacity: 0.5 },
    { type: 'gen', gen: 'edgewear', params: { color: '#9aa0a3', width: 0.22 } },
    { type: 'gen', gen: 'dirt', params: { amount: 0.4 } },
    { type: 'gen', gen: 'rust', params: { amount: 0.22 } },
  ] },
  { id: 'chipped-red', name: 'Metal pintado lascado', icon: 'paint-bucket', items: [
    { type: 'gen', gen: 'hdr', name: 'Metal por baixo', params: { env: 'industrial', tint: '#b7bcc2', blur: 0.35 } },
    { type: 'gen', gen: 'fill', name: 'Tinta vermelha', params: { color: '#7a2219' } },
    { type: 'gen', gen: 'peel', params: { amount: 0.25, under: '#8f959b', rim: '#c9503c' } },
    { type: 'gen', gen: 'edgewear', params: { color: '#c4c7ca', width: 0.15 } },
    { type: 'gen', gen: 'dirt', params: { amount: 0.3 } },
  ] },
  { id: 'brushed-steel', name: 'Aço escovado', icon: 'gem', items: [
    { type: 'gen', gen: 'hdr', params: { env: 'studio', tint: '#c8ced6', blur: 0.3 } },
    { type: 'gen', gen: 'metal', params: { streaks: 1.2 }, opacity: 0.45, blend: 4 },
    { type: 'gen', gen: 'brushed', params: { mode: 0, density: 120 }, opacity: 0.6 },
    { type: 'gen', gen: 'diag', params: { freq: 2.2, width: 0.2 }, opacity: 0.5 },
    { type: 'gen', gen: 'scratches', params: { density: 0.35 }, opacity: 0.6 },
  ] },
  { id: 'gold', name: 'Latão / ouro', icon: 'crown', items: [
    { type: 'gen', gen: 'hdr', params: { env: 'desert', tint: '#d8a945', blur: 0.2, exposure: 1.3 } },
    { type: 'gen', gen: 'dirt', params: { color: '#3b2a12', amount: 0.3 }, opacity: 0.7 },
  ] },
  { id: 'old-wood', name: 'Madeira velha rachada', icon: 'trees', items: [
    { type: 'gen', gen: 'wood', params: { style: 0, planks: 5, weather: 0.7, cracks: 0.6, c1: '#8c7a62', c2: '#5b4a37', plankLen: 1.2 } },
    { type: 'gen', gen: 'edges', params: { width: 0.08 }, opacity: 0.5 },
    { type: 'gen', gen: 'dirt', params: { amount: 0.45 } },
  ] },
  { id: 'fine-wood', name: 'Madeira de coronha (veio fino)', icon: 'trees', items: [
    { type: 'gen', gen: 'wood', params: { style: 1, planks: 0, c1: '#9a5b2e', c2: '#5e3215', c3: '#2c1508', grain: 1.1, fiberS: 110, knots: 0 } },
    { type: 'gen', gen: 'diag', params: { freq: 1.5, width: 0.3, soft: 0.8, color: '#ffe6c8' }, opacity: 0.25 },
    { type: 'gen', gen: 'edgewear', params: { color: '#c08a5a', width: 0.1 } },
  ] },
  { id: 'crate-wood', name: 'Madeira de caixote', icon: 'trees', items: [
    { type: 'gen', gen: 'wood', params: { planks: 6 } },
    { type: 'gen', gen: 'edges', params: { width: 0.1 }, opacity: 0.6 },
    { type: 'gen', gen: 'dirt', params: { amount: 0.35 } },
  ] },
  { id: 'canvas', name: 'Lona militar', icon: 'grid-3x3', items: [
    { type: 'gen', gen: 'fabric' },
    { type: 'gen', gen: 'dirt', params: { amount: 0.35, color: '#3a3324' } },
    { type: 'gen', gen: 'dust', params: { amount: 0.3 } },
  ] },
  { id: 'camo-wood', name: 'Camuflagem gasta', icon: 'trees', items: [
    { type: 'gen', gen: 'camo' },
    { type: 'gen', gen: 'edgewear', params: { color: '#7d7a6c', width: 0.18 } },
    { type: 'gen', gen: 'dirt', params: { amount: 0.3 } },
  ] },
  { id: 'concrete', name: 'Concreto', icon: 'brick-wall', items: [
    { type: 'gen', gen: 'fill', params: { color: '#8a8780' } },
    { type: 'gen', gen: 'grunge', params: { type: 3, amount: 0.6, scale: 8 }, opacity: 0.5 },
    { type: 'gen', gen: 'grunge', params: { type: 1, amount: 0.35, scale: 3 }, opacity: 0.5 },
    { type: 'gen', gen: 'dirt', params: { amount: 0.4 } },
    { type: 'gen', gen: 'moss', params: { amount: 0.15 } },
  ] },
  { id: 'old-plastic', name: 'Plástico velho', icon: 'box', items: [
    { type: 'gen', gen: 'fill', params: { color: '#2b2d30' } },
    { type: 'gen', gen: 'scratches', params: { color: '#6d7074', density: 0.4 } },
    { type: 'gen', gen: 'dust', params: { amount: 0.35 } },
  ] },
  { id: 'gunmetal', name: 'Metal de arma (escuro)', icon: 'crosshair', items: [
    { type: 'gen', gen: 'hdr', name: 'Reflexo escuro', params: { env: 'industrial', tint: '#8a929b', blur: 0.4 } },
    { type: 'gen', gen: 'diag', name: 'Reflexo diagonal', params: { freq: 3, width: 0.14, color: '#c3ccd6' }, opacity: 0.45 },
    { type: 'gen', gen: 'edgewear', name: 'Quinas gastas', params: { color: '#b9c0c6', width: 0.12 } },
    { type: 'gen', gen: 'scratches', params: { density: 0.25 }, opacity: 0.45 },
    { type: 'gen', gen: 'dirt', params: { amount: 0.25 }, opacity: 0.7 },
  ] },
  { id: 'painted-metal', name: 'Metal pintado limpo', icon: 'paint-roller', items: [
    { type: 'gen', gen: 'fill', name: 'Tinta', params: { color: '#5a6248' } },
    { type: 'gen', gen: 'edgewear', params: { color: '#a8aeb2', width: 0.1 } },
    { type: 'gen', gen: 'edges', params: { width: 0.08 }, opacity: 0.5 },
  ] },
  { id: 'chrome', name: 'Cromado', icon: 'sparkle', items: [
    { type: 'gen', gen: 'hdr', params: { env: 'studio', tint: '#e8eef4', blur: 0.08, exposure: 1.2 } },
    { type: 'gen', gen: 'diag', params: { freq: 1.6, width: 0.25, soft: 0.2, color: '#ffffff' }, opacity: 0.7 },
  ] },
  { id: 'plastic-color', name: 'Plástico colorido', icon: 'shapes', items: [
    { type: 'gen', gen: 'fill', name: 'Cor do plástico', params: { color: '#a5462f' } },
    { type: 'gen', gen: 'edges', params: { width: 0.07 }, opacity: 0.45 },
    { type: 'gen', gen: 'dust', params: { amount: 0.2 }, opacity: 0.6 },
  ] },
  { id: 'rubber', name: 'Borracha', icon: 'circle', items: [
    { type: 'gen', gen: 'fill', params: { color: '#232325' } },
    { type: 'gen', gen: 'grunge', params: { color: '#3a3a3d', amount: 0.35, scale: 10 }, opacity: 0.45 },
    { type: 'gen', gen: 'dust', params: { amount: 0.4 } },
  ] },
  { id: 'burnt', name: 'Queimado', icon: 'flame', items: [
    { type: 'gen', gen: 'burn', params: { all: 0.45 } },
  ] },
];

// default base material for a material folder, by its name
export const FOLDER_DEFAULTS = { Madeira: 'crate-wood', Metal: 'gunmetal', 'Plástico': 'old-plastic', Borracha: 'rubber', Tecido: 'canvas', Pintura: 'painted-metal' };

export async function userMaterials() { try { return (await kvGet('smartmats')) || []; } catch { return []; } }
export async function saveUserMaterial(m) { const list = await userMaterials(); list.push(m); await kvSet('smartmats', list); }
export async function deleteUserMaterial(id) { const list = (await userMaterials()).filter((m) => m.id !== id); await kvSet('smartmats', list); }
