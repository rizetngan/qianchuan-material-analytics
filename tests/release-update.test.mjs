import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed } from '../scripts/release-update.mjs';
test('only public managed source paths can be changed',()=>{
 for (const p of ['src/cli.ts','scripts/release-update.mjs','package-lock.json','config/accounts.example.json','skill/SKILL.md']) assert.equal(allowed(p),true,p);
 for (const p of ['.env','config/accounts.json','config/account-urls.json','config/products.json','data/store.sqlite','outputs/report.xlsx','playwright/.auth/session.json','node_modules/x','tmp/a']) assert.equal(allowed(p),false,p);
});
