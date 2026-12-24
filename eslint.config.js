const path = require('path');
const {defineConfig} = require('eslint/config');
const expoConfig = require('./tooling/eslint.cts');

const FEATURES = ['shell', 'home', 'search', 'title', 'person', 'player', 'library', 'sync', 'account', 'settings', 'you', 'monetization', 'alerts', 'legacy', 'anime'];

const EFFECT = 'CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/]';
const NAV_MESSAGE = 'Navigation and URL writes belong in event handlers, never in effects (YIFY-36). Render <Redirect> for render-time redirects.';
const NAV_IN_EFFECT = [
  {selector: `${EFFECT} CallExpression[callee.property.name='setParams']`, message: NAV_MESSAGE},
  {selector: `${EFFECT} CallExpression[callee.object.name=/^(router|navigation)$/][callee.property.name=/^(replace|push|navigate|dismissTo|back)$/]`, message: NAV_MESSAGE},
  {selector: `${EFFECT} CallExpression[callee.object.name=/^(url|[a-z]+Url)$/][callee.property.name='commit']`, message: NAV_MESSAGE},
];
const DIALOG_MESSAGE = 'System dialogs are banned. Use useConfirm() from src/core/ui/components/ConfirmDialog.';
const SYSTEM_DIALOGS = [
  {selector: "CallExpression[callee.object.name='Alert'][callee.property.name='alert']", message: DIALOG_MESSAGE},
  {selector: "CallExpression[callee.object.name='window'][callee.property.name=/^(alert|confirm|prompt)$/]", message: DIALOG_MESSAGE},
];
const TOKEN_MESSAGE = 'Use theme tokens from src/core/ui/theme for colours, type and shape.';
const TOKENS = [
  {selector: 'Literal[value=/^#[0-9A-Fa-f]{3,8}$/]', message: TOKEN_MESSAGE},
  {selector: 'Literal[value=/^(rgb|rgba|hsl|hsla)\\(/]', message: TOKEN_MESSAGE},
  {selector: 'Property[key.name=/^(fontSize|lineHeight|letterSpacing|fontFamily|fontWeight)$/]', message: TOKEN_MESSAGE},
  {selector: "Property[key.name='borderRadius'][value.type='Literal']", message: TOKEN_MESSAGE},
];
const PLATFORM_OS = {
  selector: "MemberExpression[object.name='Platform'][property.name='OS']",
  message: 'Split by platform with .web.ts(x) twins in a platform adapter folder (src/core/platform, src/core/ui, src/features/<name>/platform).',
};
const TYPEOF_DOM = {
  selector: "UnaryExpression[operator='typeof'][argument.name=/^(window|document|navigator)$/]",
  message: 'Environment checks live in platform adapter folders.',
};
const HAS_OWN_MESSAGE = 'Object.hasOwn is missing in browsers before Chrome 93, Firefox 92 and Safari 15.4, where it blanked every page (YIFY-3C). Use hasOwn() from src/core/domain/objects.';
const methodCall = (names) => `CallExpression > MemberExpression.callee:matches([computed=false][property.name=/^(${names})$/], [computed=true][property.value=/^(${names})$/])`;
const BROWSER_BASELINE = [
  {
    selector: "MemberExpression[object.name='Object']:matches([computed=false][property.name='hasOwn'], [computed=true][property.value='hasOwn'])",
    message: HAS_OWN_MESSAGE,
  },
  {selector: "VariableDeclarator[init.name='Object'] > ObjectPattern.id > Property[key.name='hasOwn']", message: HAS_OWN_MESSAGE},
  {selector: methodCall('at'), message: 'Array.prototype.at is missing in browsers before Chrome 92, Firefox 90 and Safari 15.4. Index the array instead.'},
  {selector: methodCall('findLast|findLastIndex'), message: 'Array.prototype.findLast and findLastIndex are missing in browsers before Chrome 97, Firefox 104 and Safari 15.4. Loop from the end instead.'},
  {selector: methodCall('toSorted|toReversed|toSpliced'), message: 'Array.prototype.toSorted, toReversed and toSpliced are missing in browsers before Chrome 110, Firefox 115 and Safari 16. Change a copy instead.'},
  {selector: "CallExpression[callee.name='structuredClone']", message: 'structuredClone is missing in browsers before Chrome 98, Firefox 94 and Safari 15.4. Copy the value explicitly instead.'},
  {selector: "MemberExpression[object.name=/^(Object|Map)$/][property.name='groupBy']", message: 'Object.groupBy and Map.groupBy are missing in browsers before Chrome 117, Firefox 119 and Safari 17.4. Group in a loop instead.'},
];
const wholeFile = (message) => ({selector: 'Program', message});
const NODE_GLOBALS = Object.fromEntries([
  '__dirname', '__filename', 'Buffer', 'process', 'require', 'module', 'exports', 'console', 'URL', 'URLSearchParams',
  'fetch', 'Response', 'Request', 'Headers', 'AbortController', 'AbortSignal', 'TextEncoder', 'TextDecoder',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'structuredClone',
].map((name) => [name, 'readonly']));

const yify = {
  rules: {
    'no-comments': {
      meta: {type: 'problem', schema: []},
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (comment.type === 'Shebang') continue;
              context.report({loc: comment.loc, message: 'Comments are not allowed in this codebase.'});
            }
          },
        };
      },
    },
    'browser-baseline': {
      meta: {type: 'problem', schema: []},
      create(context) {
        return Object.fromEntries(BROWSER_BASELINE.map(({selector, message}) => [selector, (node) => context.report({node, message})]));
      },
    },
  },
};

const zones = [
  {target: './src/core', from: ['./src/features', './src/server', './app'],
    message: 'core must not depend on features, server code or routes.'},
  {target: './src/core/domain', from: './src/core', except: ['./domain'],
    message: 'core/domain imports only core/domain.'},
  {target: './src/core/config', from: './src/core', except: ['./config', './domain'],
    message: 'core/config holds constants and may import only core/domain.'},
  {target: './src/features', from: ['./src/server', './app'],
    message: 'features must not import server code or routes.'},
  ...FEATURES.map((feature) => ({
    target: `./src/features/${feature}`,
    from: './src/features/**',
    except: [`**/src/features/${feature}/**`, '**/src/features/*/public/**'],
    message: `features/${feature} may use other features only through their public/ folder.`,
  })),
  {target: './src/server', from: ['./src/core', './src/features', './app'], except: ['./domain', './config'],
    message: 'server code imports only src/server, src/core/domain and src/core/config.'},
  {target: './app', from: './src/features/**',
    except: ['**/src/features/*/screens/**', '**/src/features/*/public/**'],
    message: 'Routes import feature screens or public modules only.'},
  {target: './app/**/*.tsx', from: './src/server',
    message: 'Only +api.ts and +middleware.ts may use server code; pages are prerendered at export time.'},
];

const NODE_TYPESCRIPT = ['**/*.cts', '**/*.mts'];
const ESM_ONLY_GLOBALS = ['require', 'module', 'exports', '__dirname', '__filename'].map((name) => ({
  name,
  message: 'An .mts file is an ES module: use import, import.meta.dirname, import.meta.filename or createRequire(import.meta.url).',
}));
const withNodeTypeScript = (list) => [...new Set([...list, '.cts', '.mts'])];
const nodeTypeScriptConfigs = expoConfig
  .filter((config) => config.files?.includes('**/*.ts'))
  .map((config) => ({
    ...config,
    files: NODE_TYPESCRIPT,
    settings: {
      ...config.settings,
      'import/extensions': withNodeTypeScript(config.settings['import/extensions']),
      'import/parsers': {'@typescript-eslint/parser': withNodeTypeScript(config.settings['import/parsers']['@typescript-eslint/parser'])},
      'import/resolver': {
        node: {extensions: withNodeTypeScript(config.settings['import/resolver'].node.extensions)},
        typescript: {project: path.join(__dirname, 'tsconfig.tools.json'), alwaysTryTypes: true},
      },
    },
  }));

const TEST_RUNNER_GLOBS = require('./package.json').scripts.test.match(/'[^']+'/g).map((glob) => glob.slice(1, -1));

const CLIENT = ['src/core/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}'];
const ALLOWED_TWINS = [
  'src/core/platform/**',
  'src/core/ui/**',
  'src/features/*/platform/**',
  'src/core/api/baseUrl.web.ts',
  'src/core/query/lifecycle.web.ts',
  'src/core/storage/kv.web.ts',
];

module.exports = defineConfig([
  expoConfig,
  ...nodeTypeScriptConfigs,
  {
    ignores: [
      'android/**', 'ios/**', 'dist/**', 'dist-fixtures/**', 'dist-preview/**', 'dist-hosting/**', 'dist-desktop/**', 'public/**', 'assets/**', '**/node_modules/**',
      'desktop-dist/**', 'store-artifacts/**', 'docs/**', '.claude/**', '.expo/**', 'expo-env.d.ts',
    ],
  },
  {
    files: ['**/*.{js,cjs,mjs,ts,tsx,cts,mts}'],
    plugins: {yify},
    rules: {'yify/no-comments': 'error'},
  },
  {
    files: ['**/*.cjs', '**/*.cts', 'desktop/**/*.js', '*.config.js'],
    languageOptions: {sourceType: 'commonjs', globals: NODE_GLOBALS, parserOptions: {ecmaFeatures: {globalReturn: true}}},
    rules: {'@typescript-eslint/no-require-imports': 'off'},
  },
  {
    files: ['**/*.mjs', '**/*.mts'],
    languageOptions: {sourceType: 'module', globals: NODE_GLOBALS},
  },
  {
    files: ['**/*.mts'],
    rules: {'no-restricted-globals': ['error', ...ESM_ONLY_GLOBALS]},
  },
  {
    files: ['**/*.{ts,tsx}'],
    settings: {
      'import/resolver': {typescript: {project: path.join(__dirname, 'tsconfig.json'), alwaysTryTypes: true}},
    },
    rules: {
      'import/no-restricted-paths': ['error', {basePath: __dirname, zones}],
      'no-restricted-imports': ['error', {
        paths: [{name: 'expo-router', importNames: ['router'],
          message: 'Use useRouter(), <Link> or <Redirect>. The global router throws before the root navigator mounts (YIFY-2R).'}],
      }],
    },
  },
  {
    files: CLIENT,
    rules: {'no-restricted-syntax': ['error', ...NAV_IN_EFFECT, ...SYSTEM_DIALOGS, ...TOKENS]},
  },
  {
    files: CLIENT,
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {'yify/browser-baseline': 'error'},
  },
  {
    files: ['src/features/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}'],
    ignores: ['src/features/*/platform/**'],
    rules: {'no-restricted-syntax': ['error', ...NAV_IN_EFFECT, ...SYSTEM_DIALOGS, ...TOKENS, PLATFORM_OS, TYPEOF_DOM]},
  },
  {
    files: ['src/core/ui/theme/**/*.{ts,tsx}'],
    rules: {'no-restricted-syntax': ['error', ...NAV_IN_EFFECT, ...SYSTEM_DIALOGS]},
  },
  {
    files: ['app/+html.tsx', 'src/server/**/*.ts', 'app/**/*+api.ts', 'app/+middleware.ts'],
    rules: {'no-restricted-syntax': ['error', PLATFORM_OS, TYPEOF_DOM]},
  },
  {
    files: ['src/**/*.web.{ts,tsx}'],
    ignores: ALLOWED_TWINS,
    rules: {'no-restricted-syntax': ['error', wholeFile('Platform twins (*.web.ts[x]) live only in src/core/platform, src/core/ui, src/features/<name>/platform or the three named core adapters.')]},
  },
  {
    files: ['src/**/index.{ts,tsx}'],
    rules: {'no-restricted-syntax': ['error', wholeFile('No barrels. Import the module file directly.')]},
  },
  {
    files: ['**/*.test.{js,jsx,cjs,mjs,ts,tsx,cts,mts}'],
    ignores: [...TEST_RUNNER_GLOBS, 'tools/**'],
    rules: {'no-restricted-syntax': ['error', wholeFile(`yarn test runs only ${TEST_RUNNER_GLOBS.join(', ')}: rename this test to match, or it never runs.`)]},
  },
  {
    files: ['src/core/domain/**/*.ts', 'src/core/config/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {patterns: [{
        group: ['react', 'react-*', 'react-native', 'react-native/*', 'expo', 'expo-*', '@expo/*', 'firebase', 'firebase/*', '@react-native-firebase/*', '@sentry/*', '@tanstack/*'],
        message: 'core/domain and core/config are platform-free TypeScript.',
      }]}],
    },
  },
]);
