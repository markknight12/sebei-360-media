'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const outputDirectory = path.join(root, 'dist', 'windows');
const destinationDirectory = path.join(root, 'downloads');
const destination = path.join(destinationDirectory, 'SEBEI-360-MEDIA-Setup.exe');

if (!fs.existsSync(outputDirectory)) {
  throw new Error(`Windows build output was not found at ${outputDirectory}`);
}

const installer = fs.readdirSync(outputDirectory)
  .filter(fileName => /^SEBEI 360 MEDIA Setup .*\.exe$/i.test(fileName))
  .map(fileName => {
    const filePath = path.join(outputDirectory, fileName);
    return { filePath, modifiedAt: fs.statSync(filePath).mtimeMs };
  })
  .sort((left, right) => right.modifiedAt - left.modifiedAt)[0];

if (!installer || fs.statSync(installer.filePath).size === 0) {
  throw new Error(`Windows build did not produce a SEBEI 360 MEDIA installer in ${outputDirectory}`);
}

fs.mkdirSync(destinationDirectory, { recursive: true });
fs.copyFileSync(installer.filePath, destination);
console.log(`Published Windows installer: ${destination}`);
