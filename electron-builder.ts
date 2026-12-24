import type {Configuration} from 'electron-builder';
import brand from './config/brand.json' with {type: 'json'};

const config = {
    appId: 'io.github.kunal26das.yify.desktop',
    productName: brand.appName,
    copyright: 'Copyright © kunal26das',
    directories: {
        output: 'desktop-dist',
        buildResources: 'desktop/assets',
    },
    extraMetadata: {
        main: 'desktop/main.cts',
    },
    files: [
        'desktop/**/*',
        '!desktop/**/*.test.mts',
        '!desktop/screenshot.cts',
        'config/brand.json',
        'config/webHeaders.cjs',
        'package.json',
    ],
    extraResources: [
        {from: 'dist-desktop', to: 'dist'},
    ],
    beforeBuild: async () => false,
    mac: {
        category: 'public.app-category.entertainment',
        target: ['dmg', 'zip'],
        icon: 'desktop/assets/icon.png',
    },
    win: {
        target: ['nsis'],
        icon: 'desktop/assets/icon.png',
    },
    linux: {
        target: ['AppImage'],
        category: 'AudioVideo',
        icon: 'desktop/assets/icon.png',
    },
} satisfies Configuration;

export default config;
