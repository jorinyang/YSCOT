import test from 'node:test';
import assert from 'node:assert/strict';
import {editDraft,reviewPatch,reviewSlot} from '../templates/reviews.mjs';

test('drafts belong to one reviewer and one version of a single learner record',()=>{
  const first={id:'a'},second={id:'b'};
  const key='甲|0123||T1', kind='homework', st={students:{'甲|0123':{learnerId:'learner'}}};
  const body={kind,key,revision:'r1',action:'save',draftRevision:'',data:{items:[],score:0,feedback:'请补依据'}};
  Object.assign(st,editDraft(st,body,first,'r1'));
  const saved=reviewSlot(st,kind,key,first);
  assert.ok(saved.draft?.id);
  assert.equal(reviewSlot(st,kind,key,second).draft,null);
  assert.throws(()=>editDraft(st,body,first,'r1'));
  Object.assign(st,reviewPatch(st,{key,draftRevision:saved.draft.id},kind,second,{id:'event'}));
  assert.equal(reviewSlot(st,kind,key,first).draft.data.feedback,body.data.feedback);
  assert.throws(()=>editDraft(st,{...body,draftRevision:saved.draft.id},first,'r2'));
  assert.equal(reviewSlot(st,kind,'甲|0123||T2',first).draft,null);
  st.students['甲|0123'].learnerId='replacement';
  assert.equal(reviewSlot(st,kind,key,first).draft,null);
});
