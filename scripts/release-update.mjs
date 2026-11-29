// Copyright (c) 2026 Rizet Ngan
// SPDX-License-Identifier: MPL-2.0
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const repo = 'rizetngan/qianchuan-material-analytics';
const remote = 'https://github.com/' + repo + '.git';
const releases = 'https://github.com/' + repo + '/releases';
const current = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
const roots = new Set(['package.json','package-lock.json','tsconfig.json','README.md','README.zh-CN.md','CHANGELOG.md','LICENSE','CONTENT-LICENSE','CONTRIBUTING.md','SECURITY.md','THIRD_PARTY_NOTICES.md','.gitignore','.gitattributes','.editorconfig','.env.example','config/accounts.example.json','config/account-urls.example.json','config/products.example.json']);
const prefixes = ['src/','scripts/','skill/','docs/','tests/','.github/workflows/'];
export function allowed(path) { return roots.has(path) || prefixes.some(p => path.startsWith(p)); }
function version(v) { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v); return m ? m.slice(1).map(Number) : null; }
function newer(a,b) {
  const x=version(a),y=version(b); if(!x||!y)return false;
  for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i];}return false;
}
function git(args, check=true) {
  const p=spawnSync('git',['-C',root,...args],{encoding:'utf8',env:{...process.env,GIT_TERMINAL_PROMPT:'0'},timeout:120000,maxBuffer:32*1024*1024,windowsHide:true});
  if(check && (p.error || p.status!==0)) throw new Error('Git operation failed: '+args[0]+'. No forced overwrite was attempted.');
  return p;
}
async function release(){
  const response=await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{headers:{'User-Agent':'RizetNgan-Workflow-Updater','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new Error('Release check unavailable.');
  const item=await response.json();
  if(item.draft||item.prerelease||!version(item.tag_name))throw new Error('No stable release.');
  return item.tag_name;
}
async function check(){
  try{const tag=await release();return {status:newer(tag,current)?'available':'current',current,latest:tag,url:releases+'/tag/'+tag};}
  catch{return {status:'unavailable',current,url:releases};}
}
function dirty(){return git(['diff','--quiet'],false).status!==0 || git(['diff','--cached','--quiet'],false).status!==0;}
async function apply(tag){
  if(!tag.startsWith('v')||!newer(tag,current))throw new Error('Choose a newer stable version shown by --check.');
  if(await release()!==tag)throw new Error('Latest release changed. Check again before approving.');
  const canonical=p=>resolve(p).toLowerCase();
  if(!existsSync(resolve(root,'.git'))||canonical(git(['rev-parse','--show-toplevel']).stdout.trim())!==canonical(root))throw new Error('Not an official Git working copy. Download into a separate folder.');
  const origin=git(['remote','get-url','origin']).stdout.trim();
  if(![remote,remote.slice(0,-4),'git@github.com:'+repo+'.git','ssh://git@github.com/'+repo+'.git'].includes(origin))throw new Error('Fork or custom template: review upstream changes manually.');
  if(dirty())throw new Error('Tracked files contain local changes. No overwrite performed.');
  if(git(['symbolic-ref','--quiet','HEAD'],false).status!==0)throw new Error('Detached checkout: switch to your working branch first.');
  git(['fetch','--no-tags','--no-recurse-submodules',remote,'refs/tags/'+tag]);
  const target=git(['rev-parse','FETCH_HEAD^{commit}']).stdout.trim();
  if(git(['merge-base','--is-ancestor','HEAD',target],false).status!==0)throw new Error('Local branch diverged or is shallow. Review manually.');
  const changed=new Set(git(['diff','--no-renames','--name-only','-z','HEAD',target]).stdout.split('\0').filter(Boolean));
  if([...changed].some(p=>!allowed(p)))throw new Error('Release changes protected or unfamiliar paths. Review manually.');
  for(const line of git(['ls-tree','-r','-z',target]).stdout.split('\0').filter(Boolean)){
    const tab=line.indexOf('\t');
    if(changed.has(line.slice(tab+1))&&!['100644','100755'].includes(line.slice(0,tab).split(' ')[0]))throw new Error('Unsupported file type in update.');
  }
  if(dirty())throw new Error('Working copy changed during the check.');
  git(['merge','--ff-only','--no-overwrite-ignore',target]);
  const npm = process.env.npm_execpath;
  if (npm && existsSync(npm)) {
    for (const args of [['ci'], ['run','build']]) {
      const result = spawnSync(process.execPath,[npm,...args],{cwd:root,stdio:['ignore',2,2],timeout:600000,windowsHide:true});
      if (result.error || result.status!==0) {
        process.exitCode=1;
        return {status:'updated_rebuild_required',version:tag,next:'Source updated. Retry npm ci and npm run build before running analysis.'};
      }
    }
    return {status:'updated',version:tag,next:'Restart the CLI and agent session. Existing data, profiles and configuration are unchanged.'};
  }
  return {status:'updated_rebuild_required',version:tag,next:'Run npm ci and npm run build before restarting the CLI.'};
}
async function main(){
  const [mode,tag]=process.argv.slice(2);
  try{
    if(mode!=='--check'&&mode!=='--apply')throw new Error('Usage: --check or --apply vX.Y.Z after explicit approval.');
    if(mode==='--apply'&&!tag)throw new Error('An approved release tag is required.');
    console.log(JSON.stringify(mode==='--apply'?await apply(tag):await check()));
  }catch(e){console.log(JSON.stringify({status:'blocked',reason:e.message,url:releases}));process.exitCode=1;}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
