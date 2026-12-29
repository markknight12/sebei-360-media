'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const chunks = [];
let size = 0;

process.stdin.on('data', chunk => {
  size += chunk.length;
  if (size > 16 * 1024) {
    console.error('Control Room setup input is too large.');
    process.exit(1);
  }
  chunks.push(chunk);
});

process.stdin.on('end', async () => {
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const displayName = String(input.displayName || '').trim();
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (displayName.length < 2 || displayName.length > 80) throw new Error('Enter a name between 2 and 80 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('Enter a valid email address.');
    if (password.length < 12 || password.length > 128) throw new Error('Use a password between 12 and 128 characters.');

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await scrypt(password, salt, 64);
    const variables = {
      CONTROL_ROOM_NAME: displayName,
      CONTROL_ROOM_EMAIL: email,
      CONTROL_ROOM_PASSWORD_HASH: `${salt}:${hash.toString('hex')}`,
      CONTROL_ROOM_MUST_CHANGE_PASSWORD: 'false'
    };
    const file = path.join(__dirname, '.env');
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const retained = existing.split(/\r?\n/).filter(line => {
      const key = line.match(/^\s*([A-Z0-9_]+)\s*=/);
      return !key || !Object.prototype.hasOwnProperty.call(variables, key[1]);
    }).filter(Boolean);
    const contents = [...retained, ...Object.entries(variables).map(([key, value]) => `${key}=${value}`)].join('\n') + '\n';
    const temporaryFile = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryFile, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporaryFile, file);
    console.log('Control Room credentials saved as a salted password hash in .env.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
});
