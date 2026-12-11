const { ipcRenderer, contextBridge } = require('electron')
const api = {}
for (const name of [
  'init',
  'partial',
  'open',
  'list',
  'save',
  'config',
  'abliterationModels',
  'importBook',
  'generate',
  'images',
  'cover',
  'store',
  'cancel',
  'export',
  'share',
]) {
  api[name] = (arg) => ipcRenderer.invoke(name, arg)
}
for (const name of ['stream', 'annotation']) {
  api[name] = (listener) => {
    const fn = (_, item) => listener(item)
    ipcRenderer.on(name, fn)
    return () => ipcRenderer.removeListener(name, fn)
  }
}
contextBridge.exposeInMainWorld('quire', api)
