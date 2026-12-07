import test from 'node:test';
import assert from 'node:assert/strict';
import { syntheticRecoveryDrill } from '../../tools/devops/recovery-drill.mjs';
test('real SQLite snapshot → existing encrypted backup container → isolated writable restore; negative controls',()=>{
  const r=syntheticRecoveryDrill();assert.equal(r.ok,true);assert.equal(r.checks.length,13);assert.equal(r.productionDataRead,false);console.log(JSON.stringify(r));
});
