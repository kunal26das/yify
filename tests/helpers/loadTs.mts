import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {transformSync} from '@babel/core';
import type {PresetItem} from '@babel/core';

export type Mocks = Record<string, unknown>;
export type LoadedModule = Record<string, any>;

interface CompiledModule {
    exports: unknown;
}

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '../..');
const rootRequire = createRequire(path.join(root, 'package.json'));
const sourceExtensions = ['.ts', '.tsx'];

function packageRequire(filename: string): {resolve: (specifier: string) => string; load: (specifier: string) => unknown} {
    const nativeRequire = createRequire(filename);
    const resolveFrom = (specifier: string): string => {
        try {
            return nativeRequire.resolve(specifier);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
            return rootRequire.resolve(specifier);
        }
    };
    return {resolve: resolveFrom, load: (specifier) => nativeRequire(resolveFrom(specifier))};
}

export function transpileTs(source: string, filename: string): string {
    const result = transformSync(source, {
        filename,
        babelrc: false,
        configFile: false,
        presets: [
            require.resolve('@babel/preset-typescript'),
            ...(/\.tsx$/i.test(filename) ? [[require.resolve('@babel/preset-react'), {runtime: 'automatic'}] satisfies PresetItem] : []),
        ],
        plugins: [
            require.resolve('@babel/plugin-transform-dynamic-import'),
            require.resolve('@babel/plugin-transform-modules-commonjs'),
        ],
    });
    if (!result?.code) throw new Error(`TypeScript test transform produced no code: ${filename}`);
    return result.code;
}

function localBase(specifier: string, filename: string): string | null {
    if (specifier.startsWith('@/')) return path.join(root, 'src', specifier.slice(2));
    if (specifier.startsWith('@assets/')) return path.join(root, 'assets', specifier.slice(8));
    if (specifier.startsWith('./') || specifier.startsWith('../')) return path.resolve(path.dirname(filename), specifier);
    return null;
}

function isFile(candidate: string): boolean {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
}

function findLocal(base: string): string | null {
    if (sourceExtensions.includes(path.extname(base)) && isFile(base)) return base;
    for (const extension of sourceExtensions) {
        if (isFile(base + extension)) return base + extension;
    }
    if (fs.existsSync(base) && fs.statSync(base).isDirectory()) {
        for (const extension of sourceExtensions) {
            const index = path.join(base, `index${extension}`);
            if (isFile(index)) return index;
        }
    }
    if (isFile(base)) return base;
    return null;
}

export function loadTs<Module = LoadedModule>(file: string, mocks: Mocks = {}): Module {
    const cache = new Map<string, CompiledModule>();

    function load(filename: string): any {
        const cached = cache.get(filename);
        if (cached !== undefined) return cached.exports;
        const module: CompiledModule = {exports: {}};
        cache.set(filename, module);
        const packages = packageRequire(filename);
        const requireModule = (specifier: string): unknown => {
            if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
            const base = localBase(specifier, filename);
            if (base) {
                const local = findLocal(base);
                if (!local) throw new Error(`Cannot resolve ${specifier} from ${path.relative(root, filename)}`);
                if (sourceExtensions.includes(path.extname(local))) return load(local);
                if (/^\.(?:json|[cm]?js)$/.test(path.extname(local))) return packages.load(local);
                return path.relative(root, local);
            }
            const dependency = packages.resolve(specifier);
            if (sourceExtensions.includes(path.extname(dependency))) return load(dependency);
            return packages.load(specifier);
        };
        const code = transpileTs(fs.readFileSync(filename, 'utf8'), filename);
        const execute = vm.runInThisContext(`(function(exports, require, module, __filename, __dirname) {\n${code}\n})`, {filename});
        execute(module.exports, requireModule, module, filename, path.dirname(filename));
        return module.exports;
    }

    return load(path.resolve(root, file));
}
