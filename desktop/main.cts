import type {AppModule} from './app.cts';

const electron: typeof import('electron') = require('electron');
const {startDesktop}: AppModule = require('./app.cts');

startDesktop({electron});
