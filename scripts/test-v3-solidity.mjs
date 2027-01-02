// Local EVM tests only. Never load deployment dotenv files from parent folders.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root=fileURLToPath(new URL('../contracts/v3/',import.meta.url));
const guard=path.join(root,'.env');
let created=false;
try {
  // The installed Foundry version predates --no-env. An exclusive empty file
  // stops dotenv's parent-directory search without opening any existing file.
  const fd=fs.openSync(guard,'wx');fs.closeSync(fd);created=true;
  const result=spawnSync(process.platform==='win32'?'forge.exe':'forge',['test','-vv',...process.argv.slice(2)],{cwd:root,stdio:'inherit'});
  if(result.error) throw new Error('Foundry could not start. Install forge and add it to PATH.');
  process.exitCode=result.status??1;
} catch(error) {
  if(error.code==='EEXIST') console.error('Local Solidity tests require an isolated v3 directory without a dotenv file. No existing file was opened.');
  else console.error(error.message);
  process.exitCode=1;
} finally {
  if(created && fs.existsSync(guard) && fs.statSync(guard).size===0) fs.unlinkSync(guard);
}
