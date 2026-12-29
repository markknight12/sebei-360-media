'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const destinationDirectory = path.join(root, 'downloads');
const destination = path.join(destinationDirectory, 'SEBEI-360-MEDIA.apk');

if (!fs.existsSync(source) || !fs.statSync(source).isFile() || fs.statSync(source).size === 0) {
  throw new Error(`Android build did not produce an APK at ${source}`);
}

fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(source, destination);
console.log(`Published Android APK: ${destination}`);
