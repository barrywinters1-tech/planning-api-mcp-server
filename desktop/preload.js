// The only bridge between the page and the machine: a small, fixed set of calls. The page cannot reach Node or the file system.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,
  store: {
    readAll: () => ipcRenderer.sendSync('store:readAll'),            // {id: json text} of every programme on disk
    write: (id, text) => ipcRenderer.send('store:write', String(id), String(text)),
    remove: id => ipcRenderer.send('store:remove', String(id)),
  },
  openDialog: () => ipcRenderer.invoke('file:open'),                 // {name, path, bytes} or null
  saveAs: (id, name, text) => ipcRenderer.invoke('file:saveAs', String(id), String(name || ''), String(text)),
  save: (id, text) => ipcRenderer.invoke('file:save', String(id), String(text)),
  link: (id, file) => ipcRenderer.invoke('file:link', String(id), String(file)),
  links: () => ipcRenderer.invoke('file:links'),
  findLinked: file => ipcRenderer.invoke('file:findLinked', String(file)),
  reveal: file => ipcRenderer.invoke('file:reveal', String(file)),
  info: () => ipcRenderer.invoke('app:info'),
  pending: () => ipcRenderer.invoke('file:pending'),                 // files the app was started with, once the page is ready
  pathFor: file => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  onMenu: cb => ipcRenderer.on('menu', (e, cmd, arg) => cb(cmd, arg)),
  onOpenFile: cb => ipcRenderer.on('open-file', (e, f) => cb(f)),
  onError: cb => ipcRenderer.on('desktop:error', (e, msg) => cb(msg)),
});
