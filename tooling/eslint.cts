import type {FixupConfigArray} from '@eslint/compat';

const {fixupConfigRules}: typeof import('@eslint/compat') = require('@eslint/compat');
const expoConfig: FixupConfigArray = require('eslint-config-expo/flat');

module.exports = fixupConfigRules(expoConfig);
