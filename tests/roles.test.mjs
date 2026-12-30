import test from 'node:test';
import assert from 'node:assert/strict';
import {roomRole,routeAction,granted,pageAction,mcpAction} from '../templates/roles.mjs';

const accounts=['admin','teacher','assistant','viewer'].map(role=>({id:role,role}));
const meta={owner:'teacher',collaborators:['assistant','viewer']};
function check(action,expected){
  const result=accounts.filter(t=>granted(t,action,()=>roomRole(t,'T123',meta)));
  assert.deepEqual(result.map(t=>t.role),expected,action);
}
const all=['admin','teacher','assistant','viewer'],staff=all.slice(0,3),leads=all.slice(0,2);
test('Room access follows the owner and current assignments',()=>{
  assert.deepEqual(accounts.map(t=>roomRole(t,'T123',meta)),['manager','manager','assistant','viewer']);
  assert.deepEqual(accounts.map(t=>roomRole(t,'T234',{})),['manager','','','']);
  assert.deepEqual(accounts.map(t=>roomRole(t,'ROOM0',meta)),['manager','','','']);
  assert.equal(roomRole({role:'teacher',id:'other'},'T123',meta),'');
});
test('Read, operate, configure and export have distinct responsibilities',()=>{
  check(routeAction('/api/report'),all);
  check(pageAction('/ops'),staff);
  check(pageAction('/report'),all);
  check(pageAction('/room-setup'),leads);
  for(const p of ['screen/perf','admin/quiz','admin/assist','admin/score','admin/state','admin/quiz/review'])check(routeAction('/api/'+p),staff);
  for(const p of ['rooms/create','admin/team','admin/model','admin/reset','admin/homework/zip','report.csv','quiz-export.csv','package/save'])check(routeAction('/api/'+p),leads);
  check(routeAction('/api/teachers'),['admin']);
  check(mcpAction('room.list'),all);
  check(mcpAction('homework.download'),leads);
  check(mcpAction('remote.control'),staff);
  check(mcpAction('screen.url'),all);
});

test('Asset library, upload, removal preview and configuration are management duties',()=>{
  for(const p of ['library','upload','renamefile','deletefile'])check(routeAction('/api/room/'+p),leads);
  check(routeAction('/api/admin/state','cleanup'),leads);
  check(routeAction('/api/admin/state','materials'),staff);
  check(mcpAction('material.put'),leads);
});
