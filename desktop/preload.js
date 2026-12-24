const {contextBridge, ipcRenderer} = require('electron');

const API_ORIGIN_ARGUMENT = '--yify-api-origin=';
const APP_ORIGIN_ARGUMENT = '--yify-app-origin=';
const GOOGLE_SIGN_IN_ARGUMENT = '--yify-google-sign-in=';
const SETTINGS_CHANNEL = 'yify:notification-settings';
const GOOGLE_SIGN_IN_CHANNEL = 'yify:google-sign-in';
const GOOGLE_SIGN_IN_CANCEL_CHANNEL = 'yify:google-sign-in-cancel';

function argument(prefix) {
    const value = process.argv.find((entry) => entry.startsWith(prefix));
    return value === undefined ? '' : value.slice(prefix.length);
}

const googleSignIn = argument(GOOGLE_SIGN_IN_ARGUMENT) === '1'
    ? {
        signInWithGoogle: () => ipcRenderer.invoke(GOOGLE_SIGN_IN_CHANNEL),
        cancelGoogleSignIn: () => ipcRenderer.send(GOOGLE_SIGN_IN_CANCEL_CHANNEL),
    }
    : {};

if (globalThis.location && globalThis.location.origin === argument(APP_ORIGIN_ARGUMENT)) {
    contextBridge.exposeInMainWorld('yifyDesktop', {
        isDesktop: true,
        platform: process.platform,
        apiOrigin: argument(API_ORIGIN_ARGUMENT),
        setNotificationSettings: (value) => ipcRenderer.send(SETTINGS_CHANNEL, value),
        ...googleSignIn,
    });
}
