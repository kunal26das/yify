import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));

test('EAS generates App Store API key names through its installed Nano ID dependency', () => {
    const {getAscApiKeyName} = easRequire('eas-cli/build/credentials/ios/actions/AscApiKeyUtils');
    const names = Array.from({length: 20}, () => getAscApiKeyName('SUBMIT'));
    for (const name of names) assert.match(name, /^\[Expo\] SUBMIT [A-Za-z0-9_-]{10}$/);
    assert.equal(new Set(names).size, names.length);
});

test('EAS accepts a valid wildcard iOS provisioning profile and rejects another bundle identifier', async (t) => {
    const forge = easRequire('node-forge');
    const plist = easRequire('@expo/plist').default;
    const keyPair = forge.pki.rsa.generateKeyPair({bits: 1024});
    const cert = forge.pki.createCertificate();
    cert.publicKey = keyPair.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date(Date.now() - 60_000);
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const subject = [{name: 'commonName', value: 'Dependency compatibility fixture'}];
    cert.setSubject(subject);
    cert.setIssuer(subject);
    cert.sign(keyPair.privateKey, forge.md.sha256.create());
    const certificateDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const certificateP12 = forge.util.encode64(forge.asn1.toDer(
        forge.pkcs12.toPkcs12Asn1(keyPair.privateKey, cert, 'fixture', {algorithm: '3des'}),
    ).getBytes());
    const profile = plist.build({
        Entitlements: {'application-identifier': 'TESTTEAM.com.example.*'},
        DeveloperCertificates: [forge.util.encode64(certificateDer)],
        ExpirationDate: cert.validity.notAfter,
    });
    const credentials = {
        distributionCertificate: {certificateP12, certificatePassword: 'fixture'},
        provisioningProfile: {provisioningProfile: Buffer.from(profile).toString('base64')},
    };
    const log = easRequire('eas-cli/build/log').default;
    t.mock.method(log, 'warn', () => {});
    const {validateProvisioningProfileAsync} = easRequire('eas-cli/build/credentials/ios/validators/validateProvisioningProfile');
    const context = {appStore: {authCtx: null}};
    assert.equal(await validateProvisioningProfileAsync(context, {}, {bundleIdentifier: 'com.example.app'}, credentials), true);
    assert.equal(await validateProvisioningProfileAsync(context, {}, {bundleIdentifier: 'org.example.app'}, credentials), false);
});
