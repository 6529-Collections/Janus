'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const directory = process.argv[2];
if (!directory || !path.isAbsolute(directory) || fs.readdirSync(directory).length) {
  throw Error('Expected an empty temporary directory');
}

// Keep the independent suite's files in the temporary directory.
const scratch = fs.mkdtempSync(path.join(directory, 'trial-'));
for (const file of ['reader.cjs', 'test.cjs']) {
  fs.copyFileSync(path.join(__dirname, file), path.join(scratch, file));
}
const reader = require(path.join(scratch, 'reader.cjs'));
const execute = reader.command;
const requests = [];
function capture(token) {
  if (typeof token !== 'string' || !path.isAbsolute(token) || !token.startsWith(scratch + path.sep)) return token;
  if (!fs.existsSync(token)) return path.join(directory, 'absent');
  const bytes = fs.readFileSync(token);
  const file = path.join(directory, crypto.createHash('sha256').update(bytes).digest('hex'));
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes);
  return file;
}
reader.command = args => {
  const response = execute(args);
  const inputs = args.map(capture);
  requests.push([inputs, structuredClone(response)]);
  return response;
};
require(path.join(scratch, 'test.cjs'));
fs.writeFileSync(path.join(directory, 'requests.json'), JSON.stringify(requests));
