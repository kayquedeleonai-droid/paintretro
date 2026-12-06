import { toast } from './ui/dom.js';

// Installable app (PWA): install prompt, offline cache and an "Atualizar" button when a new version is deployed.
export function initPWA(app) {
  let deferred = null;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  app.isInstalled = standalone();
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; app.ui.setInstall(!standalone()); });
  addEventListener('appinstalled', () => { deferred = null; app.ui.setInstall(false); toast('PaintRetro instalado! Abra pelo menu Iniciar ou pelo atalho na área de trabalho.', 'ok', 7000); });
  app.installApp = async () => {
    if (deferred) { deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; app.ui.setInstall(false); return; }
    toast('No Chrome/Edge: menu ⋮ → "Instalar PaintRetro" (ou o ícone de instalar na barra de endereço).', 'info', 8000);
  };
  app.toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => toast('Tela cheia bloqueada pelo navegador. Use F11.'));
  };
  document.addEventListener('fullscreenchange', () => app.ui.refreshView?.());

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    const check = () => reg.update().catch(() => {});
    setInterval(check, 15 * 60 * 1000); addEventListener('focus', check);
    const waiting = (w) => { app.pendingSW = w; app.ui.setUpdate(true); toast('Nova versão do PaintRetro disponível: clique em "Atualizar".', 'ok', 8000); };
    if (reg.waiting && navigator.serviceWorker.controller) waiting(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) waiting(nw); });
    });
  }).catch((e) => console.warn('SW', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) return; reloading = true; location.reload(); });
  app.applyUpdate = async () => {
    if (!app.pendingSW) return;
    app.progress('Salvando e atualizando…', 0.5);
    try { await app.runAutosave(); } catch { /* ignore */ }
    if (app.model) sessionStorage.setItem('pr-autorecover', '1');
    app.pendingSW.postMessage('skipWaiting');
  };
}
