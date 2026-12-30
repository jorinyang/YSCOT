import test from 'node:test';
import assert from 'node:assert/strict';
import R from '../templates/assessment-rules.js';
import {prepareBank} from '../templates/assessment.mjs';

test('graded text is strict by default; aliases never imply case folding',()=>{
  for(const s of ['abc','ABC', '0045','45','４５','0045.00']){
    const q=R.question({type:'blank',q:'编号',answer:s});
    assert.equal(R.acceptsBlank(q,' '+s+' '),true);
    for(const other of ['abc','ABC','0045','45','４５','0045.00'].filter(x=>x!==s)){
      assert.equal(R.acceptsBlank(q,other),false);
    }
  }
  const q=R.question({type:'blank',q:'称呼',answer:'负责人',rule:{accepted:['责任人']}});
  assert(R.acceptsBlank(q,'责任人'));
  assert(!R.acceptsBlank(q,'负责人之一'));
});

test('decimal policy respects unit, exact inclusive tolerance, signs and invalid input',()=>{
  const q=R.question({type:'blank',q:'时长',answer:'45',rule:{mode:'number',unit:'分钟',tolerance:'0.1'}});
  assert.equal(R.questionIssue(q),'');
  for(const s of ['４５','＋４５','45.00','４４．９分钟','45.1 分钟','45分钟'])assert(R.acceptsBlank(q,s),s);
  for(const s of ['44.899','45.100000000001','-45','0.75小时','45克','45分钟分钟','','0x2d','4.5e1','Infinity','NaN','45.1.1'])assert(!R.acceptsBlank(q,s),s);
  for(const rule of [{mode:'number',tolerance:'-1'},{mode:'strict',unit:'kg'},{mode:'unknown'},{mode:'number',unit:'0'}])
    assert(R.questionIssue(R.question({...q,rule})));
  assert(R.acceptsBlank({...q,answer:'-1.5'},'−１.４'));
});

test('preserve decimal points, versions, units, signs and compare before retaining a variant',()=>{
  const bank={blank:['1.5','15','-15','v1.5','v15','15 kg','15 g'].map((v,i)=>({q:v+' 等于多少？',answer:String(i)}))};
  const st={quiz:{bank:prepareBank({},{bank,action:'replace'})}};
  assert.equal(st.quiz.bank.blank.length,7);
  const rows=R.inspect(R.rows(bank), R.rows(st.quiz.bank));
  assert(rows.every(r=>r.duplicate&&r.peer.inBank));
  const diff={choice:[{q:'哪个更大？',options:['12','14'],answer:'B'},{q:'哪个更大?',options:['13','11'],answer:'A'}]};
  const pair=R.inspect(R.rows(diff));
  assert(pair[1].error&&pair[1].variant&&!pair[1].duplicate);
  assert.throws(()=>prepareBank({}, {bank:diff,action:'append'}));
  diff.choice[1].keepVariant=true;
  assert.equal(prepareBank({},{bank:diff,action:'append'}).choice.length,2);
  diff.choice[1]={...diff.choice[0],keepVariant:true};
  assert.throws(()=>prepareBank({}, {bank:diff,action:'append'}));
});
