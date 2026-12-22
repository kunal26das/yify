const {contextBridge, ipcRenderer} = require('electron');

const API_ORIGIN_ARGUMENT = '--yify-api-origin=';
const APP_ORIGIN_ARGUMENT = '--yify-app-origin=';
const SETTINGS_CHANNEL = 'yify:notification-settings';

function argument(prefix) {
    const value = process.argv.find((entry) => entry.startsWith(prefix));
    return value === undefined ? '' : value.slice(prefix.length);
}

if (globalThis.location && globalThis.location.origin === argument(APP_ORIGIN_ARGUMENT)) {
    contextBridge.exposeInMainWorld('yifyDesktop', {
        isDesktop: true,
        platform: process.platform,
        apiOrigin: argument(API_ORIGIN_ARGUMENT),
        setNotificationSettings: (value) => ipcRenderer.send(SETTINGS_CHANNEL, value),
    });
}
