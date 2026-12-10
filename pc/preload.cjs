const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('vcDesktop', {
  platform: 'pc',
  isDesktop: true,
});
