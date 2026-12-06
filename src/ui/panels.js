import { h, icon, ib, slider, select, seg, toggle, popover, menu, modal, toast, pickFile, closePop, arrangeSections } from './dom.js';
import { ColorPicker, miniPicker } from './color.js';
import { curveEditor, CURVE_PRESETS } from './curve.js';
import { BRUSH_PRESETS, brushPreview, registerCustomAlpha } from '../engine/brushes.js';
import { GENERATORS, GEN_ORDER, MASK_ORDER, EDGE_PARAMS, EDGE_GENS, RELIEF_PARAMS, NO_RELIEF, defaultParams } from '../engine/generators.js';
import { BLEND_MODES } from '../engine/glsl.js';
import { ENV_PRESETS } from '../engine/env.js';
import { ADJUSTMENTS, ADJ_ORDER, FX_ORDER, adjDefaults } from '../engine/adjust.js';
import { xfOf, XF_DEFAULT } from '../engine/texset.js';
import { textPanel } from './text.js';
import { SMART_MATERIALS } from '../engine/smartmat.js';
import { PARTICLE_PRESETS } from '../engine/particles.js';
import { brushColorCanvas, brushCanvas } from '../engine/brushes.js';

const LOGO = `<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="#12191c" stroke="#24363b"/><rect x="6" y="13" width="3" height="5" fill="#1b9fbf"/><rect x="9" y="10" width="3" height="8" fill="#38c6d6"/><rect x="12" y="7" width="3" height="11" fill="#6fe8de"/><rect x="15" y="5" width="3" height="3" fill="#d4fff9"/></svg>`;

export function buildUI(A) {
  const U = { thumbsDirty: true };
  const $ = (sel) => document.querySelector(sel);

  // ================= TOP BAR =================
  const undoB = ib('undo-2', 'Desfazer|Ctrl+Z', () => A.undo());
  const redoB = ib('redo-2', 'Refazer|Ctrl+Shift+Z', () => A.redo());
  const layoutSeg = h('div.grp', {},
    ib('box', 'Só 3D|1', () => A.setLayout('3d'), { 'data-l': '3d' }),
    ib('columns-2', '3D + UV lado a lado|2', () => A.setLayout('split'), { 'data-l': 'split' }),
    ib('square-dashed-mouse-pointer', 'Só textura (UV)|3', () => A.setLayout('2d'), { 'data-l': '2d' }));
  const litB = ib('sun', 'Visualização: sem luz (textura pura) → luz → modo AC (luz simples do jogo)|L', () => { A.cycleLit(); });
  const wireB = ib('grid-3x3', 'Mostrar wireframe|W', () => { A.viewport.mode.wire = !A.viewport.mode.wire; A.viewport.needsRender = true; U.refreshView(); });
  const pixB = ib('grid-2x2', 'Pixels nítidos (sem filtro)|P', () => { A.tex.setNearestView(!A.tex.nearestView); U.refreshView(); });
  const mapB = ib('layers-2', 'Ver mapa: cor final, AO ou bordas', (e) => menu(e.currentTarget, [
    { icon: 'image', label: 'Cor final', run: () => { A.viewport.mode.mapView = 0; A.viewport.needsRender = true; U.refreshView(); } },
    { icon: 'circle-dot', label: 'Oclusão (AO)', run: () => { A.viewport.mode.mapView = 1; A.viewport.needsRender = true; U.refreshView(); } },
    { icon: 'square-dashed', label: 'Bordas (quina/cavidade)', run: () => { A.viewport.mode.mapView = 2; A.viewport.needsRender = true; U.refreshView(); } },
  ]));
  const grayB = ib('contrast', 'Ver em preto e branco (checar valores)|V', () => A.toggleGray());
  const retroB = ib('gamepad-2', 'Prévia retrô (resolução/paleta da saída)', () => { A.tex.retro.enabled = !A.tex.retro.enabled; A.tex.makeDisplay(); A.tex.dirty = true; U.refreshView(); U.refreshOutput(); });
  const projName = h('div.projname');
  const saveState = h('div.savestate');
  const top = h('header.topbar', {},
    h('div.logo', { html: LOGO + `<b>Paint<i>Retro</i></b><small title="versão ${__APP_VERSION__}">v${__APP_VERSION__.slice(2, 8)}</small>` }),
    h('div.grp', {},
      ib('folder-open', 'Abrir modelo (OBJ, FBX, GLB)|Ctrl+O', () => A.openModelDialog()),
      ib('file-box', 'Abrir projeto .paintretro', () => A.openProjectDialog()),
      ib('save', 'Salvar projeto|Ctrl+S', () => A.saveProject()),
      ib('save-all', 'Salvar como…|Ctrl+Shift+S', () => A.saveProject(true)),
      ib('history', 'Versões salvas', () => A.showVersions())),
    h('div.grp', {}, undoB, redoB),
    layoutSeg,
    h('div.grp', {}, litB, grayB, wireB, pixB, mapB, retroB),
    h('button.btn.ghost', { onclick: () => A.openForge(), tip: 'Editor de nós de shapes procedurais' }, icon('hammer'), 'Forja'),
    (U.recB = ib('video', 'Gravar vídeo do processo (viewport)', () => A.toggleRecord())),
    h('div.spacer'),
    (U.updB = h('button.btn.primary.pulse', { style: { display: 'none' }, onclick: () => A.applyUpdate?.(), tip: 'Instala a nova versão (seu trabalho é salvo e recuperado automaticamente)' }, icon('refresh-cw'), 'Atualizar')),
    (U.instB = h('button.btn.ghost', { style: { display: 'none' }, onclick: () => A.installApp?.(), tip: 'Instalar como aplicativo no Windows (abre em janela própria, funciona offline)' }, icon('monitor-down'), 'Instalar app')),
    saveState, projName,
    (U.fsB = ib('maximize', 'Tela cheia|F11', () => A.toggleFullscreen?.())),
    ib('keyboard', 'Atalhos', () => showKeys()),
    h('button.btn.primary', { onclick: () => U.openExport(), tip: 'Exportar textura|Ctrl+E' }, icon('download'), 'Exportar'));

  // ================= TOOLBAR =================
  const tools = [
    ['brush', 'paintbrush', 'Pincel|B'], ['eraser', 'eraser', 'Borracha|E'], ['fill', 'paint-bucket', 'Balde: preenche a peça clicada (Shift: seleção)|G'],
    ['stamp', 'sticker', 'Carimbo/Decal: clique e arraste (tamanho + rotação)|K'], ['clone', 'stamp', 'Clonar (Alt+clique = origem)|S'], ['blur', 'droplet', 'Desfocar/suavizar pintura|R'],
    ['gradient', 'blend', 'Gradiente (cor 1 → cor 2)|D'], ['particles', 'droplets', 'Partículas com gravidade: escorrido, chuva, respingo, poeira|J'], ['picker', 'pipette', 'Conta-gotas|I'], ['select', 'mouse-pointer-click', 'Selecionar / isolar peças (duplo clique isola)|Q'],
  ];
  const toolBtns = {};
  const symB = ib('flip-horizontal-2', 'Simetria no eixo X|M', () => { A.S.sym = !A.S.sym; U.refreshTools(); });
  const restrictB = ib('scan-eye', 'Pintar só nas peças selecionadas', () => { A.S.restrict = !A.S.restrict; A.updateParts(); U.refreshTools(); U.refreshParts(); if (A.S.restrict && !A.anySelected()) toast('Selecione peças com a ferramenta Q para limitar a pintura.'); });
  const c1 = h('div.c.c1', { tip: 'Cor principal (clique para editar)', onclick: () => U.setLeftTab('brush') });
  const c2 = h('div.c.c2', { tip: 'Cor secundária|X troca', onclick: () => A.swapColors() });
  const toolbar = h('nav.toolbar', {},
    tools.map(([id, ic, tip]) => (toolBtns[id] = ib(ic, tip, () => A.setTool(id)))),
    ib('type', 'Texto projetado|T', () => { A.setTool('stamp'); U.setLeftTab('text'); }),
    ib('hammer', 'Forja: shapes procedurais por nós (rebites, parafusos, painéis…)|F2', () => A.openForge()),
    h('hr'), symB, restrictB, h('hr'),
    h('div.swatches', {}, c2, c1),
    ib('arrow-left-right', 'Trocar cores|X', () => A.swapColors(), { class: 'sm' }));

  // ================= LEFT PANEL =================
  const leftTabs = [['brush', 'paintbrush', 'Pincel'], ['text', 'type', 'Texto'], ['gen', 'sparkles', 'Geradores'], ['lib', 'library', 'Texturas'], ['parts', 'boxes', 'Peças'], ['out', 'gamepad-2', 'Saída']];
  const tabBtns = {}; const tabBodies = {};
  const leftBody = h('div.scroll');
  const left = h('aside.leftpanel', {}, h('div.tabs', {}, leftTabs.map(([id, ic, label]) => (tabBtns[id] = h('button.tab', { onclick: () => U.setLeftTab(id) }, icon(ic), label)))), leftBody);
  U.setLeftTab = (id) => { A.S.leftTab = id; Object.entries(tabBtns).forEach(([k, b]) => b.classList.toggle('on', k === id)); leftBody.innerHTML = ''; const body = tabBodies[id](); leftBody.append(body); arrangeSections(body, 'left-' + id, id === 'brush' ? ['Biblioteca', 'Cor', 'Pincel'] : []); };

  // ---- texture library tab ----
  tabBodies.lib = () => {
    const body = h('div');
    const thumb = (ref, name, it) => {
      const cv = h('canvas.texthumb', { width: 120, height: 120 });
      const b = h('button.texitem', { onclick: (e) => A.texMenu(e.currentTarget, ref, it), tip: it?.kind === 'decal' ? 'Decalque com transparência' : 'Textura sem emenda (tileável)' }, cv, h('span', {}, name));
      // generated lazily, one at a time, so the panel opens instantly
      queue.push(async () => { const c = await refCanvasFn(ref); if (c) { const x = cv.getContext('2d'); if (it?.kind === 'decal' || ref.startsWith('lib:grate')) { x.fillStyle = '#2a2d33'; x.fillRect(0, 0, 120, 120); x.fillStyle = '#3a3e45'; for (let i = 0; i < 120; i += 15) for (let j = (i / 15) % 2 * 15; j < 120; j += 30) x.fillRect(i, j, 15, 15); } x.drawImage(c, 0, 0, 120, 120); } });
      return b;
    };
    const queue = []; const run = () => { const f = queue.shift(); if (!f) return; f().finally(() => setTimeout(run, 0)); };
    const refCanvasFn = (ref) => A.texRefCanvas(ref);
    body.append(h('div.sec', {}, h('div.sec-h', {}, icon('folder-heart'), 'Minhas texturas'),
      h('div.hint', { style: { marginBottom: '8px' } }, 'Importe fotos ou texturas suas (PNG/JPG, com ou sem transparência). Ficam guardadas neste navegador e vão junto no arquivo do projeto.'),
      (U.userTexGrid = h('div.texgrid')),
      h('div.chips', { style: { marginTop: '8px' } }, h('button.chip', { onclick: () => A.importUserTexture() }, icon('upload'), 'Importar textura'))));
    A.texUserList().then((list) => { A._userTexNames = Object.fromEntries(list.map((t) => [t.id, t.name])); for (const t of list) U.userTexGrid.append(thumb('user:' + t.id, t.name, { kind: 'tile', name: t.name })); run(); });
    for (const cat of A.texCats()) {
      const items = A.texLibItems().filter((t) => t.cat === cat);
      body.append(h('div.sec', {}, h('div.sec-h', {}, icon(cat === 'Tiros' ? 'crosshair' : cat === 'Decalques' ? 'sticker' : 'grid-2x2'), cat),
        h('div.texgrid', {}, items.map((t) => thumb('lib:' + t.id, t.name, t)))));
    }
    body.append(h('div.hint', { style: { margin: '8px 12px 16px' } }, 'Texturas: "Aplicar no modelo" usa projeção triplanar (sem cortes de UV). Decalques e tiros: carimbe no modelo ou posicione na UV.'));
    setTimeout(run, 30);
    return body;
  };
  U.refreshTexLib = () => { if (A.S.leftTab === 'lib') U.setLeftTab('lib'); };

  // ---- brush tab ----
  let brushSliders = {}; let presetEls = {};
  tabBodies.brush = () => {
    const cp = new ColorPicker({ value: A.S.color, onChange: (v) => A.setColor(v) });
    U.colorPicker = cp;
    const B = A.S.brush;
    const mk = (key, o) => (brushSliders[key] = slider({ ...o, value: B[key], onInput: (v) => { B[key] = v; A.brushChanged(); } }));
    const pchip = (key, label, ic) => { const c = h('button.chip', { onclick: () => { B[key] = !B[key]; c.classList.toggle('on', B[key]); A.brushChanged(); } }, icon(ic), label); c.classList.toggle('on', !!B[key]); return c; };
    const follow = toggle('Seguir direção do traço', B.angleMode === 1, (v) => { B.angleMode = v ? 1 : 0; A.brushChanged(); }, 'route');
    const lib = h('div.blib', {}, BRUSH_PRESETS.map((p) => {
      const it = h('div.bitem', { onclick: () => { A.applyPreset(p.id); U.setLeftTab('brush'); }, tip: p.name }, brushPreview(p), h('span', {}, p.name));
      presetEls[p.id] = it; it.classList.toggle('on', B.presetId === p.id); return it;
    }));
    return h('div', {},
      h('div.sec', {}, h('div.sec-h', {}, icon('palette'), 'Cor'), cp.el),
      h('div.sec', {}, h('div.sec-h', {}, icon('paintbrush'), 'Pincel', h('div.spacer'), ib('image-plus', 'Importar alpha de pincel (PNG preto e branco)', async () => {
        const f = await pickFile('image/*'); if (!f) return; const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
        const id = 'custom-' + Date.now(); registerCustomAlpha(id, img); A.S.brush.alpha = id; A.S.brush.presetId = id; A.brushChanged(); toast('Pincel personalizado carregado', 'ok'); U.setLeftTab('brush');
      }, { class: 'sm' })),
      h('div.field', {}, h('label', {}, 'Projeção no modelo'), seg([['Tela', 'screen', 'monitor', 'Projeta da tela (rápido, solto)'], ['Superfície', 'surface', 'layers-3', 'Deita o pincel na face e segue a angulação dela']], B.projection || 'screen', (v) => { B.projection = v; A.brushChanged(); })),
      toggle('Tamanho fixo no modelo (independe do zoom)', !!B.worldSize, (v) => { B.worldSize = v; A.brushChanged(); }, 'ruler'),
      h('div', { style: { height: '8px' } }),
      mk('size', { label: 'Tamanho', icon: 'circle', min: 1, max: 800, step: 1, unit: ' px', curve: 2.2 }),
      mk('flow', { label: 'Fluxo', icon: 'droplet', min: 0.01, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
      mk('opacity', { label: 'Opacidade', icon: 'contrast', min: 0.01, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
      B.alpha === 'round' ? mk('hardness', { label: 'Dureza', icon: 'circle-dot', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }) : null,
      mk('spacing', { label: 'Espaçamento', icon: 'more-horizontal', min: 0.01, max: 2, step: 0.01, fmt: (v) => Math.round(v * 100) + '%', curve: 2 }),
      mk('smoothing', { label: 'Estabilizador', icon: 'spline', min: 0, max: 0.95, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' })),
      h('div.sec', {}, h('div.sec-h', {}, icon('pen-tool'), 'Pressão da caneta'),
        h('div.pressure', {}, pchip('pressureSize', 'Tamanho', 'circle'), pchip('pressureFlow', 'Fluxo', 'droplet'), pchip('pressureOpacity', 'Opacid.', 'contrast')),
        mk('minSize', { label: 'Tamanho mínimo', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        h('div.field', { style: { marginTop: '8px' } }, h('label', {}, 'Curva de pressão (arraste os pontos)'), (U.curveEl = curveEditor(B.pcurve || [0.25, 0.25, 0.75, 0.75], (c) => { B.pcurve = c; A.brushChanged(); }))),
        h('div.chips', {}, CURVE_PRESETS.map(([n, c]) => h('button.chip', { onclick: () => { B.pcurve = c.slice(); U.curveEl.set(c); A.brushChanged(); } }, n))),
        h('div', { style: { height: '8px' } }),
        toggle('Inclinação da caneta gira o pincel', !!B.tiltAngle, (v) => { B.tiltAngle = v; }, 'pen-line'),
        toggle('Inclinação achata o pincel', !!B.tiltRound, (v) => { B.tiltRound = v; }, 'pen-line'),
        toggle('Rotação (Art Pen) gira o pincel', !!B.twistAngle, (v) => { B.twistAngle = v; }, 'rotate-3d'),
        h('div.hint', { style: { marginTop: '6px' } }, 'Ponta de borracha da Wacom apaga automaticamente.')),
      h('div.sec', {}, h('div.sec-h', {}, icon('sun'), 'Luz estilizada no pincel'),
        h('div.hint', { style: { marginBottom: '8px' } }, 'Cria uma camada de luz cel-shading com máscara: o pincel só define onde ela aparece, o visual fica limpo.'),
        h('div.chips', {}, h('button.chip', { onclick: () => A.quickLight('light') }, icon('sun'), 'Pintar luz'), h('button.chip', { onclick: () => A.quickLight('shadow') }, icon('moon'), 'Pintar sombra')),
        h('div', { style: { height: '8px' } }),
        toggle('Pixel perfeito (sem anti-alias, encaixa nos texels no 2D)', !!B.pixel, (v) => { B.pixel = v; A.brushChanged(); }, 'grid-2x2')),
      h('div.sec', {}, h('div.sec-h', {}, icon('wand-sparkles'), 'Pincel inteligente'),
        h('div.field', {}, h('label', {}, 'Pintar só em'), seg([['Tudo', 0], ['Quinas', 1], ['Cavid.', 2], ['Topo', 3], ['Sombra', 4]], B.smart || 0, (v) => { B.smart = v; A.brushChanged(); })),
        mk('smartTh', { label: 'Limite', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('smartSoft', { label: 'Suavidade', min: 0, max: 0.5, step: 0.01, fmt: (v) => Math.round(v * 200) + '%' }),
        toggle('Inverter (evitar essas áreas)', !!B.smartInv, (v) => { B.smartInv = v; A.brushChanged(); }, 'arrow-left-right')),
      h('div.sec', {}, h('div.sec-h', {}, icon('palette'), 'Variação de cor por traço'),
        mk('hueJ', { label: 'Matiz', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('satJ', { label: 'Saturação', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('valJ', { label: 'Valor (claro/escuro)', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' })),
      h('div.sec', {}, h('div.sec-h', {}, icon('shuffle'), 'Forma e variação'),
        follow,
        mk('angle', { label: 'Ângulo', icon: 'rotate-cw', min: -180, max: 180, step: 1, unit: '°' }),
        mk('roundness', { label: 'Achatamento', icon: 'ellipsis', min: 0.05, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('angleJitter', { label: 'Variar ângulo', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('sizeJitter', { label: 'Variar tamanho', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('flowJitter', { label: 'Variar fluxo', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('scatter', { label: 'Espalhar', min: 0, max: 2, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('grain', { label: 'Grão (textura)', icon: 'sparkles', min: 0, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' }),
        mk('grainScale', { label: 'Escala do grão', min: 2, max: 200, step: 1, curve: 2 }),
        mk('angleFade', { label: 'Corte em ângulo raso', min: 0.01, max: 1, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' })),
      h('div.sec', {}, h('div.sec-h', {}, icon('library'), 'Biblioteca'), lib));
  };
  U.refreshBrush = () => { if (A.S.leftTab === 'brush' && leftBody.isConnected) U.setLeftTab('brush'); };
  U.refreshBrushValues = () => { for (const [k, s] of Object.entries(brushSliders)) if (s.isConnected) s.set(A.S.brush[k]); A.brushChanged(); };

  // ---- text tab ----
  tabBodies.text = () => textPanel(A, (canvas, silent) => A.useStamp(canvas, 'text', silent));

  // ---- generators tab ----
  tabBodies.gen = () => h('div', {},
    h('div.sec', {}, h('div.sec-h', {}, icon('package'), 'Smart materials', h('div.spacer'), ib('ellipsis', 'Mais (importar, salvos)', (e) => A.smartMenu(e.currentTarget), { class: 'sm' })),
      h('div.hint', { style: { marginBottom: '8px' } }, 'Aplica um material completo num grupo. Com peças selecionadas, vale só nelas.'),
      h('div.glib', {}, SMART_MATERIALS.map((m) => h('button.gitem', { onclick: () => A.applySmartMaterial(m) }, h('div.gi', {}, icon(m.icon)), h('div', {}, h('b', {}, m.name), h('small', {}, m.items.length + ' camadas')), h('div.add', {}, icon('plus')))))),
    h('div.sec', {}, h('div.sec-h', {}, icon('mountain'), 'Bake do high-poly'),
      h('div.hint', { style: { marginBottom: '8px' } }, A.tex.hpInfo ? `Bake atual: ${A.tex.hpInfo.name} (${A.tex.hpInfo.size}px)` : 'Transfere o relevo de um modelo detalhado para a textura, já como luz e sombra estilizadas.'),
      h('button.btn.full', { onclick: () => A.bakeDialog() }, icon('mountain'), A.tex.hpInfo ? 'Refazer bake' : 'Carregar high-poly e fazer bake')),
    h('div.sec', {}, h('div.sec-h', {}, icon('sparkles'), 'Geradores')),
    h('div.sec', {}, h('div.hint', {}, 'Geradores criam uma camada procedural (como no Painter), mas a saída é cor pura. ', h('b', {}, 'Shift+clique'), ' cria com máscara preta: aí você pinta onde o efeito aparece.')),
    h('div.sec', {}, h('div.glib', {}, GEN_ORDER.map((k) => {
      const g = GENERATORS[k];
      return h('button.gitem', { onclick: (e) => A.addLayer('gen', k, e.shiftKey ? { mask: 'black' } : {}) },
        h('div.gi', {}, icon(g.icon)), h('div', {}, h('b', {}, g.name), g.desc ? h('small', {}, g.desc) : null), h('div.add', {}, icon('plus')));
    }))));

  // ---- parts tab ----
  const partsList = h('div.plist'); const hoverInfo = h('div.hint');
  tabBodies.parts = () => {
    U.refreshParts();
    return h('div', {},
      h('div.sec', {},
        h('div.hint', { style: { marginBottom: '10px' } }, 'Peças = partes conectadas da malha. Use ', h('b', {}, 'Q'), ' e clique no modelo para selecionar, ', h('b', {}, 'duplo clique'), ' isola.'),
        toggle('Pintar só nas peças selecionadas', A.S.restrict, (v) => { A.S.restrict = v; A.updateParts(); U.refreshTools(); }, 'scan-eye'),
        h('div.chips', { style: { marginTop: '8px' } },
          h('button.chip', { onclick: () => A.isolateSelected() }, icon('focus'), 'Isolar'),
          h('button.chip', { onclick: () => A.hideSelected() }, icon('eye-off'), 'Esconder'),
          h('button.chip', { onclick: () => A.showAll() }, icon('eye'), 'Mostrar tudo'),
          h('button.chip', { onclick: () => A.invertSelection() }, icon('arrow-left-right'), 'Inverter'),
          h('button.chip', { onclick: () => A.selectPart(null) }, icon('x'), 'Limpar')),
        h('div.hint', { style: { margin: '10px 0 6px' } }, 'Peça grudada em outra (ex.: pecinha colada na tampa)? Selecione e separe pelas ilhas da UV.'),
        h('div.chips', {},
          h('button.chip', { onclick: () => { const ids = A.model?.parts.filter((p) => p.selected).map((p) => p.id) || []; if (!ids.length) return toast('Selecione a peça primeiro (Q).'); A.splitParts(ids); } }, icon('scissors'), 'Separar por ilha UV'),
          h('button.chip', { onclick: () => A.restoreParts() }, icon('undo-2'), 'Restaurar peças'))),
      h('div.sec', {}, h('div.sec-h', {}, icon('boxes'), 'Lista', h('div.spacer'), hoverInfo), partsList));
  };
  U.setHoverPart = (p, extra) => { const t = p ? p.name + (extra ? ' · ' + extra : '') : ''; hoverInfo.textContent = t; status.hover.textContent = t; };
  U.refreshParts = () => {
    if (!A.model) { partsList.innerHTML = '<div class="hint">Abra um modelo.</div>'; return; }
    partsList.innerHTML = '';
    const ps = A.model.parts.slice(0, 600);
    for (const p of ps) {
      const eye = ib(p.visible ? 'eye' : 'eye-off', 'Mostrar/esconder', (e) => { e.stopPropagation(); p.visible = !p.visible; A.updateParts(); U.refreshParts(); }, { class: 'sm' });
      partsList.append(h('div.pitem' + (p.selected ? '.on' : '') + (p.visible ? '' : '.hid'), { onclick: (e) => A.selectPart(p.id, e.shiftKey || e.ctrlKey), ondblclick: () => { A.model.parts.forEach((q) => { q.selected = q.id === p.id; }); A.isolateSelected(); } }, eye, h('span.nm', {}, p.name), h('span.ct', {}, p.tris + ' tri')));
    }
    if (A.model.parts.length > 600) partsList.append(h('div.hint', {}, `+${A.model.parts.length - 600} peças (use a seleção no 3D)`));
    status.parts.textContent = `${A.model.parts.filter((p) => p.visible).length}/${A.model.parts.length} peças`;
  };

  // ---- output tab ----
  let outBody = null;
  tabBodies.out = () => (outBody = buildOutput());
  function buildOutput() {
    const r = A.tex.retro;
    const upd = () => { A.tex.makeDisplay(); A.tex.dirty = true; U.refreshView(); };
    const palBox = h('div.pal');
    const drawPal = () => { palBox.innerHTML = ''; r.pal.forEach((c) => palBox.append(h('div', { style: { background: `rgb(${c.map((x) => Math.round(x * 255)).join(',')})` } }))); };
    drawPal();
    const res = [128, 256, 512, 1024, 2048, 4096].map((v) => [v >= 1024 ? v / 1024 + 'K' : String(v), v]);
    return h('div', {},
      h('div.sec', {}, h('div.sec-h', {}, icon('gamepad-2'), 'Saída retrô'),
        h('div.hint', { style: { marginBottom: '10px' } }, 'Prévia e exportação usam essas regras. Pinte em alta e veja como fica no tamanho do jogo.'),
        toggle('Prévia ao vivo (estilo + retrô)', r.enabled, (v) => { r.enabled = v; upd(); }, 'eye'),
        h('div.field', { style: { marginTop: '10px' } }, h('label', {}, 'Resolução final'), seg(res, r.res, (v) => { r.res = v; upd(); })),
        h('div.field', {}, h('label', {}, 'Redução'), seg([['Pixel', 0, 'grid-2x2'], ['Suave', 1, 'blend']], r.down, (v) => { r.down = v; upd(); })),
        slider({ label: 'Posterizar (níveis)', icon: 'layers', min: 0, max: 32, step: 1, value: r.posterize, fmt: (v) => (v < 2 ? 'off' : v), onInput: (v) => { r.posterize = v < 2 ? 0 : v; A.tex.dirty = true; } }),
        h('div.field', { style: { marginTop: '8px' } }, h('label', {}, 'Dithering'), seg([['Nenhum', 0], ['Bayer 4', 1], ['Bayer 8', 2]], r.dither, (v) => { r.dither = v; A.tex.dirty = true; })),
        slider({ label: 'Força do dither', min: 0, max: 1.5, step: 0.01, value: r.ditherAmt, fmt: (v) => Math.round(v * 100) + '%', onInput: (v) => { r.ditherAmt = v; A.tex.dirty = true; } })),
      h('div.sec', {}, h('div.sec-h', {}, icon('sliders-horizontal'), 'Estilo do jogo', h('div.spacer'),
          ib('download', 'Salvar estilo (.json) para usar em outros projetos', () => A.exportStyle(), { class: 'sm' }), ib('upload', 'Carregar estilo', () => A.importStyle(), { class: 'sm' })),
        h('div.hint', { style: { marginBottom: '8px' } }, 'Filtros finais iguais para todos os assets do jogo: mesmo grão, mesmo tom.'),
        ...[['noise', 'Noise do jogo', 0, 1, 0.01, (v) => Math.round(v * 100) + '%'], ['noiseScale', 'Tamanho do grão (px)', 1, 8, 1], ['noiseSeed', 'Semente do noise', 0, 99, 1], ['sharpen', 'Nitidez', 0, 1, 0.01, (v) => Math.round(v * 100) + '%'],
          ['bright', 'Brilho', -0.3, 0.3, 0.01], ['contrast', 'Contraste', 0.5, 1.6, 0.01], ['sat', 'Saturação', 0, 2, 0.01], ['hue', 'Matiz', -180, 180, 1, (v) => Math.round(v) + '°'], ['temp', 'Temperatura', -1, 1, 0.01], ['gamma', 'Gama', 0.5, 2, 0.01]]
          .map(([k, label, min, max, step, fmt]) => slider({ label, min, max, step, value: r[k] ?? 0, fmt, onInput: (v) => { r[k] = v; A.tex.dirty = true; A.dirtyDoc(); } })),
        toggle('Noise monocromático', r.noiseMono !== false, (v) => { r.noiseMono = v; A.tex.dirty = true; }, 'contrast')),
      h('div.sec', {}, h('div.sec-h', {}, icon('swatch-book'), 'Paleta limitada'),
        toggle('Usar paleta reduzida', r.palette, (v) => { r.palette = v; if (v && !r.pal.length && A.model) { A.tex.computePalette(r.palN); drawPal(); } A.tex.dirty = true; }, 'palette'),
        slider({ label: 'Número de cores', min: 4, max: 64, step: 1, value: r.palN, onInput: (v) => { r.palN = v; }, onCommit: () => { if (A.model) { A.tex.computePalette(r.palN); drawPal(); } } }),
        h('button.btn.full', { style: { marginTop: '4px' }, onclick: () => { if (!A.model) return; A.tex.computePalette(r.palN); drawPal(); } }, icon('wand-sparkles'), 'Gerar paleta da textura atual'),
        palBox),
      h('div.sec', {}, h('div.sec-h', {}, icon('scaling'), 'Resolução do projeto'),
        h('div.hint', { style: { marginBottom: '8px' } }, 'Tamanho em que você pinta. Atual: ', h('b', {}, A.tex.size ? `${A.tex.size}×${A.tex.size}` : '—')),
        seg([[ '512', 512 ], ['1K', 1024], ['2K', 2048], ['4K', 4096]], A.tex.size || A.S.size, (v) => {
          if (!A.model) { A.S.size = v; return; }
          modal({ title: 'Mudar resolução', icon: 'scaling', body: h('div.hint', {}, `Reamostrar todas as camadas para ${v}×${v}? O histórico de desfazer será limpo.`), actions: [{ label: 'Cancelar', run: () => U.setLeftTab('out') }, { label: 'Mudar', primary: true, icon: 'check', run: () => A.resizeTexture(v) }] });
        })),
      h('div.sec', {}, h('div.sec-h', {}, icon('cpu'), 'Qualidade'),
        h('div.field', {}, h('label', {}, 'Precisão das camadas'), seg([['8 bits', 8], ['16 bits (sem banding)', 16]], A.tex.precision, (v) => { if (!A.model) { A.tex.precision = v; return; } A.history.clear(); A.tex.setPrecision(v); U.setLeftTab('out'); A.dirtyDoc(); })),
        h('div.hint', {}, 'Memória de vídeo estimada: ', h('b', {}, A.model ? (A.tex.vramEstimate() / 1048576).toFixed(0) + ' MB' : '—'), '. 16 bits usa o dobro.')),
      h('div.sec', {}, h('button.btn.primary.full', { onclick: () => U.openExport() }, icon('download'), 'Exportar textura')));
  }
  U.refreshOutput = () => { if (A.S.leftTab === 'out') U.setLeftTab('out'); };

  // ================= VIEWPORT =================
  const viewEl = h('main.viewport');
  const cursor = h('div.cursor'); const cursorIn = h('div.cursor.inner');
  const drop = h('div.drop', {}, h('div', {}, 'Solte o arquivo aqui (OBJ, FBX, GLB, projeto ou imagem)'));
  const prog = h('div.progress', {}, h('div.t'), h('div.bar', {}, h('div')));
  const empty = h('div.overlay-msg', {}, h('div.empty', {},
    h('div.big', {}, icon('paintbrush')),
    h('h2', {}, 'Pinte a textura final, direto no modelo'),
    h('p', {}, 'Sem bake de PBR: o que você vê é o que vai pro jogo. Importe um modelo com UV e comece a pintar com pressão da caneta, camadas e geradores.'),
    h('div.acts', {}, h('button.btn.primary', { onclick: () => A.openModelDialog() }, icon('folder-open'), 'Abrir modelo'), h('button.btn', { onclick: () => A.loadDemo() }, icon('box'), 'Testar com demo'), h('button.btn', { onclick: () => A.newTileable(1024) }, icon('grid-2x2'), 'Textura tileável'), h('button.btn.ghost', { onclick: () => A.openProjectDialog() }, icon('file-box'), 'Abrir projeto')),
    h('div.fmts', {}, ['OBJ', 'FBX', 'GLB', 'MD2', 'MD3', '.paintretro'].map((f) => h('span', {}, f)))));
  const labels = { l3: h('div.vlabel', {}, icon('box'), '3D'), l2: h('div.vlabel', {}, icon('square-dashed-mouse-pointer'), 'UV / Textura') };
  const divider = h('div.divider');
  const vtools = h('div.vtools', {},
    ib('scan', 'Enquadrar (seleção)|F', () => A.frameSelection()),
    ib('maximize', 'Ajustar UV na tela', () => A.viewport.fit2D()),
    h('div.sep'),
    ib('eye', 'Mostrar todas as peças|Alt+H', () => A.model && A.showAll()),
    ib('focus', 'Isolar selecionadas|Shift+H', () => A.model && A.isolateSelected()),
    h('div.sep'),
    ib('git-compare', 'Antes/depois: marca o estado atual como "antes"', () => A.markBefore()),
    ib('images', 'Imagens de referência flutuantes', () => U.addReference()),
    ib('image-plus', 'Imagem na UV: posicione uma textura (corda, placa, adesivo…) direto no mapa UV 2D. Também dá para arrastar a imagem para o painel UV.', () => A.placeImageOnUV()),
    h('div.sep'),
    ib('layout-panel-left', 'Mostrar/esconder painéis|Tab', () => { app.classList.toggle('zen'); A.viewport.resize(); }));
  const toolOpts = h('div.toolopts');
  const dragPrev = h('canvas.dragprev'); const dragSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); dragSvg.setAttribute('class', 'dragsvg');
  viewEl.append(labels.l3, labels.l2, divider, empty, drop, prog, cursorIn, cursor, vtools, toolOpts, dragPrev, dragSvg);
  U.showDragPreview = (d) => {
    dragPrev.style.display = 'none'; dragSvg.style.display = 'none';
    if (!d) return;
    const r = d.reg.r; const X = (x) => r.x + x, Y = (gy) => r.h - gy;
    const dx = d.x1 - d.x0, dy = d.y1 - d.y0; const len = Math.hypot(dx, dy);
    if (d.tool === 'stamp') {
      const src = brushColorCanvas(A.S.brush.alpha) || brushCanvas(A.S.brush.alpha); if (!src || len < 4) return;
      if (dragPrev._src !== src) { dragPrev.width = 256; dragPrev.height = 256; const c = dragPrev.getContext('2d'); c.clearRect(0, 0, 256, 256); c.drawImage(src, 0, 0, 256, 256); dragPrev._src = src; }
      dragPrev.style.display = 'block'; dragPrev.style.width = dragPrev.style.height = len * 2 + 'px';
      dragPrev.style.left = X(d.x0) + 'px'; dragPrev.style.top = Y(d.y0) + 'px';
      dragPrev.style.transform = `translate(-50%,-50%) rotate(${-Math.atan2(dy, dx)}rad)`;
    } else {
      dragSvg.style.display = 'block';
      dragSvg.innerHTML = `<line x1="${X(d.x0)}" y1="${Y(d.y0)}" x2="${X(d.x1)}" y2="${Y(d.y1)}" stroke="#5ee6d9" stroke-width="2" stroke-dasharray="6 4"/><circle cx="${X(d.x0)}" cy="${Y(d.y0)}" r="6" fill="${A.S.color}" stroke="#fff"/><circle cx="${X(d.x1)}" cy="${Y(d.y1)}" r="6" fill="${A.S.color2}" stroke="#fff"/>` + (A.S.gradRadial ? `<circle cx="${X(d.x0)}" cy="${Y(d.y0)}" r="${len}" fill="none" stroke="#5ee6d9" stroke-dasharray="4 4"/>` : '');
    }
  };
  U.showLasso = (L) => {
    if (!L) { dragSvg.style.display = 'none'; return; }
    dragSvg.style.display = 'block'; const r = L.reg.r;
    dragSvg.innerHTML = `<polygon points="${L.pts.map(([x, y]) => `${r.x + x},${y}`).join(' ')}" fill="rgba(94,230,217,.12)" stroke="#5ee6d9" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  };
  U.refreshToolOpts = () => {
    toolOpts.innerHTML = ''; const t = A.S.tool; const B = A.S.brush;
    const add = (...els) => toolOpts.append(...els.filter(Boolean));
    if (t === 'fill') add(h('span.tl', {}, 'Preencher'), seg([['Peça', 0, 'box'], ['Ilha UV', 2, 'square-dashed-mouse-pointer'], ['Face', 3, 'triangle'], ['Material', 4, 'layers-2'], ['Seleção', 1, 'scan-eye']], A.S.fillMode, (v) => { A.S.fillMode = v; U.refreshToolOpts(); }),
      A.S.fillMode === 3 ? h('span.tl', {}, 'Clique = 1 face · arraste = retângulo · Ctrl+arraste = inclui as de trás') : null);
    else if (t === 'select') add(h('span.tl', {}, 'Selecionar'), seg([['Peça inteira', 0, 'box', 'Seleciona o objeto todo'], ['Ilha UV', 2, 'square-dashed-mouse-pointer', 'Seleciona só o pedaço da UV clicado (no 3D ou na vista 2D): a pintura fica presa nele']], A.S.selMode || 0, (v) => { A.S.selMode = v; U.refreshToolOpts(); }),
      h('span.tl', {}, (A.S.selMode || 0) === 2 ? 'Clique = ilha · Shift soma · Ctrl tira · Ctrl+D limpa' : 'Shift soma peças · duplo clique isola · Alt+clique = só a ilha UV'),
      A.tex?.selOn ? h('button.chip', { onclick: () => A.deselect() }, icon('x'), 'Limpar seleção') : null);
    else if (t === 'gradient') add(h('span.tl', {}, 'Gradiente'), seg([['Linear', 0, 'move-right'], ['Radial', 1, 'circle-dot']], A.S.gradRadial ? 1 : 0, (v) => { A.S.gradRadial = !!v; }), h('span.tl', {}, 'cor 1 → cor 2'));
    else if (t === 'lasso' || A.tex.selOn) {
      if (t === 'lasso') add(h('span.tl', {}, 'Seleção'), seg([['Retângulo', 1, 'square-dashed', 'Clique e arraste um retângulo (ótimo na UV 2D)'], ['Laço livre', 0, 'lasso', 'Desenhe o contorno à mão']], A.S.lassoRect !== false ? 1 : 0, (v) => { A.S.lassoRect = !!v; }), toggle('Atravessar o modelo', !!A.S.lassoThrough, (v) => { A.S.lassoThrough = v; }, 'scan-eye'));
      if (A.tex.selOn) add(h('span.tl', { style: { color: 'var(--acc)' } }, 'Seleção ativa'), h('button.chip', { onclick: () => A.invertSel() }, icon('arrow-left-right'), 'Inverter'), h('button.chip', { onclick: () => A.selToMask() }, icon('square-split-horizontal'), 'Virar máscara'), h('button.chip', { onclick: () => A.deselect() }, icon('x'), 'Desmarcar'));
      else add(h('span.tl', {}, 'Arraste na UV 2D ou no 3D · Shift soma · Ctrl subtrai · depois "Virar máscara"'));
    }
    else if (t === 'particles') { const P = A.S.part; add(seg(PARTICLE_PRESETS.map(([n, k, ic]) => [n, k, ic]), P.kind, (v) => { P.kind = v; }),
      slider({ label: 'Qtde', min: 1, max: 20, step: 1, value: P.amount, onInput: (v) => { P.amount = v; } }),
      slider({ label: 'Comprimento', min: 10, max: 600, step: 1, value: P.life, onInput: (v) => { P.life = v; } }),
      slider({ label: 'Gota', min: 2, max: 120, step: 1, value: P.size, onInput: (v) => { P.size = v; } }),
      slider({ label: 'Ondular', min: 0, max: 1, step: 0.01, value: P.wiggle, onInput: (v) => { P.wiggle = v; } })); }
    else if (t === 'blur') add(h('span.tl', {}, 'Força'), slider({ label: 'Raio', min: 1, max: 12, step: 1, value: A.S.blurR, onInput: (v) => { A.S.blurR = v; } }));
    else if (t === 'clone') add(h('span.tl', {}, A.cloneSrc ? 'Origem definida · pinte para clonar' : 'Alt+clique para definir a origem'));
    else if (t === 'stamp') add(h('span.tl', {}, 'Carimbo'), seg([['Tela', 'screen', 'monitor'], ['Superfície', 'surface', 'layers-3']], B.projection || 'screen', (v) => { B.projection = v; A.brushChanged(); }),
      toggle('Tingir com a cor', !!B.tint, (v) => { B.tint = v; }, 'droplet'), h('span.tl', {}, 'arraste: tamanho + rotação'));
    else if (t === 'brush' || t === 'eraser') add(seg([['Tela', 'screen', 'monitor', 'Projeção da tela'], ['Superfície', 'surface', 'layers-3', 'Segue a face']], B.projection || 'screen', (v) => { B.projection = v; A.brushChanged(); U.refreshBrush(); }),
      seg([['Tudo', 0], ['Quinas', 1], ['Cavid.', 2], ['Topo', 3]], B.smart || 0, (v) => { B.smart = v; A.brushChanged(); U.refreshBrush(); }));
    toolOpts.style.display = toolOpts.childNodes.length && A.model ? 'flex' : 'none';
  };
  // compare handle
  const cmp = h('div.cmp', {}, h('div.cmp-bar'), h('div.cmp-knob', {}, icon('arrow-left-right')), h('button.cmp-x', { onclick: () => A.setCompare(null), tip: 'Fechar comparação' }, icon('x')), h('span.cmp-l', {}, 'ANTES'), h('span.cmp-r', {}, 'DEPOIS'));
  viewEl.append(cmp);
  cmp.querySelector('.cmp-knob').addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const k = e.currentTarget; k.setPointerCapture(e.pointerId);
    const mv = (ev) => { const r = viewEl.getBoundingClientRect(); const r3 = A.viewport.r3d; A.setCompare(Math.max(0, Math.min(1, (ev.clientX - r.left - r3.x) / r3.w))); };
    const up = () => { k.removeEventListener('pointermove', mv); k.removeEventListener('pointerup', up); };
    k.addEventListener('pointermove', mv); k.addEventListener('pointerup', up);
  });
  U.refreshCompare = () => { const f = A.compareF; cmp.style.display = f == null ? 'none' : 'block'; if (f != null) cmp.style.left = (A.viewport.r3d.x + A.viewport.r3d.w * f) + 'px'; };
  // reference images
  U.addReference = async () => {
    const files = await pickFile('image/*', true); if (!files) return;
    files.forEach((f, i) => {
      const url = URL.createObjectURL(f); const img = h('img', { src: url, draggable: 'false' });
      const op = h('input', { type: 'range', min: 0.2, max: 1, step: 0.05, value: 1 }); op.addEventListener('input', () => { img.style.opacity = op.value; });
      const w = h('div.refwin', { style: { left: (20 + i * 30) + 'px', top: (60 + i * 30) + 'px' } }, h('div.refhead', {}, icon('image'), h('span', {}, f.name), op, h('button.ib.sm', { onclick: () => { w.remove(); URL.revokeObjectURL(url); } }, icon('x'))), img);
      const head = w.querySelector('.refhead');
      head.addEventListener('pointerdown', (e) => { if (e.target.tagName === 'INPUT' || e.target.closest('button')) return; head.setPointerCapture(e.pointerId); const sx = e.clientX - w.offsetLeft, sy = e.clientY - w.offsetTop; const mv = (ev) => { w.style.left = ev.clientX - sx + 'px'; w.style.top = ev.clientY - sy + 'px'; }; const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); }; head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); });
      viewEl.append(w);
    });
  };
  U.viewEl = viewEl; U.cursor = cursor; U.cursorIn = cursorIn; U.drop = drop;
  U.progress = (t, p) => {
    if (!t) { prog.classList.remove('show'); return; }
    prog.classList.add('show'); prog.querySelector('.t').textContent = t; prog.querySelector('.bar div').style.width = Math.round(p * 100) + '%';
  };

  // ================= RIGHT PANEL (layers + properties) =================
  const layersEl = h('div.layers');
  layersEl.addEventListener('pointerenter', () => { A.layersHover = true; });
  layersEl.addEventListener('pointerleave', () => { A.layersHover = false; });
  const propsEl = h('div.props');
  const addGenMenu = (e) => menu(e.currentTarget, GEN_ORDER.map((k) => ({ icon: GENERATORS[k].icon, label: GENERATORS[k].name, run: () => A.addLayer('gen', k) })));
  const right = h('aside.rightpanel', {},
    h('div.lhead', {}, h('h3', {}, icon('layers'), 'Camadas'),
      ib('plus', 'Nova camada de pintura|Ctrl+Shift+N', () => A.addLayer('paint'), { class: 'sm' }),
      ib('sparkles', 'Adicionar gerador', addGenMenu, { class: 'sm' }),
      ib('sun', 'Luz estilizada: camada pronta ou pintável', (e) => menu(e.currentTarget, [
        { icon: 'sun', label: 'Sol (direcional)', run: () => A.addLayer('gen', 'light', { name: 'Luz · sol' }) },
        { icon: 'lightbulb', label: 'Pontual (lâmpada)', run: () => A.addLayer('gen', 'light', { name: 'Luz · pontual', params: { ltype: 1, el: 30, light: '#ffd79a', fill: 0.35 }, opacity: 0.7 }) },
        { icon: 'flashlight', label: 'Spot (cone)', run: () => A.addLayer('gen', 'light', { name: 'Luz · spot', params: { ltype: 2, el: 55, cone: 28, light: '#fff6dc', fill: 0.35 }, opacity: 0.75 }) },
        { icon: 'rectangle-horizontal', label: 'Retangular (janela/painel)', run: () => A.addLayer('gen', 'light', { name: 'Luz · retangular', params: { ltype: 3, el: 20, light: '#dff3ff', fill: 0.35 }, opacity: 0.7 }) },
        { icon: 'arrow-up-from-line', label: 'Só luz de baixo (anti-preto)', run: () => A.addLayer('gen', 'light', { name: 'Luz de baixo', params: { ltype: 0, el: -60, light: '#9a96a6', mid: '#86817c', shadow: '#86817c', rim: 0, spec: 0, fill: 0.8, floorV: 1 }, opacity: 0.8 }) },
        '-',
        { icon: 'sun-medium', label: 'Pintar luz (máscara preta)', run: () => A.quickLight('light') },
        { icon: 'moon', label: 'Pintar sombra (máscara preta)', run: () => A.quickLight('shadow') },
      ]), { class: 'sm' }),
      ib('paint-bucket', 'Camada de cor sólida', () => A.addLayer('gen', 'fill', { params: { color: A.S.color } }), { class: 'sm' }),
      ib('folder-plus', 'Novo grupo (pasta)', () => A.addGroup(false), { class: 'sm' }),
      ib('shapes', 'Pasta de material por ID (madeira, metal, plástico…): clique nos objetos que entram nela', (e) => menu(e.currentTarget, [
        ...['Madeira', 'Metal', 'Plástico', 'Borracha', 'Tecido', 'Corda', 'Pintura'].map((n) => ({ icon: 'folder-plus', label: n, run: () => A.newMaterialFolder(n) })),
        '-', { icon: 'pencil', label: 'Outro nome…', run: () => { const n = prompt('Nome do material:', 'Material'); if (n) A.newMaterialFolder(n.trim()); } },
      ]), { class: 'sm' }),
      ib('sliders-horizontal', 'Camada de ajuste', (e) => menu(e.currentTarget, ADJ_ORDER.map((k) => ({ icon: ADJUSTMENTS[k].icon, label: ADJUSTMENTS[k].name, run: () => A.addLayer('adjust', null, { adjType: k }) }))), { class: 'sm' }),
      ib('package', 'Smart materials', (e) => A.smartMenu?.(e.currentTarget), { class: 'sm' }),
      ib('image-plus', 'Importar imagem como camada', () => A.importImageLayer(), { class: 'sm' })),
    layersEl,
    h('div.lfoot', {},
      ib('square-split-horizontal', 'Adicionar máscara (branca / preta)', (e) => menu(e.currentTarget, [
        { icon: 'square', label: 'Máscara branca (mostra tudo)', run: () => A.addMask(1) },
        { icon: 'square-dashed', label: 'Máscara preta (pinte para revelar)', run: () => A.addMask(0) },
      ]), { class: 'sm' }),
      ib('copy', 'Duplicar camada', () => A.duplicateLayer(), { class: 'sm' }),
      ib('arrow-up', 'Subir camada', () => { const L = A.tex.active; if (!L) return; const i = A.tex.layers.indexOf(L); if (i < A.tex.layers.length - 1) A.moveLayer(L, i + 1); }, { class: 'sm' }),
      ib('arrow-down', 'Descer camada', () => { const L = A.tex.active; if (!L) return; const i = A.tex.layers.indexOf(L); if (i > 0) A.moveLayer(L, i - 1); }, { class: 'sm' }),
      h('div.spacer', { style: { flex: 1 } }),
      ib('trash-2', 'Apagar camada', () => A.deleteLayer(), { class: 'sm' })),
    propsEl);

  const thumbs = new Map();
  const nameEditors = new Map();
  U.renameLayer = (L) => { const ed = nameEditors.get(L.id); if (ed) ed(); };
  U.refreshLayers = () => {
    layersEl.innerHTML = '';
    const T = A.tex;
    if (!T.layers.length) { layersEl.append(h('div.hint', { style: { padding: '10px' } }, 'Nenhuma camada.')); U.refreshProps(); return; }
    const hiddenByCollapse = (L) => { let p = L.parent; while (p != null) { const G = T.layers.find((l) => l.id === p); if (!G) break; if (G.collapsed) return true; p = G.parent; } return false; };
    [...T.layers].reverse().forEach((L) => {
      if (hiddenByCollapse(L)) return;
      const on = L.id === T.activeId; const depth = T.depthOf(L);
      let thumb;
      if (L.content) {
        const tc = thumbs.get(L.id + 'c') || h('canvas', { width: 40, height: 40 }); thumbs.set(L.id + 'c', tc);
        thumb = h('div.thumb' + (on && !T.editMask ? '.sel' : ''), { tip: L.type === 'gen' ? 'Gerador' : 'Conteúdo', onclick: (e) => { e.stopPropagation(); T.activeId = L.id; T.editMask = false; U.refreshLayers(); } }, tc, L.type === 'gen' ? h('div.badge', {}, icon(GENERATORS[L.genType].icon)) : null);
      } else {
        thumb = h('div.thumb.ico' + (on && !T.editMask ? '.sel' : ''), { tip: L.type === 'group' ? 'Grupo' : 'Ajuste' }, icon(L.type === 'group' ? (L.collapsed ? 'folder' : 'folder-open') : ADJUSTMENTS[L.adjType]?.icon || 'sliders-horizontal'));
      }
      let maskThumb = null;
      if (L.mask) {
        const mc = thumbs.get(L.id + 'm') || h('canvas', { width: 40, height: 40 }); thumbs.set(L.id + 'm', mc);
        maskThumb = h('div.thumb' + (on && (T.editMask || L.type !== 'paint') ? '.sel' : ''), { tip: 'Máscara (clique para pintar nela · X/Delete apaga)', onclick: (e) => { e.stopPropagation(); T.activeId = L.id; T.editMask = true; U.refreshLayers(); } }, mc);
        maskThumb.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); T.activeId = L.id; T.editMask = true; U.refreshLayers(); maskMenu({ clientX: e.clientX, clientY: e.clientY }, L); });
      }
      const nm = h('div.nm', {}, L.name);
      const startEdit = () => {
        const inp = h('input', { value: L.name }); nm.innerHTML = ''; nm.append(inp); inp.focus(); inp.select();
        inp.addEventListener('click', (ev) => ev.stopPropagation()); inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        const before = L.name;
        const done = () => { const v = inp.value.trim(); if (v && v !== before) { L.name = v; A.pushStruct('Renomear', () => { L.name = before; U.refreshLayers(); }, () => { L.name = v; U.refreshLayers(); }); A.dirtyDoc(); } U.refreshLayers(); };
        inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = before; inp.blur(); } });
        inp.addEventListener('blur', done, { once: true });
      };
      nameEditors.set(L.id, startEdit);
      nm.addEventListener('dblclick', (e) => { e.stopPropagation(); startEdit(); });
      const blendName = L.type === 'adjust' ? 'Ajuste' : (BLEND_MODES.find((b) => b[1] === L.blend)?.[0] || 'Normal');
      const chev = L.type === 'group' ? h('div.chev', { onclick: (e) => { e.stopPropagation(); L.collapsed = !L.collapsed; U.refreshLayers(); } }, icon(L.collapsed ? 'chevron-right' : 'chevron-down')) : null;
      const multi = A.layerSel && A.layerSel.size > 1 && A.layerSel.has(L.id);
      const row = h('div.layer' + (on ? '.on' : '') + (multi ? '.multi' : '') + (L.visible ? '' : '.hid') + (depth === 1 ? '.child' : depth >= 2 ? '.child2' : ''), { draggable: 'true', onclick: (e) => {
            // Ctrl+click: add/remove from the selection · Shift+click: range · click: just this one
            if (e.ctrlKey || e.metaKey) { const s = A.layerSel && A.layerSel.size ? A.layerSel : new Set([T.activeId]); if (s.has(L.id) && s.size > 1) { s.delete(L.id); if (T.activeId === L.id) T.activeId = [...s].pop(); } else { s.add(L.id); T.activeId = L.id; } A.layerSel = s; U.refreshLayers(); U.refreshProps(); return; }
            if (e.shiftKey && T.activeId != null) { const vis = [...layersEl.querySelectorAll('.layer')].map((r) => +r.dataset.id); const a = vis.indexOf(T.activeId), b = vis.indexOf(L.id); if (a >= 0 && b >= 0) { const [i0, i1] = a < b ? [a, b] : [b, a]; A.layerSel = new Set(vis.slice(i0, i1 + 1)); U.refreshLayers(); return; } }
            const wasMulti = A.layerSel && A.layerSel.size > 1; A.layerSel = new Set([L.id]);
            if (!wasMulti && T.activeId === L.id && (L.mask || !T.editMask)) return; T.activeId = L.id; if (!L.mask) T.editMask = false; U.refreshLayers(); }, ondblclick: (e) => { if (!e.target.closest('button, .thumb, .chev')) U.renameLayer(L); } },
        ib(L.visible ? 'eye' : 'eye-off', 'Mostrar/esconder', (e) => { e.stopPropagation(); A.setLayerProp(L, 'visible', !L.visible, L.visible); }, { class: 'sm eye' }),
        chev, thumb, maskThumb,
        h('div.meta', {}, nm, h('div.sub', {}, h('span', {}, blendName), h('span', {}, Math.round(L.opacity * 100) + '%'), on && T.editMask ? h('span', { style: { color: 'var(--acc)' } }, '· máscara') : null)));
      row.dataset.id = L.id;
      row.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!(A.layerSel && A.layerSel.has(L.id))) A.layerSel = new Set([L.id]); T.activeId = L.id; U.refreshLayers(); layerMenu({ clientX: e.clientX, clientY: e.clientY }, L); });
      row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/layer', String(L.id)); e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/layer')) { e.preventDefault(); row.classList.add('dragover'); } });
      row.addEventListener('dragleave', () => row.classList.remove('dragover'));
      row.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation(); row.classList.remove('dragover');
        const id = +e.dataTransfer.getData('text/layer'); const src = T.layers.find((l) => l.id === id); if (!src || src === L) return;
        A.dropLayer(src, L);
      });
      layersEl.append(row);
    });
    U.thumbsDirty = true;
    U.refreshProps();
  };
  const maskMenu = (at, L) => menu(at, [
    { icon: 'brush', label: 'Pintar na máscara', run: () => { A.tex.activeId = L.id; A.tex.editMask = true; U.refreshLayers(); } },
    { icon: 'square', label: 'Encher de branco', run: () => { A.tex.activeId = L.id; A.tex.editMask = true; const c = A.S.color; A.S.color = '#ffffff'; A.fillLayer(false, false, true); A.S.color = c; } },
    { icon: 'eraser', label: 'Encher de preto', run: () => { A.tex.activeId = L.id; A.tex.editMask = true; A.fillLayer(false, true, true); } },
    '-',
    { icon: 'trash-2', label: 'Apagar máscara', key: 'X', run: () => A.removeMask(L) },
  ]);
  const layerMenu = (anchor, L) => menu(anchor, [
    { icon: 'pencil', label: 'Renomear (duplo clique)', run: () => U.renameLayer(L) },
    { icon: 'copy', label: 'Duplicar', run: () => A.duplicateLayer(L) },
    { icon: 'folder-plus', label: (A.layerSel?.size > 1 ? `Agrupar ${A.layerSel.size} camadas` : 'Colocar num grupo novo'), key: 'Ctrl+G', run: () => A.groupSelected() },
    ...(L.type === 'group' ? [{ icon: 'folder-x', label: 'Desfazer grupo', key: 'Ctrl+Shift+G', run: () => A.ungroupFolder(L) }] : []),
    ...(L.parent != null ? [{ icon: 'folder-output', label: 'Tirar do grupo', run: () => A.ungroupLayer(L) }] : []),
    ...(L.type === 'group' ? [{ icon: 'package', label: 'Salvar grupo como smart material', run: () => A.saveSmartMaterial?.(L) }] : []),
    { icon: 'paint-bucket', label: 'Preencher com a cor', run: () => A.fillLayer(false) },
    { icon: 'scan-eye', label: 'Preencher só peças selecionadas', run: () => A.fillLayer(true) },
    { icon: 'eraser', label: 'Limpar camada', run: () => A.fillLayer(false, true) },
    '-',
    { icon: 'square', label: 'Máscara branca', run: () => A.addMask(1, L) },
    { icon: 'square-dashed', label: 'Máscara preta', run: () => A.addMask(0, L) },
    { icon: 'x', label: 'Remover máscara', run: () => A.removeMask(L) },
    '-',
    { icon: 'trash-2', label: L.type === 'group' ? 'Apagar grupo' : 'Apagar camada', key: 'X', run: () => A.deleteLayer(L) },
  ]);
  U.refreshThumbs = () => {
    for (const L of A.tex.layers) {
      if (L._thumbRev === L.rev && !L._thumbForce) continue;
      L._thumbRev = L.rev;
      const tc = thumbs.get(L.id + 'c'); if (tc && L.content) { const c = A.tex.thumbnail(L, 'content'); const x = tc.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, 40, 40); }
      const mc = thumbs.get(L.id + 'm'); if (mc && L.mask) { const c = A.tex.thumbnail(L, 'mask'); const x = mc.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, 40, 40); }
    }
  };

  // Generic parameter controls. set(k, v, before?) — before given on commit.
  const paramControls = (defs, obj, set) => defs.map((p) => {
    if (p.t === 'color') {
      const sw = h('div.s', { style: { background: obj[p.k] } }); const val = h('span.v', {}, obj[p.k]);
      const btn = h('div.colorbtn', {}, h('span.l', {}, p.label), val, sw);
      btn.addEventListener('click', () => { const before = obj[p.k]; const pop = popover(btn, h('div', {}, miniPicker(obj[p.k], (v) => { set(p.k, v); sw.style.background = v; val.textContent = v; })));
        const obs = new MutationObserver(() => { if (!pop.isConnected) { obs.disconnect(); if (obj[p.k] !== before) set(p.k, obj[p.k], before); } }); obs.observe(document.body, { childList: true }); });
      return btn;
    }
    if (p.t === 'select') return h('div.row', {}, h('span.lbl', {}, p.label), select(p.options.map((o, i) => [o, i]), obj[p.k] ?? p.v, (v) => set(p.k, v, obj[p.k])));
    if (p.t === 'seed') { const sl = slider({ label: p.label, icon: 'dice-5', min: 0, max: 999, step: 1, value: obj[p.k] ?? p.v, onInput: (v) => set(p.k, v), onCommit: (v, b) => set(p.k, v, b) });
      return h('div.row', {}, h('div.grow', {}, sl), ib('shuffle', 'Semente aleatória', () => { const b = obj[p.k]; const v = Math.floor(Math.random() * 999); set(p.k, v, b); sl.set(v); }, { class: 'sm' })); }
    if (p.t === 'range') return slider({ label: p.label, min: p.min, max: p.max, step: p.step, curve: p.curve || 1, value: obj[p.k] ?? p.v, unit: p.unit || '', onInput: (v) => set(p.k, v), onCommit: (v, b) => set(p.k, v, b) });
    return null;
  });

  const smartMaskSection = (L) => {
    const sec = h('div.sec', {}, h('div.sec-h', {}, icon('wand-sparkles'), 'Máscara inteligente'));
    const maskOpts = MASK_ORDER.map((k) => [GENERATORS[k].name + (GENERATORS[k].mask ? '' : ' (gerador)'), k]);
    if (!L.mgen) {
      sec.append(h('div.hint', { style: { marginBottom: '8px' } }, 'Um gerador decide onde esta camada aparece (quinas, cavidades, direção, altura, escorrido…). Combina com o que você pintar na máscara.'),
        h('div.row', {}, h('span.lbl', {}, 'Usar'), select([['Escolher…', ''], ...maskOpts], '', (v) => { if (v) A.setMG(L, { type: v, params: defaultParams(v), mode: 0 }, null); })));
      return sec;
    }
    const g = GENERATORS[L.mgen.type];
    sec.append(
      h('div.row', {}, h('span.lbl', {}, 'Gerador'), select(maskOpts, L.mgen.type, (v) => A.setMG(L, { type: v, params: defaultParams(v), mode: L.mgen.mode }, structuredClone(L.mgen)))),
      h('div.field', {}, h('label', {}, 'Combinar com a máscara pintada'), seg([['Multiplicar', 0], ['Somar', 1], ['Só gerador', 2], ['Intensidade', 3]], L.mgen.mode || 0, (v) => A.setMGMode(L, v))),
      (L.mgen.mode || 0) === 3 ? h('div.hint', { style: { marginBottom: '8px' } }, 'Pincel de intensidade: pinte na máscara para ter MAIS efeito, borracha para MENOS. Cinza = normal.') : null,
      ...paramControls(g.params, L.mgen.params, (k, v, b) => A.setMGParam(L, k, v, b)),
      h('div.sec-h', { style: { marginTop: '10px' } }, icon('brush'), 'Estilo da borda'),
      ...paramControls(EDGE_PARAMS, L.mgen.params, (k, v, b) => A.setMGParam(L, k, v, b)),
      h('button.chip', { style: { marginTop: '8px' }, onclick: () => A.setMG(L, null, structuredClone(L.mgen)) }, icon('x'), 'Remover máscara inteligente'));
    return sec;
  };

  U.refreshProps = () => {
    propsEl.innerHTML = '';
    const L = A.tex.active;
    if (!L) { propsEl.append(h('div.sec', {}, h('div.hint', {}, 'Selecione uma camada.'))); return; }
    const g = L.type === 'gen' ? GENERATORS[L.genType] : L.type === 'adjust' ? ADJUSTMENTS[L.adjType] : null;
    const sec = h('div.sec', {},
      h('div.title', {}, h('div.gi', {}, icon(g ? g.icon : 'paintbrush')), h('b', {}, L.name)),
      L.type === 'adjust' ? null : h('div.row', {}, h('span.lbl', {}, 'Mesclagem'), select(BLEND_MODES, L.blend, (v) => A.setLayerProp(L, 'blend', v, L.blend))),
      slider({ label: 'Opacidade', icon: 'contrast', min: 0, max: 1, step: 0.01, value: L.opacity, fmt: (v) => Math.round(v * 100) + '%', onInput: (v) => { L.opacity = v; A.tex.dirty = true; }, onCommit: (v, s) => { A.setLayerProp(L, 'opacity', v, s); U.refreshLayers(); } }));
    propsEl.append(sec);
    const idSection = (L) => {
      const on = A.idPick === L.id; const im = L.idMask;
      return h('div', { style: { marginTop: '10px' } },
        h('div.hint', { style: { marginBottom: '6px' } }, im?.ids?.length ? `Máscara por ID: ${im.ids.length} ${im.mode === 0 ? 'peça(s)' : im.mode === 2 ? 'ilha(s) UV' : 'material(is)'}.` : 'Máscara por ID: clique nos objetos do modelo para incluí-los (madeira, metal, plástico…).'),
        h('div.field', {}, seg([['Peça', 0, 'box'], ['Material', 4, 'layers-2'], ['Ilha UV', 2, 'square-dashed-mouse-pointer']], im?.mode ?? 0, (v) => { A.setIdMask(L, [], v, 'Modo do ID'); })),
        h('div.chips', {},
          h('button.chip' + (on ? '.on' : ''), { onclick: () => A.toggleIdPick(L) }, icon(on ? 'check' : 'mouse-pointer-click'), on ? 'Concluir escolha' : 'Escolher objetos'),
          im?.ids?.length ? h('button.chip', { onclick: () => A.setIdMask(L, [], im.mode, 'Limpar ID') }, icon('eraser'), 'Limpar') : null,
          L.type === 'group' ? h('button.chip', { onclick: (e) => A.smartMenu(e.currentTarget, L), tip: 'Coloca um material pronto (metal, madeira, plástico…) dentro desta pasta' }, icon('package'), 'Material base') : null));
    };
    if (L.mask || L.type !== 'paint' || L.type === 'group') {
      propsEl.append(h('div.sec', {}, h('div.sec-h', {}, icon('square-split-horizontal'), 'Máscara'),
        L.mask ? h('div', {},
          L.type !== 'paint' ? h('div.hint', { style: { marginBottom: '8px' } }, 'Pincel revela o efeito, borracha esconde (a pintura vai para a máscara).') : h('div.field', {}, seg([['Pintar no conteúdo', 0, 'paintbrush'], ['Pintar na máscara', 1, 'square-split-horizontal']], A.tex.editMask ? 1 : 0, (v) => { A.tex.editMask = !!v; U.refreshLayers(); })),
          h('div.field', {}, h('label', {}, 'Cor do pincel e do balde na máscara (X alterna)'),
            seg([['Branco (mostra)', 0, 'square'], ['Preto (esconde)', 1, 'square-dashed']], A.tex.maskBlack ? 1 : 0, (v) => { if (!!v !== !!A.tex.maskBlack) A.toggleMaskColor(); })),
          h('div.chips', {},
            h('button.chip', { onclick: () => { A.tex.editMask = true; A.fillLayer(false, false, true); } }, icon('square'), 'Tudo branco'),
            h('button.chip', { onclick: () => { A.tex.editMask = true; A.fillLayer(false, true, true); } }, icon('square-dashed'), 'Tudo preto'),
            h('button.chip', { onclick: () => A.removeMask(L) }, icon('x'), 'Remover')),
          idSection(L))
          : h('div', {}, h('div.hint', { style: { marginBottom: '8px' } }, 'Sem máscara: o efeito cobre o modelo todo. Pintar nele cria uma máscara preta automaticamente.'),
            h('div.chips', {}, h('button.chip', { onclick: () => A.addMask(0, L) }, icon('square-dashed'), 'Máscara preta'), h('button.chip', { onclick: () => A.addMask(1, L) }, icon('square'), 'Máscara branca'),
              h('button.chip', { onclick: () => { A.setIdMask(L, [], 0); A.toggleIdPick(L); } }, icon('mouse-pointer-click'), 'Máscara por ID')))));
    }
    if (g && L.type !== 'group') {
      if (g.desc) sec.append(h('div.hint', { style: { margin: '6px 0 2px' } }, g.desc));
      const ps = h('div.sec', {}, h('div.sec-h', {}, icon('sliders-horizontal'), 'Parâmetros'));
      for (const p of g.params) {
        if (p.t === 'color') {
          const sw = h('div.s', { style: { background: L.params[p.k] } }); const val = h('span.v', {}, L.params[p.k]);
          const btn = h('div.colorbtn', {}, h('span.l', {}, p.label), val, sw);
          btn.addEventListener('click', () => {
            const before = L.params[p.k];
            const pop = popover(btn, h('div', {}, miniPicker(L.params[p.k], (v) => { A.setParam(L, p.k, v); sw.style.background = v; val.textContent = v; }),
              h('button.btn.full', { style: { marginTop: '10px' }, onclick: () => { const v = A.S.color; A.setParam(L, p.k, v); sw.style.background = v; val.textContent = v; } }, icon('pipette'), 'Usar cor do pincel')));
            const obs = new MutationObserver(() => { if (!pop.isConnected) { obs.disconnect(); if (L.params[p.k] !== before) { const after = L.params[p.k]; A.pushStruct('Cor', () => { L.params[p.k] = before; A.tex.regenerate(L); U.refreshProps(); }, () => { L.params[p.k] = after; A.tex.regenerate(L); U.refreshProps(); }); } } });
            obs.observe(document.body, { childList: true });
          });
          ps.append(btn);
        } else if (p.t === 'points') {
          ps.append(h('div.hint', { style: { margin: '4px 0 8px' } }, `${(L.params[p.k] || []).length} foco(s) de fogo` + (A.placeMode?.L === L ? ' · clique no modelo para adicionar (Esc termina)' : '')));
        } else if (p.t === 'env') {
          const opts = Object.entries(ENV_PRESETS).map(([k, e]) => [e.name, k]); if (L.envTex) opts.push([L.envName || 'Personalizado', 'custom']);
          ps.append(h('div.row', {}, h('span.lbl', {}, p.label), select(opts, L.params[p.k], (v) => A.setParam(L, p.k, v, L.params[p.k]))));
        } else if (p.t === 'image') {
          const cv = h('canvas.texthumb', { width: 64, height: 64, style: { width: '48px', height: '48px', borderRadius: '6px' } });
          A.texRefCanvas(L.params[p.k]).then((c) => c && cv.getContext('2d').drawImage(c, 0, 0, 64, 64));
          ps.append(h('div.row', { style: { gap: '10px', alignItems: 'center', marginBottom: '8px' } }, cv, h('div.grow', {}, h('div', { style: { fontSize: '12px', color: 'var(--tx1)' } }, A.texInfo(L.params[p.k])?.name || '—')),
            h('button.chip', { onclick: () => A.pickTexture((ref, name) => { A.setParam(L, p.k, ref, L.params[p.k]); if (/^Textura/.test(L.name)) { L.name = name; A.ui.refreshLayers(); } }) }, icon('replace'), 'Trocar')));
        } else if (p.t === 'select') {
          ps.append(h('div.row', {}, h('span.lbl', {}, p.label), select(p.options.map((o, i) => [o, i]), L.params[p.k], (v) => A.setParam(L, p.k, v, L.params[p.k]))));
        } else if (p.t === 'seed') {
          const s = slider({ label: p.label, icon: 'dice-5', min: 0, max: 999, step: 1, value: L.params[p.k], onInput: (v) => A.setParam(L, p.k, v), onCommit: (v, b) => A.setParam(L, p.k, v, b) });
          ps.append(h('div.row', {}, h('div.grow', {}, s), ib('shuffle', 'Semente aleatória', () => { const b = L.params[p.k]; const v = Math.floor(Math.random() * 999); A.setParam(L, p.k, v, b); s.set(v); }, { class: 'sm' })));
        } else {
          ps.append(slider({ label: p.label, min: p.min, max: p.max, step: p.step, value: L.params[p.k], unit: p.unit || '', onInput: (v) => A.setParam(L, p.k, v), onCommit: (v, b) => A.setParam(L, p.k, v, b) }));
        }
      }
      if (g.actions) ps.append(h('div.chips', { style: { marginTop: '8px' } }, g.actions.map((ac) => h('button.chip', { onclick: () => A.genAction(L, ac.id) }, icon(ac.icon), ac.label))));
      propsEl.append(ps);
      if (L.type === 'gen' && !NO_RELIEF.has(L.genType) && !g.mask) propsEl.append(h('div.sec', {}, h('div.sec-h', {}, icon('mountain'), 'Relevo (normal map)'),
        h('div.hint', { style: { marginBottom: '8px' } }, 'O próprio desenho deste gerador vira relevo (fibra da madeira, pernas da corda, arranhões…) e a luz desse relevo é gravada na cor. 0 = desligado.'),
        ...paramControls(RELIEF_PARAMS, L.params, (k, v, b) => A.setParam(L, k, v, b))));
      if (L.type === 'gen' && EDGE_GENS.has(L.genType)) propsEl.append(h('div.sec', {}, h('div.sec-h', {}, icon('brush'), 'Estilo da borda'),
        h('div.hint', { style: { marginBottom: '8px' } }, 'Procedural = borda gerada. Pinceladas/Lascas/Cerdas = borda com cara de pintada à mão.'),
        ...paramControls(EDGE_PARAMS, L.params, (k, v, b) => A.setParam(L, k, v, b))));
    } else {
      propsEl.append(h('div.sec', {}, h('div.sec-h', {}, icon('wand'), 'Ações'),
        h('div.chips', {},
          h('button.chip', { onclick: () => A.fillLayer(false) }, icon('paint-bucket'), 'Preencher'),
          h('button.chip', { onclick: () => A.fillLayer(true) }, icon('scan-eye'), 'Preencher seleção'),
          h('button.chip', { onclick: () => A.fillLayer(false, true) }, icon('eraser'), 'Limpar'))));
    }
    if (L.type === 'paint') propsEl.append(textureSection(L));
    if (L.type === 'paint' || L.type === 'gen') propsEl.append(fxSection(L));
    propsEl.append(smartMaskSection(L));
  };

  // ----- texture layer: scale / repeat / move / rotate the layer's image -----
  const textureSection = (L) => {
    const sec = h('div.sec', {}, h('div.sec-h', {}, icon('grid-3x3'), 'Escala e repetição'));
    if (!L.src) {
      sec.append(h('div.hint', { style: { marginBottom: '8px' } }, 'Transforma o que está nesta camada (ex.: uma textura importada) numa textura que dá para diminuir e repetir sem emenda. O que você pintar depois fica por cima.'),
        h('button.chip', { onclick: () => A.toTextureLayer(L) }, icon('grid-3x3'), 'Ativar escala e repetição'));
      return sec;
    }
    let bx = structuredClone(xfOf(L));
    const live = (patch) => A.setXf(L, patch);
    const commit = (patch) => { A.setXf(L, patch, bx); bx = structuredClone(xfOf(L)); };
    const x = xfOf(L);
    const rx = slider({ label: x.lock ? 'Repetições' : 'Repetições X', icon: 'repeat', min: 0.25, max: 32, step: 0.01, curve: 2.5, value: 1 / x.sx, fmt: (v) => (+v).toFixed(2) + '×',
      onInput: (v) => live(xfOf(L).lock ? { sx: 1 / v, sy: 1 / v } : { sx: 1 / v }), onCommit: (v) => commit(xfOf(L).lock ? { sx: 1 / v, sy: 1 / v } : { sx: 1 / v }) });
    const ry = x.lock ? null : slider({ label: 'Repetições Y', icon: 'repeat', min: 0.25, max: 32, step: 0.01, curve: 2.5, value: 1 / x.sy, fmt: (v) => (+v).toFixed(2) + '×',
      onInput: (v) => live({ sy: 1 / v }), onCommit: (v) => commit({ sy: 1 / v }) });
    sec.append(
      h('div.chips', { style: { marginBottom: '8px' } },
        toggle('Repetir (tile)', x.tile, (v) => commit({ tile: v }), 'repeat'),
        toggle('Travar proporção', x.lock, (v) => { commit(v ? { lock: true, sy: xfOf(L).sx } : { lock: false, sy: xfOf(L).sx }); U.refreshProps(); }, 'lock')),
      rx, ry,
      slider({ label: 'Girar', icon: 'rotate-cw', min: -180, max: 180, step: 1, value: x.rot, unit: '°', onInput: (v) => live({ rot: v }), onCommit: (v) => commit({ rot: v }) }),
      slider({ label: 'Deslocar X', icon: 'move-horizontal', min: -1, max: 1, step: 0.001, value: x.ox, onInput: (v) => live({ ox: v }), onCommit: (v) => commit({ ox: v }) }),
      slider({ label: 'Deslocar Y', icon: 'move-vertical', min: -1, max: 1, step: 0.001, value: x.oy, onInput: (v) => live({ oy: v }), onCommit: (v) => commit({ oy: v }) }),
      h('div.hint', { style: { margin: '4px 0 8px' } }, 'Duplo clique num controle para digitar o valor. A borracha apaga só o que foi pintado por cima; para esconder partes da textura use a máscara.'),
      h('div.chips', {},
        h('button.chip', { onclick: () => { commit({ ...XF_DEFAULT }); U.refreshProps(); } }, icon('rotate-ccw'), 'Resetar'),
        h('button.chip', { onclick: () => A.flattenTexture(L), tip: 'Grava a textura como está na camada (volta a ser uma camada de pintura comum)' }, icon('stamp'), 'Fixar na camada')));
    return sec;
  };

  // ----- modifiers inside the layer (exposure, levels, brightness/contrast…) -----
  const fxSection = (L) => {
    const sec = h('div.sec', {}, h('div.sec-h', {}, icon('sliders-horizontal'), 'Ajustes da camada'));
    let before = structuredClone(L.fx || []);
    const commit = (label) => { A.setFx(L, L.fx, before, label); before = structuredClone(L.fx || []); };
    const list = L.fx || [];
    if (!list.length) sec.append(h('div.hint', { style: { marginBottom: '8px' } }, 'Ajustes que mexem só nesta camada, antes de ela se misturar com as de baixo (exposição, níveis, contraste…). Dá para empilhar vários.'));
    list.forEach((f, i) => {
      const a = ADJUSTMENTS[f.type]; if (!a) return;
      const on = f.on !== false;
      const head = h('div.row', { style: { gap: '6px', alignItems: 'center', margin: i ? '12px 0 6px' : '0 0 6px' } },
        ib(on ? 'eye' : 'eye-off', on ? 'Desligar' : 'Ligar', () => { f.on = !on; commit(on ? 'Desligar ajuste' : 'Ligar ajuste'); U.refreshProps(); }, { class: 'sm' }),
        h('b.grow', { style: { fontSize: '12px', opacity: on ? 1 : 0.5 } }, a.name),
        i > 0 ? ib('arrow-up', 'Subir (aplica antes)', () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; commit('Ordem dos ajustes'); U.refreshProps(); }, { class: 'sm' }) : null,
        i < list.length - 1 ? ib('arrow-down', 'Descer (aplica depois)', () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; commit('Ordem dos ajustes'); U.refreshProps(); }, { class: 'sm' }) : null,
        ib('rotate-ccw', 'Valores padrão', () => { f.params = adjDefaults(f.type); f.amt = 1; commit('Resetar ajuste'); U.refreshProps(); }, { class: 'sm' }),
        ib('trash-2', 'Remover ajuste', () => { list.splice(i, 1); commit('Remover ajuste'); U.refreshProps(); }, { class: 'sm' }));
      sec.append(head);
      if (!on) return;
      sec.append(slider({ label: 'Intensidade', icon: 'contrast', min: 0, max: 1, step: 0.01, value: f.amt ?? 1, fmt: (v) => Math.round(v * 100) + '%',
        onInput: (v) => { f.amt = v; A.setFx(L, L.fx); }, onCommit: (v) => { f.amt = v; commit(); } }));
      sec.append(...paramControls(a.params, f.params, (k, v, b) => { f.params[k] = v; if (b === undefined) A.setFx(L, L.fx); else commit(); }));
    });
    sec.append(h('div.row', { style: { marginTop: '10px' } }, h('span.lbl', {}, 'Adicionar'),
      select([['Escolher ajuste…', ''], ...FX_ORDER.map((k) => [ADJUSTMENTS[k].name, k])], '', (v) => {
        if (!v) return; L.fx = [...(L.fx || []), { type: v, params: adjDefaults(v), on: true, amt: 1 }]; commit('Novo ajuste'); U.refreshProps();
      })));
    return sec;
  };

  // ================= STATUS =================
  const status = {
    model: h('span', {}, icon('box'), '—'), tris: h('span'), parts: h('span'), size: h('span'),
    hover: h('span', { style: { color: 'var(--acc)' } }), tool: h('span', { style: { marginLeft: 'auto' } }),
    pbar: h('div.pbar', {}, h('div')),
  };
  status.gpu = h('span.gpuinfo', { style: { cursor: 'pointer' }, onclick: () => A.gpuHelp() });
  const statusEl = h('footer.status', {}, status.model, status.tris, status.parts, status.size, status.hover, status.tool, status.gpu, h('span', {}, icon('pen-tool'), status.pbar));
  U.setGPU = (name, kind) => { status.gpu.innerHTML = ''; status.gpu.append(icon(kind === 'ok' ? 'cpu' : 'triangle-alert'), name); status.gpu.style.color = kind === 'ok' ? '' : '#ffb454'; status.gpu.setAttribute('tip', kind === 'ok' ? 'Placa de vídeo em uso' : 'Clique: como fazer o app usar a placa de vídeo dedicada'); };
  U.setUpdate = (on) => { U.updB.style.display = on ? 'inline-flex' : 'none'; };
  U.setInstall = (on) => { U.instB.style.display = on ? 'inline-flex' : 'none'; };
  U.setSaveState = (st) => {
    saveState.innerHTML = ''; saveState.className = 'savestate ' + st;
    const t = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const map = { dirty: ['circle-dot', 'Alterações não salvas'], auto: ['hard-drive', 'Auto-salvo ' + t], saved: ['circle-check', 'Salvo ' + t] };
    const [ic, txt] = map[st] || map.saved; saveState.append(icon(ic), txt);
    saveState.dataset.tip = st === 'auto' ? 'Seguro no navegador. Ctrl+S grava o arquivo no disco.' : st === 'dirty' ? 'Salvando automaticamente em instantes…' : 'Arquivo salvo no disco';
  };
  U.setPressure = (p, m) => { status.pbar.firstChild.style.width = m == null ? '0%' : Math.round(m * 100) + '%'; if (U.curveEl?.isConnected && p != null) U.curveEl.showPressure(p); };

  // ================= ASSEMBLE =================
  const app = h('div');
  app.id = 'app';
  app.append(top, toolbar, left, viewEl, right, statusEl);
  document.body.append(app);
  U.app = app;

  // ================= REFRESHERS =================
  U.refreshTools = () => {
    for (const [id, b] of Object.entries(toolBtns)) b.classList.toggle('on', A.S.tool === id);
    symB.classList.toggle('on', A.S.sym); restrictB.classList.toggle('on', A.S.restrict);
    U.refreshToolOpts?.();
    const hints = { lasso: 'Laço · arraste para selecionar · Ctrl+D desmarca · Ctrl+Shift+I inverte', particles: 'Partículas · Escorrido: clique = escorre um pouco · segure = escorre até o fim da peça', stamp: 'Carimbo · clique e arraste: distância = tamanho, direção = rotação', clone: 'Clonar · Alt+clique define origem', blur: 'Desfocar · suaviza a pintura da camada', gradient: 'Gradiente · arraste da cor 1 até a cor 2', brush: 'Pincel · Alt+arrastar gira · Ctrl+arrastar tamanho · Shift+clique linha reta', eraser: 'Borracha · ponta da caneta Wacom também apaga', fill: 'Balde · clique numa peça · Alt+clique = só a ilha UV · Shift = peças selecionadas · modo Face: arraste um retângulo', picker: 'Conta-gotas · clique para pegar a cor', select: 'Selecionar · Shift adiciona · Alt+clique = só a ilha UV · duplo clique isola · H esconde' };
    status.tool.textContent = hints[A.S.tool] || '';
  };
  U.refreshSwatches = () => { c1.style.background = A.S.color; c2.style.background = A.S.color2; };
  U.refreshHistory = () => { undoB.disabled = !A.history?.canUndo; redoB.disabled = !A.history?.canRedo; };
  U.refreshView = () => {
    const vp = A.viewport; if (!vp) return;
    layoutSeg.querySelectorAll('.ib').forEach((b) => b.classList.toggle('on', b.dataset.l === vp.layout));
    litB.classList.toggle('on', !!vp.mode.lit); litB.dataset.tip = ['Visualização: sem luz (clique: luz)', 'Visualização: com luz (clique: modo AC)', 'Visualização: modo AC (clique: sem luz)'][vp.mode.lit ? (vp.mode.lit === 2 ? 2 : 1) : 0] + '|L'; wireB.classList.toggle('on', vp.mode.wire); pixB.classList.toggle('on', !!A.tex.nearestView);
    grayB.classList.toggle('on', !!vp.mode.gray); mapB.classList.toggle('on', vp.mode.mapView !== 0); retroB.classList.toggle('on', A.tex.retro.enabled);
    U.fsB?.classList.toggle('on', !!document.fullscreenElement);
    U.recB?.classList.toggle('on', !!A.rec); if (U.recB) U.recB.style.color = A.rec ? '#ff5d5d' : '';
    labels.l3.style.display = vp.layout === '2d' ? 'none' : 'flex'; labels.l3.style.left = '12px';
    labels.l2.style.display = vp.layout === '3d' ? 'none' : 'flex'; labels.l2.style.left = vp.layout === 'split' ? (vp.r2d.x + 12) + 'px' : '12px';
    divider.style.display = vp.layout === 'split' ? 'block' : 'none'; if (vp.r2d) divider.style.left = (vp.r2d.x - 1) + 'px';
    vp.needsRender = true;
  };
  U.refreshAll = () => {
    U.refreshTools(); U.refreshSwatches(); U.refreshHistory(); U.refreshView(); U.refreshLayers(); U.refreshParts();
    U.setLeftTab(A.S.leftTab);
    empty.style.display = A.model ? 'none' : 'grid';
    vtools.style.display = A.model ? 'flex' : 'none';
    projName.innerHTML = ''; if (A.model) projName.append(h('b', {}, A.S.name), ` · ${A.tex.size}px`);
    status.model.lastChild.textContent = A.model ? A.model.name : 'nenhum modelo';
    status.tris.textContent = A.model ? `${A.model.tris.toLocaleString('pt-BR')} tris` : '';
    status.size.textContent = A.tex.size ? `${A.tex.size}×${A.tex.size}` : '';
    A.updateCursorStyle?.();
  };
  new ResizeObserver(() => U.refreshView()).observe(viewEl);

  // ================= EXPORT DIALOG =================
  U.openExport = async () => {
    if (!A.model) return toast('Abra um modelo primeiro.');
    await A.loadExportPrefs();
    const r = A.tex.retro;
    const o = { size: r.enabled ? Math.min(r.res, 4096) : A.tex.size, format: 'png', quality: 0.92, retro: r.enabled, down: r.enabled ? r.down : 1, name: A.S.name };
    const prev = A.exportPrefsFor(); if (prev) for (const k of Object.keys(prev)) if (prev[k] !== undefined) o[k] = prev[k];
    const dirLbl = h('span', { style: { flex: '1', fontSize: '12px', color: 'var(--tx1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } });
    const showDir = () => { dirLbl.textContent = A.exportDir ? A.exportDir.name : 'Nenhuma ainda (pergunta no primeiro Exportar)'; };
    showDir();
    const folderField = A.canPickFolder ? h('div.field', {}, h('label', {}, 'Pasta (lembrada · mesmo nome = substitui o arquivo)'),
      h('div.row', { style: { gap: '8px', alignItems: 'center' } }, icon('folder'), dirLbl,
        h('button.chip', { onclick: async () => { await A.chooseExportDir(); showDir(); } }, icon('folder-open'), A.exportDir ? 'Trocar' : 'Escolher'))) : null;
    const qual = slider({ label: 'Qualidade JPG', min: 0.5, max: 1, step: 0.01, value: o.quality, fmt: (v) => Math.round(v * 100) + '%', onInput: (v) => { o.quality = v; } });
    qual.style.display = o.format === 'jpg' ? 'block' : 'none';
    const nameIn = h('input.cp-hex', { value: o.name, style: { textTransform: 'none', fontFamily: 'var(--font)' } });
    nameIn.addEventListener('keydown', (e) => e.stopPropagation());
    modal({
      title: 'Exportar textura', icon: 'download',
      body: h('div', {},
        h('div.field', {}, h('label', {}, 'Nome do arquivo'), nameIn),
        h('div.field', {}, h('label', {}, 'Tamanho'), seg([128, 256, 512, 1024, 2048, 4096].map((v) => [v >= 1024 ? v / 1024 + 'K' : String(v), v]), o.size, (v) => { o.size = v; })),
        folderField,
        h('div.field', {}, h('label', {}, 'Formato'), seg([['PNG', 'png', 'image'], ['JPG', 'jpg', 'image']], o.format, (v) => { o.format = v; qual.style.display = v === 'jpg' ? 'block' : 'none'; })),
        qual,
        h('div.field', {}, h('label', {}, 'Redução de tamanho'), seg([['Pixel (nearest)', 0], ['Suave (média)', 1]], o.down, (v) => { o.down = v; })),
        toggle('Aplicar Estilo do jogo + retrô (noise, cor, posterizar, dither, paleta)', o.retro, (v) => { o.retro = v; }, 'gamepad-2'),
        h('div.hint', { style: { marginTop: '10px' } }, 'As bordas das ilhas de UV recebem preenchimento automático (padding), sem costura no jogo.')),
      actions: [{ label: 'Vários projetos…', icon: 'files', run: () => A.batchExport() }, { label: 'Cancelar' },
        ...(A.canPickFolder ? [{ label: 'Só baixar', icon: 'download', run: () => { o.name = nameIn.value.trim() || 'textura'; A.exportTexture({ ...o, toFolder: false }); } }] : []),
        { label: 'Exportar', icon: A.canPickFolder ? 'save' : 'download', primary: true, run: () => { o.name = nameIn.value.trim() || 'textura'; A.exportTexture(o); } }],
    });
  };

  function showKeys() {
    const k = [['Pincel / Borracha', 'B / E'], ['Balde / Conta-gotas', 'G / I'], ['Selecionar peças', 'Q'], ['Simetria X', 'M'], ['Trocar cores', 'X'], ['Tamanho do pincel', '[ ]'], ['Dureza', 'Shift+[ ]'], ['Tamanho arrastando', 'Ctrl+arrastar'], ['Girar câmera', 'Alt+arrastar / botão direito / Espaço'], ['Mover câmera', 'Botão do meio / Alt+Shift'], ['Zoom', 'Roda / Alt+direito'], ['Girar a luz', 'Shift+botão direito'], ['Pegar cor rápido', 'Alt+clique'], ['Linha reta', 'Shift+clique'], ['Enquadrar', 'F'], ['Esconder / isolar / mostrar', 'H / Shift+H / Alt+H'], ['3D / Split / UV', '1 / 2 / 3'], ['Luz / Wire / Pixels', 'L / W / P'], ['Esconder painéis', 'Tab'], ['Desfazer / Refazer', 'Ctrl+Z / Ctrl+Shift+Z'], ['Salvar / Exportar', 'Ctrl+S / Ctrl+E']];
    modal({ title: 'Atalhos', icon: 'keyboard', body: h('div.keys', {}, k.map(([a, b]) => [h('span', {}, a), h('kbd', {}, b)])) });
  }

  { const rp = U.refreshProps; U.refreshProps = (...a) => { const r = rp(...a); arrangeSections(propsEl, 'props'); return r; }; }
  return U;
}
