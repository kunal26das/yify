import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import type {ExportedConfig, ExportedConfigWithProps, ModPlatform} from '@expo/config-plugins';

export interface ModRequestFixture {
    platform: ModPlatform;
    modName: string;
    projectRoot: string;
    platformProjectRoot: string;
}

export interface ProjectFileFixture {
    language: string;
    contents: string;
}

export type ModFixture<Results, Input = Results> = (props: ExportedConfig & {modRequest: ModRequestFixture; modResults: Input}) => Promise<ExportedConfigWithProps<Results>>;

const require = createRequire(import.meta.url);

const projectRoot = path.resolve(import.meta.dirname, '../..');
const archive = path.join(path.dirname(require.resolve('expo/package.json', {paths: [projectRoot]})), 'template.tgz');

function templateFile(file: string): string {
    return execFileSync('tar', ['-xzOf', archive, `package/${file}`], {encoding: 'utf8'});
}

function nativeTreeTracked(): boolean {
    return execFileSync('git', ['ls-files', '--', 'android/app/build.gradle'], {cwd: projectRoot, encoding: 'utf8'}).trim() !== '';
}

export {projectRoot, templateFile, nativeTreeTracked};
