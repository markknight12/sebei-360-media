'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const root = path.join(__dirname, '..');
const capacitorConfigPath = path.join(root, 'capacitor.config.json');
const networkConfigPath = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml');
const configText = fs.readFileSync(capacitorConfigPath, 'utf8').replace(/^\uFEFF/, '');
const config = JSON.parse(configText);
const configuredUrl = config.server && config.server.url;
if (typeof configuredUrl !== 'string' || !configuredUrl.trim()) {
  throw new Error('Capacitor server URL is not configured. Run configure-mobile-access.ps1 with the deployed HTTPS URL before building.');
}
const serverUrl = new URL(configuredUrl);

function isPrivateHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '::1') {
    return true;
  }
  if (net.isIP(host) !== 4) return false;
  const octets = host.split('.').map(Number);
  return octets[0] === 10 || octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
}

if (!['http:', 'https:'].includes(serverUrl.protocol) ||
    serverUrl.username || serverUrl.password || serverUrl.search || serverUrl.hash) {
  throw new Error('Capacitor server URL must be an HTTP(S) URL without embedded credentials, query, or fragment.');
}

const allowLocalHttp = serverUrl.protocol === 'http:' && isPrivateHost(serverUrl.hostname);
if (serverUrl.protocol === 'http:' && !allowLocalHttp) {
  throw new Error('Public mobile builds require HTTPS. HTTP is allowed only for localhost or a private LAN host.');
}

config.server.cleartext = allowLocalHttp;
config.android = config.android || {};
config.android.allowMixedContent = allowLocalHttp;
fs.writeFileSync(capacitorConfigPath, `${JSON.stringify(config, null, 2)}\n`);

const escapedHost = serverUrl.hostname.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const localDomainConfig = allowLocalHttp
  ? `\n    <domain-config cleartextTrafficPermitted="true">\n        <domain includeSubdomains="false">${escapedHost}</domain>\n    </domain-config>`
  : '';
const networkConfig = `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n    <base-config cleartextTrafficPermitted="false" />${localDomainConfig}\n</network-security-config>\n`;
fs.writeFileSync(networkConfigPath, networkConfig);
console.log(`Android networking configured for ${serverUrl.protocol}//${serverUrl.host}${allowLocalHttp ? ' (private development HTTP exception)' : ''}.`);
