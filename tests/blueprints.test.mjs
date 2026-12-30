import test from 'node:test';
import assert from 'node:assert/strict';
import Rules from '../templates/assessment-rules.js';

test('topics are rounded once across the whole paper and ties follow author order',()=>{
  const raw={...Rules.examPresets[0],topics:['结构','执行','验证'].map((label,i)=>({label,weight:[30,30,40][i]}))};
  const bp=Rules.blueprint(raw);
  assert.deepEqual(bp.errors,[]);
  assert.deepEqual(bp.targets.map(t=>t.count),[2,1,2]);
  const rows=[{type:'choice',topic:'结构'},{type:'judge',topic:'其它'}];
  const {matches,points}=Rules.coverage(bp.config,rows);
  assert.equal(points,4);
  assert.deepEqual(matches.map(m=>[m.target,m.count]),[[3,1],[2,1],[2,1],[1,0],[2,0],[0,1]]);
});

test('a different teaching point or source needs human comparison, not automatic deduplication',()=>{
  const q={type:'judge',q:'判断示例',answer:'对',topic:'岗位',citation:'第一章'};
  for(const attr of [{citation:'第一章（修订）'},{topic:'分工'},{quote:'原文'}]){
    assert.equal(Rules.inspect([{...q,...attr}],[q])[0].variant,true);
  }
  assert.equal(Rules.inspect([{...q,sourceId:'0017'}],[q])[0].duplicate,true);
});
