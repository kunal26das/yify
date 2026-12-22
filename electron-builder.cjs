const brand = require('./config/brand.json');

module.exports = {
    appId: 'io.github.kunal26das.yify.desktop',
    productName: brand.appName,
    copyright: 'Copyright © kunal26das',
    directories: {
        output: 'desktop-dist',
        buildResources: 'desktop/assets',
    },
    extraMetadata: {
        main: 'desktop/main.js',
    },
    files: [
        'desktop/**/*',
        '!desktop/**/*.test.cjs',
        '!desktop/screenshot.js',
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
};
