import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('cockpit', {
  versao: '0.0.1'
})
