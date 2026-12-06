/* Desktop bridge: when the page runs inside the Planner desktop app (window.desktop is set by its preload),
   this connects the native menus, Open/Save dialogs and .planner files to the app. In a browser it does nothing. */
'use strict';
(function () {
  const D = window.desktop; if (!D || !D.isDesktop) return;
  document.documentElement.classList.add('is-desktop');
  let links = {};
  const refreshLinks = async () => { try { links = await D.links() || {}; } catch (e) { links = {}; } };
  const base = f => String(f || '').split(/[\\/]/).pop();
  const projectText = () => JSON.stringify(S.project);
  async function openFromDisk(f) {
    if (!f) return;
    const ext = (f.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    const native = ext === '.planner' || ext === '.json';
    try {
      if (native && f.path) { const pid = await D.findLinked(f.path); if (pid) { await openProject(pid, 'overview'); toast(`${base(f.path)} opened`); return; } }
      toast('Opening ' + f.name);
      const v = await importFile(new File([f.bytes], f.name));
      show(v); await loadList(); go('overview');
      if (native && f.path) { await D.link(v.project.id, f.path); await refreshLinks(); toast(`${base(f.path)} opened. Changes save to this file as you work.`, { ms: 5000 }); }
      else toast(`Imported ${f.name}: ${S.project.activities.length} activities, ${S.project.relationships.length} links. Save as a .planner file to keep it in your own folder.`, { ms: 7000, action: { label: 'Save as…', fn: () => save(true) } });
    } catch (err) { toast((err && (err.detail || err.message)) || 'Could not open that file', { ms: 9000 }); }
  }
  async function save(as) {
    if (!S.project) return toast('Open a programme first');
    const id = S.project.id; let file = !as && links[id];
    if (file) { file = await D.save(id, projectText()); toast(`Saved to ${base(file)}`); return; }
    file = await D.saveAs(id, S.project.name, projectText()); if (!file) return;
    await refreshLinks(); toast(`Saved as ${base(file)}. Changes now save to this file as you work.`, { ms: 5000, action: { label: 'Show in folder', fn: () => D.reveal(file) } });
  }
  const typing = () => { const a = document.activeElement; return a && (a.matches('input, textarea, select') || a.isContentEditable); };
  const need = fn => () => { if (!S.project) return toast('Open a programme first'); fn(); };
  const about = async v => { let i = {}; try { i = await D.info(); } catch (e) { } modal('Planner', `<p class="lede" style="margin-top:0">Construction programme planning on the desktop.</p><table class="ov-table"><tbody><tr><td>Version</td><td>${esc(v || i.version || '')}</td></tr><tr><td>Programmes are kept in</td><td class="mono" style="word-break:break-all">${esc(i.dataDir || '')}</td></tr><tr><td>Licence</td><td>Preview build: no account or licence needed</td></tr></tbody></table><p class="hint">Opens and saves Primavera P6 (XER and XML), Asta Powerproject and MS Project (XML) files and its own .planner files. Works offline.</p>`, null, 'Close'); };
  const H = {
    new: () => startFlow(), newTemplate: () => newFromTemplateDialog(),
    save: () => save(false), saveAs: () => save(true),
    reveal: () => { const f = S.project && links[S.project.id]; if (f) D.reveal(f); else toast('This programme is not saved to a file yet. Use Save as.'); },
    export: fmt => { if (!S.project) return toast('Open a programme first'); if (fmt === 'csv') return exportCsv(); if (fmt === 'pic') return pictureDialog(); return exportCheck(fmt); },
    pdf: need(printSheet), home: () => go('projects'),
    undo: () => { if (typing()) document.execCommand('undo'); else if (S.project) act('/undo'); },
    redo: () => { if (typing()) document.execCommand('redo'); else if (S.project) act('/redo'); },
    palette: () => openPalette(),
    go: screen => { if (!S.project) return toast('Open a programme first'); go(screen); },
    theme: () => toggleTheme(),
    site: need(() => siteUpdateSheet()), sequence: need(() => sequenceDialog()), level: need(levelDialog),
    baseline: need(() => $('#btnBaseline').click()), revision: need(revisionDialog), compare: need(() => compareSheet()),
    schedOpts: need(schedOptionsDialog), calendars: need(calendarsDialog),
    help: () => helpSheet('brief'), shortcuts: () => shortcutsSheet(), about,
  };
  D.onMenu((cmd, arg) => { const f = H[cmd]; if (f) f(arg); });
  // files the app was started with (double-click, Open With) wait until it has finished starting
  const queue = []; const whenReady = f => { if (window.__appReady) openFromDisk(f); else queue.push(f); };
  const drain = async () => { const q = queue.splice(0).concat(await D.pending().catch(() => []) || []); for (const f of q) await openFromDisk(f); };
  if (window.__appReady) drain(); else document.addEventListener('planner:ready', drain);
  D.onOpenFile(whenReady);
  D.onError(msg => toast(msg, { ms: 9000 }));
  // the page's own "Import" buttons and drag-and-drop open through the desktop, so .planner files stay linked to their file
  document.addEventListener('click', e => { const t = e.target; if (t && t.id === 'fileIn') { e.preventDefault(); D.openDialog().then(whenReady); } }, true);
  document.addEventListener('drop', e => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return; const p = D.pathFor(f); if (!p) return; e.preventDefault(); e.stopImmediatePropagation(); document.body.classList.remove('dropping'); f.arrayBuffer().then(b => openFromDisk({ name: f.name, path: p, bytes: new Uint8Array(b) })); }, true);
  // window title: the programme and the file it saves to
  let lastTitle = '';
  setInterval(() => { const p = typeof S !== 'undefined' && S.screen !== 'projects' ? S.project : null; const f = p && links[p.id]; const t = p ? `${p.name}${f ? ' — ' + base(f) : ''} — Planner` : 'Planner'; if (t !== lastTitle) { document.title = t; lastTitle = t; } }, 700);
  refreshLinks();
})();
