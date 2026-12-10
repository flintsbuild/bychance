import { randomBytes, createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';

const [action, directory, publicPath] = process.argv.slice(2);
const secrets = path.join(directory, 'stack.env');
const random = n => randomBytes(n).toString('hex');
mkdirSync(directory, { recursive: true, mode: 0o700 });
if (action === 'init' && !existsSync(secrets)) {
  const config = { PG_PASSWORD: random(32), JWT_SECRET: random(48), ENC_KEY: random(8), SECRET_BASE: random(48) };
  const contents = Object.entries(config).map(([key,value]) => key + '=' + value).join('\n');
  writeFileSync(secrets, contents + '\n', {mode: 0o600, flag: 'wx'});
}
if (action === 'publish') {
  const secret = readFileSync(secrets, 'utf8').match(/^JWT_SECRET=(.+)$/m)[1];
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const payload = encode({iss: 'supabase', role: 'anon', exp: Math.floor(Date.now()/1000) + 365 * 86400});
  const body = encode({alg:'HS256', typ:'JWT'}) + '.' + payload;
  const key = body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
  const publicConfig = {url:'/supabase', key};
  const tempPath = publicPath + '.' + process.pid;
  writeFileSync(tempPath, JSON.stringify(publicConfig), {mode:0o600, flag:'wx'});
  renameSync(tempPath, publicPath);
}
