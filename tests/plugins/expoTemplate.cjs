const {execFileSync} = require('node:child_process');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../..');
const archive = path.join(path.dirname(require.resolve('expo/package.json', {paths: [projectRoot]})), 'template.tgz');

function templateFile(file) {
    return execFileSync('tar', ['-xzOf', archive, `package/${file}`], {encoding: 'utf8'});
}

function nativeTreeTracked() {
    return execFileSync('git', ['ls-files', '--', 'android/app/build.gradle'], {cwd: projectRoot, encoding: 'utf8'}).trim() !== '';
}

module.exports = {projectRoot, templateFile, nativeTreeTracked};
