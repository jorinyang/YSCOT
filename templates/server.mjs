import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import Rules from './assessment-rules.js';
import {classroomMetrics, quizGroupStats, reportSummary, scopeOf} from './metrics.mjs';
import * as Assessment from './assessment.mjs';
import * as Assets from './assets.mjs';
import * as Desk from './workbench.mjs';
import * as TeamFlow from './collaboration.mjs';
import Clock from './lesson-clock.js';
import {activeCard,activity,changeCard,changeTimer,sampleCards} from './workshop.mjs';
import * as Outlines from './outlines.mjs';
import * as Catalog from './catalog.mjs';
import * as Learning from './learning.mjs';
import {operator,auditEvent,blankAdjustment,reviewSlot,editDraft,reviewPatch} from './reviews.mjs';
import {planState, newPlan, confirmedPlan} from './exam-plan.mjs';
import { requireValid, checkVersion } from './assessment.mjs';
import { homeworkPack, classCSV, csvCell } from './homework-export.mjs';
import * as Roles from './roles.mjs';
import {pollRound,cleanupImpact,guardCleanup,closeActivities,materials,releasePlan,visible} from './integrity.mjs';
import { renderCoursePackage } from './course-render.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const _IS_KIT = fs.existsSync(path.join(__dirname,'course','course.html'));
const ROOT = _IS_KIT ? __dirname : path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT || 8899);
const DS_KEY = process.env.DEEPSEEK_API_KEY || '';
const DS_BASE = process.env.DEEPSEEK_BASE || 'https://api.deepseek.com';
const DS_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-flash';
const GROUPS = ['A','B','C','D','E','F','G'];
const ROOMS_DIR = path.join(DATA_DIR,'rooms');
const DEFAULT_ROOM = 'ROOM0';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PACKAGES_DIR = path.join(DATA_DIR,'packages');
const TEACHERS_FILE = path.join(DATA_DIR,'teachers.json');
const SESSION_SECRET = process.env.SESSION_SECRET || 'gtscdt-dev-secret';
const AUTH_REQUIRED = process.env.REQUIRE_AUTH === '1';
const LOCAL_PASSWORD = process.env.LOCAL_TEACHER_PASSWORD || '';
const DING_ID = process.env.DINGTALK_CLIENT_ID || '';
const DING_SECRET = process.env.DINGTALK_CLIENT_SECRET || '';
function sign(v){ return crypto.createHmac('sha256',SESSION_SECRET).update(v).digest('hex').slice(0,32); }
function hwZipSig(room,exp,task,student,scope){ return sign([scopeOf(scope)==='all'?'hwzip-all':'hwzip',String(room||''),String(exp||''),String(task||''),String(student||'')].join('|')); }
function setTeacherCookie(res, teacher){ const v=Buffer.from(JSON.stringify({id:teacher.id,name:teacher.name,role:teacher.role,exp:Date.now()+7*864e5})).toString('base64url'); res.setHeader('Set-Cookie','gtsc_teacher='+v+'.'+sign(v)+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'); }
function getCookieTeacher(req){ const raw=String(req.headers.cookie||''); const m=raw.match(/(?:^|;\s*)gtsc_teacher=([^;]+)/); if(!m)return null; const [v,sig]=m[1].split('.'); if(!v||!sig||sign(v)!==sig)return null; try{ const t=JSON.parse(Buffer.from(v,'base64url').toString()); if(!t.exp||t.exp<Date.now())return null; return t; }catch(e){ return null; } }
function bearerToken(req){ const h=String(req.headers.authorization||'').trim(); if(h.toLowerCase().indexOf('bearer ')===0)return h.slice(7).trim(); return String(req.headers['x-mcp-token']||'').trim(); }
function getTeacher(req){
  if(Object.hasOwn(req,'ysTeacher'))return req.ysTeacher;
  const t=getCookieTeacher(req);
  const current=!t?teacherByMcpToken(bearerToken(req)):t.id==='local'?t:loadTeachers().find(row=>row.id===t.id);
  return req.ysTeacher=current||null;
}
async function dingDept(unionId){
  const corp=process.env.DINGTALK_CORP_ID||'';
  if(!(corp&&DING_ID&&DING_SECRET&&unionId)) return '';
  try{
    const tr=await fetch('https://oapi.dingtalk.com/gettoken?appkey='+encodeURIComponent(DING_ID)+'&appsecret='+encodeURIComponent(DING_SECRET));
    const tj=await tr.json(); if(!tj.access_token) return '';
    const u1=await fetch('https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({unionid:unionId})});
    const j1=await u1.json(); const userid=j1.result&&j1.result.userid;
    if(!userid) return '';
    const u2=await fetch('https://oapi.dingtalk.com/topapi/v2/user/get?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userid})});
    const j2=await u2.json(); const list=(j2.result&&j2.result.dept_id_list)||[];
    return list.length?list.join('/'):'';
  }catch(e){ return ''; }
}
function loadTeachers(){
  if(!fs.existsSync(TEACHERS_FILE))return [];
  const list=JSON.parse(fs.readFileSync(TEACHERS_FILE,'utf8'));
  requireValid(Array.isArray(list),'无法读取讲师目录',503);
  return list;
}
function freshTeacher(t){ if(!t) return t; try{ const list=loadTeachers(); const m=list.filter(function(x){return x.id===t.id||(t.dingUnionId&&x.dingUnionId===t.dingUnionId);})[0]; return m?Object.assign({},t,m):t; }catch(e){ return t; } }
function saveTeachers(list){ fs.mkdirSync(path.dirname(TEACHERS_FILE),{recursive:true}); fs.writeFileSync(TEACHERS_FILE, JSON.stringify(list,null,1)); }

// 讲师级 MCP 令牌：每个讲师在个人页面看到自己的 token，可重置。
const MCP_TOKENS_FILE = path.join(DATA_DIR,'mcp-tokens.json');
function loadMcpTokens(){ try{ const j=JSON.parse(fs.readFileSync(MCP_TOKENS_FILE,'utf8')); return (j&&j.tokens)||{}; }catch(e){ return {}; } }
function saveMcpTokens(tokens){ fs.mkdirSync(path.dirname(MCP_TOKENS_FILE),{recursive:true}); fs.writeFileSync(MCP_TOKENS_FILE, JSON.stringify({tokens:tokens||{}},null,1)); }
function mcpTeacherId(t){ return String((t&&(t.id||t.dingUnionId||t.dingUserId))||''); }
function ensureMcpToken(t){
  if(!t) return null;
  const id=mcpTeacherId(t); if(!id) return null;
  const tokens=loadMcpTokens(); let rec=tokens[id];
  if(rec&&rec.token) { if(rec.name!==t.name){ rec.name=t.name||''; tokens[id]=rec; saveMcpTokens(tokens); } return rec; }
  rec={token:'ysc_'+crypto.randomBytes(24).toString('hex'),name:t.name||'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  tokens[id]=rec; saveMcpTokens(tokens); return rec;
}
function resetMcpToken(t){
  if(!t) return null;
  const id=mcpTeacherId(t); if(!id) return null;
  const tokens=loadMcpTokens();
  const rec={token:'ysc_'+crypto.randomBytes(24).toString('hex'),name:t.name||'',createdAt:(tokens[id]&&tokens[id].createdAt)||new Date().toISOString(),updatedAt:new Date().toISOString()};
  tokens[id]=rec; saveMcpTokens(tokens); return rec;
}
function teacherByMcpToken(token){
  const tok=String(token||'').trim(); if(!tok) return null;
  const tokens=loadMcpTokens();
  for(const id of Object.keys(tokens)){
    const rec=tokens[id]||{}; if(rec.token!==tok) continue;
    if(id==='local') return {id:'local',name:rec.name||'本地讲师',role:'admin'};
    const t=loadTeachers().filter(function(x){return String(x.id)===id||String(x.dingUnionId)===id||String(x.dingUserId)===id})[0];
    return t?Object.assign({},t,{id:id}):null;
  }
  return null;
}
function access(t,code){
  if(!t&&!AUTH_REQUIRED)return 'manager';
  if(!validRoom(code)&&code!==DEFAULT_ROOM)return '';
  return Roles.roomRole(t,code,cachedRoomMeta(code));
}

let legacyRoom = DEFAULT_ROOM;
const requestCtx = new AsyncLocalStorage();
function ctxRoom(){ const c=requestCtx.getStore(); return (c&&c.room)?c.room:legacyRoom; }
function ctxState(){ const c=requestCtx.getStore(); return (c&&c.state)?c.state:legacyState; }
function roomStateFile(code){ return code===DEFAULT_ROOM ? STATE_FILE : path.join(ROOMS_DIR, code, 'state.json'); }
function roomMetaFile(code){ return code===DEFAULT_ROOM ? path.join(DATA_DIR, 'room.json') : path.join(ROOMS_DIR, code, 'room.json'); }
const ROOM_META_CACHE={};
function cachedRoomMeta(code){ const n=Date.now(), c=ROOM_META_CACHE[code]; if(c&&n-c.at<3000)return c.data; let data={}; try{ data=JSON.parse(fs.readFileSync(roomMetaFile(code),'utf8')); }catch(e){} ROOM_META_CACHE[code]={at:n,data:data}; return data; }
function clearRoomMetaCache(code){ delete ROOM_META_CACHE[code]; }
function validRoom(c){ return /^[A-Z0-9]{4}$/.test(String(c||'')); }
function loadRoom(code){
  const f=roomStateFile(code);
  if(!fs.existsSync(f)) return blank();
  const stored=JSON.parse(fs.readFileSync(f,'utf8'));
  if(!stored||typeof stored!=='object'||Array.isArray(stored))throw Error('场次记录格式不正确');
  return Object.assign(blank(),stored);
}
// Only cache derived totals between successful writes. File I/O, validation
// and state changes are synchronous within the current request context.
const totalsByRoom=new Map();
function totals(selected,publicOnly=false){
  const code=ctxRoom(),st=ctxState(),scope=scopeOf(selected);
  let entry=totalsByRoom.get(code);
  if(!entry||entry.state!==st){entry={state:st};totalsByRoom.set(code,entry);}
  if(publicOnly&&st.quiz?.paper?.published===false){
    return entry['public:'+scope]??=classroomMetrics({...st,quiz:maskedQuiz(st.quiz)},scope);
  }
  return entry[scope]??=classroomMetrics(st,scope);
}
function saveRoom(code,st){
  requireValid(code===DEFAULT_ROOM || !fs.existsSync(path.join(DATA_DIR,'.retired-rooms',code)),'该场次已经移出工作台',409);
  const f=roomStateFile(code);
  fs.mkdirSync(path.dirname(f),{recursive:true});
  // Keep the previous JSON intact if a write fails.
  const tmp=f+'.'+crypto.randomUUID()+'.tmp';
  try{
    const mode=fs.statSync(f,{throwIfNoEntry:false})?.mode & 0o777 || 0o600;
    const finished=st.timer?.running&&!Clock.state(st.timer).running;
    fs.writeFileSync(tmp,JSON.stringify(finished?{...st,timer:Clock.state(st.timer)}:st),{mode});
    fs.renameSync(tmp,f);
    totalsByRoom.delete(code);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
// A correction to a student's display name must not relocate files shared with legacy rooms.
// Old records continue to use their original directory until a correction is saved.
function submissionDir(sub,key){
  const owner=String(sub?.storageKey||sub?.studentKey||key||'');
  const safe=owner.replace(/[^a-zA-Z0-9_.\-\u4e00-\u9fa5]/g,'_');
  return path.join(DATA_DIR,'uploads',safe);
}
function gradingFiles(sub,key){
  return (sub.files||[]).map(f=>{
    const target=path.join(submissionDir(sub,key),String(f.path||''));
    return {...f,available:!!f.path&&fs.statSync(target,{throwIfNoEntry:false})?.isFile()===true};
  });
}
function listRooms(teacher){
  const out=[];
  const one=function(code){
    let meta={}; try{ meta=JSON.parse(fs.readFileSync(roomMetaFile(code),'utf8')); }catch(e){}
    const role=!AUTH_REQUIRED&&!teacher?'manager':Roles.roomRole(teacher,code,meta);
    if(!role)return;
    let st;
    try{st=loadRoom(code);}catch{st={readError:true};}
    out.push({code,role,readError:!!st.readError,hasMetadata:fs.existsSync(roomMetaFile(code)),title:meta.title||('课堂 '+code),city:meta.city||'',date:meta.date||'',owner:meta.owner||'',province:meta.province||'',project:meta.project||'',files:(meta.files||[]).map(function(f){return Object.assign({},f,{url:'/api/room/file?name='+encodeURIComponent(f.stored)+'&room='+encodeURIComponent(code)})}),frameworkUrl:meta.frameworkUrl||'',createdAt:meta.createdAt||'',students:Object.keys(st.students||{}).length,...activity(st)});
  };
  one(DEFAULT_ROOM);
  if(fs.existsSync(ROOMS_DIR)) fs.readdirSync(ROOMS_DIR).forEach(function(d){ if(validRoom(d)&&d!==DEFAULT_ROOM) one(d); });
  return out;
}
function createRoom(title, city, date, owner, province, project, sample=false){
  let code='';
  for(let i=0;i<50;i++){ code=Array.from({length:4},()=>ROOM_ALPHABET[Math.floor(Math.random()*ROOM_ALPHABET.length)]).join(''); if(!fs.existsSync(path.join(ROOMS_DIR,code))&&!fs.existsSync(path.join(DATA_DIR,'.retired-rooms',code))) break; else code=''; }
  requireValid(code,'暂时没有可用场次码，请重试',409);
  const d=String(date||new Date().toISOString().slice(0,10));
  const rawProv=String(province||'').trim(); const rawCity=String(city||'').trim(); const pj=String(project||'').trim();
  const prov=rawProv||'浙江省'; const c=rawCity||(rawProv?'':'杭州市');
  const t=String(title||'').trim()||(d+' '+(pj||'未命名客户/项目'));
  fs.mkdirSync(ROOMS_DIR,{recursive:true});
  fs.mkdirSync(path.join(ROOMS_DIR,code));
  delete roomCache[code];totalsByRoom.delete(code);clearRoomMetaCache(code);
  fs.writeFileSync(roomMetaFile(code), JSON.stringify({title:t,city:c,date:d,province:prov,project:pj,owner:owner||'',createdAt:new Date().toISOString()},null,1));
  const initial=blank();
  if(sample===true){initial.tasks=structuredClone(Rules.defaults);initial.config.exampleCourse=true;initial.cards=sampleCards();}
  else initial.config.hwCount=0;
  saveRoom(code,initial);
  return code;
}
const roomCache={};
function enterRoom(code){
  const room=validRoom(code)?code:DEFAULT_ROOM;
  const st=roomCache[room]||(roomCache[room]=loadRoom(room));
  legacyRoom=room; legacyState=st;
  const c=requestCtx.getStore();
  if(c){ c.room=room; c.state=st; } else { requestCtx.enterWith({room:room,state:st}); }
}
function setRoom(code){ enterRoom(code); }
function cookieRoom(req){ const m=String(req.headers.cookie||'').match(/(?:^|;\s*)gtsc_room=([A-Z0-9]{4})/); return m?m[1]:''; }

function ensureDir(){ if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR,{recursive:true}); }
function blank(){
  const groups={}; GROUPS.forEach(g=>groups[g]={name:g+'组',perf:0});
  return {students:{},groups,poll:{active:false,question:'',options:[],votes:{},startedAt:''},submissions:{},config:{hwOpen:false,workshopOpen:false,materialOpen:false,screenView:'stats',slide:0,groupMax:3,groupsEnabled:true,reviewEnabled:true,hwCount:6,wsMinutes:90,activeCard:'',model:{baseUrl:'https://api.deepseek.com',model:'deepseek-flash',apiKey:''}},buzz:{enabled:false,running:false,winner:'',round:0,at:''},history:{polls:[],submissions:[],quizzes:[]},tasks:[],votePresets:[],cards:[],materials:[],rubrics:{},roll:{active:false,key:'',name:'',round:0,at:0},timer:{running:false,endAt:0,duration:0},quiz:{bank:{choice:[],judge:[],blank:[],short:[]},config:{mode:'random',counts:{choice:5,judge:3,blank:2,short:1},scores:{choice:2,judge:2,blank:3,short:10}},paper:null,answers:{}},updatedAt:new Date().toISOString()};
}
let legacyState = loadRoom(DEFAULT_ROOM);
const state = new Proxy({}, {
  get:function(_t,p){ const st=ctxState(); return st?Reflect.get(st,p):undefined; },
  set:function(_t,p,v){ const st=ctxState(); if(!st)return false; Reflect.set(st,p,v); return true; },
  has:function(_t,p){ return p in ctxState(); },
  ownKeys:function(){ return Reflect.ownKeys(ctxState()); },
  getOwnPropertyDescriptor:function(_t,p){ const d=Object.getOwnPropertyDescriptor(ctxState(),p); return d||{configurable:true,enumerable:true,writable:true,value:ctxState()[p]}; },
  deleteProperty:function(_t,p){ return delete ctxState()[p]; }
});
function save(){
  requireValid(roomCache[ctxRoom()]===ctxState(),'场次已变更，请重新载入',409);
  saveRoom(ctxRoom(),ctxState());
}
function ensureHistory(){ state.history=state.history||{}; ['polls','submissions','quizzes'].forEach(function(k){ if(!Array.isArray(state.history[k])) state.history[k]=[]; }); return state.history; }
function historyArchivePath(kind,id){
  const safe=String(id||'').replace(/[^a-zA-Z0-9_.-]/g,'_');
  const d=path.join(roomDir(ctxRoom()),'history',kind);
  fs.mkdirSync(d,{recursive:true});
  return path.join(d,safe+'.json');
}
function writeHistoryArchive(kind,item){
  const f=historyArchivePath(kind,item.id||historyId(kind));
  fs.writeFileSync(f,JSON.stringify(item));
  return f;
}
function quizHistorySummary(x){
  const ans={};
  Object.keys(x.answers||{}).forEach(function(k){const a=x.answers[k]||{};ans[k]=Learning.markSummary(a,x.audience?.[k]?.learnerId);});
  return {id:x.id,at:x.at,reason:x.reason,paperId:x.paperId,round:x.round,published:x.published,releasedAt:x.releasedAt,publishedAt:x.publishedAt,closedAt:x.closedAt,mode:x.mode,counts:x.counts||{},scores:x.scores||{},answered:x.answered||0,questionCount:x.questionCount||(x.questions||[]).length,answers:ans,archived:true};
}
function historyId(prefix){ return prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7); }
function pollTotal(){ return state.poll&&state.poll.options?Object.keys(state.poll.votes||{}).length:0; }
function archivePoll(reason){
  const p=state.poll||{}; if(!p.question||!p.options||!p.options.length) return null;
  const h=ensureHistory(); const results={}; p.options.forEach(function(_o,i){results[i]=0}); Object.keys(p.votes||{}).forEach(function(k){const v=p.votes[k]; if(results[v]!==undefined)results[v]++;});
  const item={id:historyId('poll'),at:new Date().toISOString(),reason:reason||'replaced',question:p.question,options:p.options.slice(),votes:Object.assign({},p.votes||{}),total:pollTotal(),results:results,startedAt:p.startedAt||'',endedAt:new Date().toISOString(),active:!!p.active};
  h.polls.push(item); return item;
}
function archiveQuiz(reason,studentKey=''){
  const q=state.quiz||{}; const paper=q.paper; if(!paper) return null;
  const h=ensureHistory();
  if(studentKey&&!q.answers?.[studentKey])return null;
  const answers=studentKey?{[studentKey]:q.answers[studentKey]}:q.answers||{};
  const papers=studentKey?{[studentKey]:q.papers?.[studentKey]}:q.papers||{};
  const audience=q.audience?(studentKey?{[studentKey]:q.audience[studentKey]}:{...q.audience}):null;
  const item={id:historyId('quiz'),at:new Date().toISOString(),reason:reason||'replaced',publishedAt:paper.at||'',closedAt:paper.active?'':paper.closedAt||new Date().toISOString(),mode:paper.mode||q.config&&q.config.mode||'seq',counts:paper.counts||{},scores:paper.scores||{},questions:(paper.questions||[]).map(function(x){return Object.assign({},x)}),paperId:paper.id||paper.at,published:paper.published!==false,round:paper.round,releasedAt:paper.releasedAt,audience,papers:{...papers},answers:{...answers},answered:Object.keys(answers).length};
  let archived=false;
  try{ writeHistoryArchive('quizzes',item); archived=true; }catch(e){ console.error('history archive fail',e.message); }
  h.quizzes.push(archived?quizHistorySummary(item):item);
  return item;
}
function archiveSubmission(key,sub,reason){
  if(!sub) return null;
  const h=ensureHistory(); const p=String(key).split('||'); const sk=p[0],tk=p[1]||''; const st=state.students[sk]||{};
  const item={id:historyId('sub'),at:new Date().toISOString(),archivedAt:new Date().toISOString(),reason:reason||'replaced',key:key,studentKey:sk,learnerId:sub.learnerId,receiptId:sub.receiptId,storageKey:sub.storageKey||sk,task:tk,taskSnapshot:Assessment.basis(ctxState(),sub,tk),name:st.name||sk.split('|')[0]||'',tail:st.tail||'',text:sub.text||'',note:sub.note||'',q1:sub.q1,q2:sub.q2,q3:sub.q3,reviews:sub.reviews,files:(sub.files||[]).map(function(f){return Object.assign({},f)}),score:sub.score||null,manual:(sub.manual||[]).slice(),batch:sub.batch||'',submittedAt:sub.at||''};
  h.submissions.push(item); return item;
}
function beforeCleanup(scope,b){
  return guardCleanup(ctxState(),scope,b,cachedRoomMeta(ctxRoom()).files||[]);
}
function cleanupRoom(b,reset=false){
  beforeCleanup(reset?'reset':'roster',b);
  // Preserve the old cache until the new state and its history are durable.
  const room=ctxRoom(),previous=ctxState(),work=structuredClone(previous);
  const context=requestCtx.getStore();
  context.state=work;
  try{
    const reason=reset?'reset':'student_clear';
    archivePoll(reason);archiveQuiz(reason);
    for(const [k,s] of Object.entries(work.submissions||{}))archiveSubmission(k,s,reason);
    const next=reset?blank():work;
    if(reset){
      next.history=work.history;
      next.reviewEvents=work.reviewEvents||[];
      for(const k of ['supplements','corrections','reviewDrafts','materialHistory','retiredLinks','retiredCards','workEvents','collaborationEvents','questionBriefs'])if(work[k])next[k]=work[k];
      next.config.hwCount=0;
      if(work.config?.model)next.config.model=work.config.model;
      next.retiredTasks={...work.retiredTasks,...Object.fromEntries(Rules.taskList(work).map(t=>[t.id,t]))};
      next.materials=(work.materials||[]).map(f=>({...f,released:false}));
    }
    closeActivities(next);
    next.students={};next.submissions={};next.handoffs={};next.workAudience={};next.config.openedTasks=[];next.stepWork={};next.expectedRoster=null;next.studyClaims={};next.studyEpochs={};
    next.quiz={...next.quiz,paper:null,answers:{},papers:{},audience:null,plan:null};
    next.updatedAt=new Date().toISOString();
    saveRoom(room,next);
    roomCache[room]=next;context.state=next;
  }catch(error){ context.state=previous;throw error; }
}
function historyView(indexOnly=false){
  ensureHistory();
  const subs=(state.history.submissions||[]).map(function(x){return {id:x.id,at:x.at,archivedAt:x.archivedAt,reason:x.reason,name:x.name,tail:x.tail,task:x.task,key:x.key,studentKey:x.studentKey,files:(x.files||[]).map(function(f){return {name:f.name,size:f.size,path:f.path,at:f.at}}),score:Learning.amendedWork(ctxState(),x)||null,batch:x.batch||'',submittedAt:x.submittedAt||''};});
  const quizzes=(state.history.quizzes||[]).map(function(x){
    const effective=Learning.amendedExam(ctxState(),x);
    const ans={}; Object.keys(effective.answers).forEach(function(k){const a=effective.answers[k]||{};ans[k]={score:a.pending?null:a.score||0,pending:!!a.pending,total:a.total||0};});
    const all=Object.values(ans),graded=all.filter(a=>!a.pending);
    return {id:x.id,at:x.at,reason:x.reason,published:effective.paper.published,round:x.round,publishedAt:x.publishedAt,closedAt:x.closedAt,mode:x.mode,counts:x.counts||{},scores:x.scores||{},answered:x.answered||all.length,
      questionCount:x.questionCount||(x.questions||[]).length,answers:indexOnly?undefined:ans,archived:!!x.archived,
      pending:all.length-graded.length,avg:graded.length?Math.round(Rules.sum(graded.map(x=>x.score))/graded.length*10)/10:null};
  });
  return {polls:state.history.polls||[],submissions:subs,quizzes:quizzes};
}
function groupsOn(){ return !(state.config&&state.config.groupsEnabled===false); }
function reviewOn(){ return !(state.config&&state.config.reviewEnabled===false); }
function hwCountOn(){return Rules.taskList(ctxState()).length;}
function setHomeworkOpen(open){
  const list=Rules.taskList(ctxState());
  requireValid(!open||list.length,'本场还没有作业。请先在「布置作业」选择模板、应用课程包或新建一份。',409);
  const config={...state.config,hwOpen:open};
  if(open||state.config.hwOpen)config.openedTasks=list.map(t=>t.id);
  const frozen=!open&&state.config.hwOpen?Desk.freezeAudience(ctxState(),list):{};
  applyPatch({...frozen,config,updatedAt:new Date().toISOString()});
}
function taskAllowed(t){ const list=state.tasks||[]; if(list.length) return list.some(function(x){return String(x.id)===String(t||'')}); const m=/^T([1-6])$/.exec(String(t||'')); return !!m && Number(m[1])<=hwCountOn(); }
function keyOf(name,tail){ return String(name||'').trim()+'|'+String(tail||'').trim(); }
function groupCounts(){ const c={}; Object.keys(state.groups).forEach(g=>c[g]=0); Object.values(state.students).forEach(s=>{ if(s.group&&c[s.group]!==undefined) c[s.group]++ }); return c; }
function joinStudent(name,tail){
  const k=keyOf(name,tail);
  if(state.students[k])return state.students[k];
  const n=String(name||'').trim(),t=String(tail||'').trim();
  requireValid(n.length>=2&&n.length<=20&&!n.includes('|')&&/^\d{4}$/.test(t),'请填写 2 至 20 字的姓名和四位尾号');
  const student={name:n,tail:t,group:'',score:0,votes:0,buzzes:0,joinedAt:new Date().toISOString(),learnerId:crypto.randomUUID()};
  state.students[k]=student;
  const q=state.quiz;
  try{
    if(q?.paper?.active)allocatePaper(q,k,student);
    save();
  }catch(e){
    delete state.students[k];
    if(q?.audience)delete q.audience[k];
    if(q?.papers)delete q.papers[k];
    throw e;
  }
  return state.students[k];
}
function joinedStudent(name,tail){
  const student=state.students[keyOf(name,tail)];
  requireValid(student,'签到信息已变更，请核对姓名和尾号后重新签到。',409);
  return student;
}
// A new enrolment gets a device-bound receipt. Re-entering a name and
// four digits does not confer access to past results. A teacher can issue
// a short-lived, single-use code after verifying the learner.
function applyPatch(patch){
  saveRoom(ctxRoom(),{...ctxState(),...patch});
  Object.assign(ctxState(),patch);
}
function studyKey(id){return 'ys_study_'+Assessment.version([ctxRoom(),id]).slice(0,12);}
function studySignature(id,exp){
  return sign(['ys-study',ctxRoom(),id,state.studyEpochs?.[id]||'1',exp].join('|'));
}
function setStudyReceipt(res,id,clear=false){
  const ttl=clear?0:30*86400,exp=Date.now()+ttl*1000;
  const value=clear?'':exp+'.'+studySignature(id,exp);
  res.appendHeader('Set-Cookie',studyKey(id)+'='+value+'; Path=/api/learning; HttpOnly; SameSite=Strict; Max-Age='+ttl);
}
function hasStudyReceipt(req,id){
  if(!id)return false;
  const prefix=studyKey(id)+'=';
  const cookie=String(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith(prefix));
  const [exp,sig]=cookie?.slice(prefix.length).split('.')||[];
  return Number(exp)>Date.now()&&sig===studySignature(id,exp);
}
function issueStudyCode(key){
  const person=state.students[key];
  requireValid(person&&Object.hasOwn(state.students,key),'请先选择本场学员');
  const id=person.learnerId||crypto.randomUUID();
  const code=crypto.randomBytes(6).toString('hex').toUpperCase(),expires=Date.now()+600000;
  const claims=Object.fromEntries(Object.entries(state.studyClaims||{}).filter(([,x])=>x.expires>Date.now()));
  claims[id]={digest:sign(['study-code',ctxRoom(),id,code].join('|')),expires};
  applyPatch({students:{...state.students,[key]:{...person,learnerId:id}},studyClaims:claims});
  return {ok:true,code,expires};
}
function personalLearning(req,res,b){
  const person=joinedStudent(b.name,b.tail),key=keyOf(b.name,b.tail),id=person.learnerId;
  if(b.action==='forget'){if(id)setStudyReceipt(res,id,true);return send(res,200,{ok:true});}
  if(b.action==='claim'){
    const code=Rules.text(b.code).toUpperCase(),claim=state.studyClaims?.[id];
    requireValid(claim&&claim.expires>Date.now()&&claim.digest===sign(['study-code',ctxRoom(),id,code].join('|')),
      '查看码不正确或已过期，请找讲师重新领取',409);
    const studyClaims={...state.studyClaims};delete studyClaims[id];
    applyPatch({studyClaims,studyEpochs:{...state.studyEpochs,[id]:crypto.randomUUID()}});
    setStudyReceipt(res,id);
    return send(res,200,{ok:true});
  }
  if(!hasStudyReceipt(req,id))return send(res,200,{ok:true,needsCode:true});
  if(b.action==='correct')applyPatch({corrections:Learning.requestCorrection(ctxState(),key,b)});
  return send(res,200,{ok:true,room:ctxRoom(),...Learning.transcript(ctxState(),key).public});
}
function modelCfg(){
  const c=state.config?.model||{};
  const envBase=(process.env.DEEPSEEK_BASE||'https://api.deepseek.com').replace(/\/+$/,'');
  const useEnv=!c.apiKey && !!process.env.DEEPSEEK_API_KEY && (!c.baseUrl||c.baseUrl==='https://api.deepseek.com'||c.baseUrl.replace(/\/+$/,'')===envBase);
  const base=useEnv?envBase:(c.baseUrl||envBase).replace(/\/+$/,'');
  const fallback=useEnv && !c.custom && (!c.model||c.model==='deepseek-flash');
  return {base,model:(fallback?process.env.DEEPSEEK_MODEL:null)||c.model||process.env.DEEPSEEK_MODEL||'deepseek-flash',
    key:c.apiKey||(useEnv?process.env.DEEPSEEK_API_KEY:'')};
}
function publicModel(){
  const m=modelCfg();
  return {baseUrl:m.base,model:m.model,hasKey:!!m.key,revision:state.config?.model?.revision||'initial'};
}
function editedModel(b){
  const current=modelCfg();
  const base=(String(b.baseUrl||'').trim()||current.base).replace(/\/+$/,'');
  const model=String(b.model||'').trim()||current.model;
  const apiKey=String(b.apiKey||'').trim();
  let url;
  try{url=new URL(base);}catch{}
  requireValid(url && !url.username && !url.password && !url.search && !url.hash &&
    (url.protocol==='https:' || (url.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))),
    '请填写 HTTPS 服务地址，本机调试可用 HTTP');
  requireValid(base===current.base || !!apiKey || !current.key,'切换模型服务地址时请重新填写 API Key');
  return {base,model,key:apiKey||(base===current.base?current.key:'')};
}
async function modelChat(messages,maxTokens,json,cfg=modelCfg(),purpose){
  if(!cfg.key) return {ok:false,error:'请先到本课堂的模型设置填写 API Key'};
  const t0=Date.now();
  try{
    const payload={model:cfg.model,messages,temperature:0,max_tokens:maxTokens||600};
    if(json)payload.response_format={type:'json_object'};
    // Profile the official endpoint only. Other compatible gateways keep
    // their own reasoning controls and accounting.
    if(json&&/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(cfg.base)&&/^deepseek-(?:flash|pro)$/.test(cfg.model)){
      if(['assignment','questions','practice'].includes(purpose))payload.thinking={type:'disabled'};
      if(['homework-grade','quiz-grade','question-check'].includes(purpose))payload.reasoning_effort='low';
    }
    const r=await fetch(cfg.base+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+cfg.key},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(90000),redirect:'error'});
    if(!r.ok) return {ok:false,error:'模型服务返回 HTTP '+r.status+'，请核对模型、额度和服务地址'};
    const j=await r.json();
    if(j.choices?.[0]?.finish_reason==='length')return {ok:false,error:'模型输出已达长度上限，本次结果未使用。请减少题量、分批送评或精简材料后重试'};
    const content=j.choices?.[0]?.message?.content;
    if(typeof content!=='string'||!content.trim())return {ok:false,error:'模型未返回正文，未采纳结果。请手工处理或确认用量后重试'};
    return {ok:true,content,ms:Date.now()-t0,model:cfg.model};
  }catch(e){return {ok:false,error:e.name==='TimeoutError'?'模型请求超时，请减少素材或重试':'模型服务暂不可用，请检查连接和返回格式'};}
}
function updateClock(b){
  const timer=changeTimer(state.timer,b);
  const patch={timer};
  if(['start','restart'].includes(b.action))patch.config={...state.config,wsMinutes:timer.duration/60000};
  applyPatch(patch);
  return Clock.state(timer);
}
function preparePoll(question,options){
  const q=Rules.text(question);
  const opts=(Array.isArray(options)?options:[]).map(Rules.text).filter(Boolean);
  requireValid(q&&opts.length>=2,'投票需要题干和至少两个选项');
  requireValid(new Set(opts).size===opts.length,'投票选项不能重复');
  return {question:q,options:opts};
}
function beginPoll(question,options){
  const poll=preparePoll(question,options);
  archivePoll('replaced');
  state.poll={active:true,...poll,roundId:crypto.randomUUID(),votes:{},startedAt:new Date().toLocaleString('zh-CN')};
  state.updatedAt=new Date().toISOString();save();
}
function changeGroupScore(group,delta){
  requireValid(groupsOn(),'分组抽签已关闭，按个人计分');
  requireValid(Object.hasOwn(state.groups,group),'分组不存在');
  const value=Number(delta);
  requireValid(Rules.text(delta)&&Number.isFinite(value),'请输入有效分数');
  const perf=Number(state.groups[group].perf||0)+value;
  requireValid(Number.isFinite(perf),'分数超出范围');
  state.groups[group].perf=perf;state.updatedAt=new Date().toISOString();save();
  return perf;
}
function savePlan(body,teacher){
  const st=ctxState(),plan=newPlan(st,body,teacher);
  const quiz={...st.quiz,plan};
  saveRoom(ctxRoom(),{...st,quiz});
  st.quiz=quiz;
  return {ok:true,plan:planState(st)};
}
function remoteExam(){
  const q=state.quiz||{},answered=Object.keys(q.answers||{}).length;
  const pending=Object.values(q.answers||{}).filter(a=>a.pending).length;
  const active=!!q.paper?.active;
  const paper=q.paper?{id:q.paper.id||q.paper.at||'',active}:null;
  const plan=planState(ctxState());
  const result={paper,answered,pending,plan};
  if(!active&&!pending){
    if(!plan)result.issue='请先保存本场试卷';
    else if(plan.stale)result.issue='题库已变，请重新核题';
    else result.next=plan;
  }
  return result;
}
function closeExam(){
  if(state.quiz?.paper){
    state.quiz.paper.active=false;
    state.quiz.paper.closedAt=state.quiz.paper.closedAt||new Date().toISOString();
    save();
  }
}
function allocatePaper(quiz,key,student){
  const paper=quiz.paper;
  student.learnerId??=crypto.randomUUID();
  if(quiz.audience)quiz.audience[key]={learnerId:student.learnerId,assignedAt:new Date().toISOString(),group:student.group};
  if(paper.mode==='random'){
    quiz.papers??={};
    quiz.papers[key]=quizBuildPaper(paper.counts?paper:quiz.config);
  }
}
function startExam(body){
  const cfg=Assessment.publishPlan(ctxState(),body);
  const questions=quizBuildPaper(cfg);
  requireValid(questions.length,'题库为空，请先备题');
  const round=(state.history?.quizzes||[]).filter(x=>x.reason!=='student_delete').length+(state.quiz?.paper?2:1);
  const paper={id:crypto.randomUUID(),round,published:cfg.results!=='manual',planId:state.quiz?.plan?.id||'',active:true,at:new Date().toLocaleString('zh-CN'),mode:cfg.mode,counts:cfg.counts,scores:cfg.scores,...(cfg.pool?{pool:cfg.pool}:{}),questions};
  const quiz={...state.quiz,config:cfg,paper,papers:{},audience:{},answers:{}};
  for(const [key,student] of Object.entries(state.students))allocatePaper(quiz,key,student);
  archiveQuiz('replaced');
  saveRoom(ctxRoom(),{...ctxState(),quiz});
  state.quiz=quiz;
  return {ok:true,count:questions.length,points:Rules.sum(questions.map(q=>q.score)),mode:cfg.mode};
}
function maskedQuiz(quiz){
  if(quiz.paper?.published!==false)return quiz;
  return {...quiz,answers:Object.fromEntries(Object.entries(quiz.answers||{}).map(([k,v])=>
    [k,{at:v.at,total:v.total,pending:true,score:null}]))};
}
function studentExam(k){
  const q=state.quiz||{},paper=q.paper;
  const a=q.answers?.[k];
  const qs=paper?.active&&!a?quizPaperFor(k):[];
  const result={id:paper?.id||paper?.at||'',active:!!paper?.active,submitted:!!a,pending:!!a?.pending,
    recordOpen:!!(q.audience?.[k]&&!q.audience[k].openedAt),
    withheld:!!a&&paper?.published===false,myScore:a&&paper?.published!==false&&!a.pending?a.score:null,total:a?.total??Rules.sum(qs.map(x=>x.score))};
  if(paper?.active) result.questions=qs.map(x=>({id:x.id,type:x.type,q:x.q,options:x.options||[],score:x.score,
    numeric:x.rule?.mode==='number'?{unit:x.rule.unit||'',tolerance:x.rule.tolerance||'0'}:undefined}));
  // Release comments after the session has ended. Do not include the reference answer.
  if(a && paper?.published!==false && !paper?.active && !a.pending)result.feedback=Assessment.quizDetail(q,k).items.map(x=>({
    no:x.no,question:x.question,answer:x.userAnswer,score:x.score,max:x.max,feedback:x.feedback
  }));
  return result;
}
// Keep unfinished multi-file work outside the room state. Only a complete batch replaces a submission.
const uploadTokens=new Map();
const uploadTemp=path.join(DATA_DIR,'.assignment-staging');
const tokenTTL=2*60*60*1000;
let sweepAt=0;
function stageUpload(buf,filename,key,batch){
  const now=Date.now();
  fs.mkdirSync(uploadTemp,{recursive:true,mode:0o700});
  if(now>sweepAt){
    sweepAt=now+600000;
    for(const [id,x] of uploadTokens)if(now-x.at>tokenTTL)uploadTokens.delete(id);
    for(const name of fs.readdirSync(uploadTemp)){
      if(!/^[a-f0-9-]{36}\.part$/.test(name))continue;
      const dest=path.join(uploadTemp,name);
      if(now-fs.statSync(dest).mtimeMs>tokenTTL)fs.unlinkSync(dest);
    }
  }
  const token=crypto.randomUUID();
  const tmp=path.join(uploadTemp,token+'.part');
  fs.writeFileSync(tmp,buf,{mode:0o600,flag:'wx'});
  uploadTokens.set(token,{tmp,at:now,name:filename,size:buf.length,room:ctxRoom(),key,batch});
  return token;
}
function fileContents(name,buf,sub){
  if(/\.json$/i.test(name)){
    try{const result=parseExamJson(buf.toString('utf8'));if(result)sub.jsonScore=result;}catch{}
    return;
  }
  if(!/\.(md|txt|html?|docx|pptx|pdf|xlsx)$/i.test(name)){sub.partial=true;return;}
  try{
    const part=extractText(name,buf).trim();
    const merged=[sub.text,part].filter(Boolean).join('\n\n');
    if(!part || merged.length>12000)sub.partial=true;
    sub.text=merged.slice(0,12000);
  }catch{sub.partial=true;}
}
function workDesk(teacher){
  const meta=cachedRoomMeta(ctxRoom()),team=Desk.reviewers(meta,loadTeachers(),teacher);
  return Desk.worklist(ctxState(),team,teacher,Roles.allows(access(teacher,ctxRoom()),'manage'));
}
function collaboration(teacher){
  return TeamFlow.dashboard(ctxState(),cachedRoomMeta(ctxRoom()),workDesk(teacher),publicModel(),planState(ctxState()),ctxRoom());
}
function saveSubmission(key,prev,sub,reason,archive=true){
  const oldLength=state.history?.submissions?.length||0;
  const oldDate=state.updatedAt;
  const owner=state.students[key.split('||')[0]];
  owner.learnerId??=crypto.randomUUID();
  sub.learnerId=owner.learnerId;
  sub.replaced=archive?!!prev:sub.replaced;
  const complete=Desk.closeHandoff(ctxState(),owner.learnerId,key.split('||')[1],sub);
  if(!sub.receiptId||archive)sub.receiptId=crypto.randomUUID();
  sub.taskSnapshot=structuredClone(Assessment.taskFor(ctxState(),key.split('||')[1]));
  if(prev&&archive)archiveSubmission(key,prev,reason);
  state.submissions[key]=sub;
  state.updatedAt=new Date().toISOString();
  try{applyPatch(complete);}catch(e){
    if(prev)state.submissions[key]=prev;else delete state.submissions[key];
    if(state.history?.submissions)state.history.submissions.length=oldLength;
    state.updatedAt=oldDate;
    throw e;
  }
}
function commitWork(b){
  const k=keyOf(b.name,b.tail),key=k+'||'+b.task;
  const prev=state.submissions[key];
  const batch=String(b.batch||'');
  const tokens=Array.isArray(b.tokens)?b.tokens:[];
  const note=Rules.text(b.text);
  // A lost HTTP response may be retried after the temporary uploads have been consumed.
  // Match the submitted payload even if the receipt or grade revision changed since then.
  const receipt=Assessment.version([note,tokens,Rules.text(b.fileName),Rules.text(b.q1),Rules.text(b.q2),Rules.text(b.q3)]);
  if(batch && prev?.batch===batch && prev?.committed){
    requireValid(prev.receipt===receipt,'上次提交已收到，修改后请作为新批次提交。当前草稿已保留。',409);
    return {ok:true,at:prev.at,count:prev.files?.length||0,revision:Assessment.version(prev)};
  }
  requireValid(Desk.accepting(ctxState(),k,b.task),'讲师已关闭作业提交或补交已到期，草稿已保留',409);
  requireValid(taskAllowed(b.task),state.retiredTasks?.[b.task]?'作业已改版，旧稿已保留。核对新版要求后再提交。':'该作业未启用',state.retiredTasks?.[b.task]?409:400);
  requireValid(state.students[k],'请先签到',400);
  checkVersion(b.revision,prev?Assessment.version(prev):'');
  checkVersion(b.taskRevision,Assessment.taskVersion(ctxState()));
  const at=new Date().toLocaleString('zh-CN');
  requireValid(tokens.length<=12 && new Set(tokens).size===tokens.length,'每份作业最多提交 12 个不同附件');
  requireValid(note.length<=8000,'作业正文限 8000 字');
  requireValid(tokens.length||note||b.q1||b.q2||b.q3,'请填写作业正文或选择附件');
  const staged=tokens.map(t=>{
    const entry=uploadTokens.get(t);
    requireValid(entry && entry.key===key && entry.room===ctxRoom() && entry.batch===batch && Date.now()-entry.at<tokenTTL,
      '附件暂存已过期，请重新上传',410);
    return entry;
  });
  const sub={id:crypto.randomUUID(),text:tokens.length?'':note,note:tokens.length?note:'',fileName:Rules.text(b.fileName),
    q1:Rules.text(b.q1),q2:Rules.text(b.q2),q3:Rules.text(b.q3),at,manual:[],score:null,batch,receipt,committed:true,files:[]};
  const dir=submissionDir(null,k);
  if(staged.length)fs.mkdirSync(dir,{recursive:true});
  const created=[];
  try{
    for(const item of staged){
      const safe=item.name.replace(/[^\w.\-\u4e00-\u9fa5]/g,'_').slice(-80);
      const fname=b.task+'-'+crypto.randomUUID()+'-'+safe;
      const dest=path.join(dir,fname);
      fs.copyFileSync(item.tmp,dest,fs.constants.COPYFILE_EXCL);
      created.push(dest);
      sub.files.push({name:item.name,size:item.size,path:fname,at});
      fileContents(item.name,fs.readFileSync(dest),sub);
    }
    saveSubmission(key,prev,sub,staged.length?'resubmit':'text_resubmit');
  }catch(e){
    for(const dest of created){try{fs.unlinkSync(dest);}catch{}}
    throw e;
  }
  tokens.forEach((t,i)=>{uploadTokens.delete(t);try{fs.unlinkSync(staged[i].tmp);}catch{}});
  return {ok:true,at,count:sub.files.length,revision:Assessment.version(sub)};
}
function saveTaskPlan(data,fromPackage=false){
  const patch=Assessment.prepareTasks(ctxState(),data,fromPackage);
  const next={...ctxState(),...patch};
  saveRoom(ctxRoom(),next);
  Object.assign(ctxState(),patch);
  return patch.tasks;
}
function getArchivedExam(id,original=false){
  const item=state.history?.quizzes?.find(x=>x.id===id);
  requireValid(item,'未找到该场考试记录',404);
  let record=item;
  if(item.archived){
    try{record=JSON.parse(fs.readFileSync(historyArchivePath('quizzes',item.id),'utf8'));}
    catch{requireValid(false,'历史详情文件未找到，原有汇总仍保留',404);}
  }
  if(original)return {paper:record,papers:record.papers,answers:record.answers,audience:record.audience};
  return Learning.amendedExam(ctxState(),record);
}
function quizBuildPaper(cfg){
  cfg=cfg||{}; const counts=cfg.counts||{}, scores=cfg.scores||{},pool=cfg.pool?new Set(cfg.pool):null;
  const pick=function(t,n){
    let arr=(state.quiz.bank[t]||[]).slice();
    if(pool)arr=arr.filter(q=>pool.has(q.id));
    if(cfg.mode!=='seq'){ for(let i=arr.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); const x=arr[i];arr[i]=arr[j];arr[j]=x; } }
    return arr.slice(0,Math.max(0,Math.min(Number(n)||0,arr.length))).map(function(q){ const c=Object.assign({},q); c.type=t; c.score=Number(scores[t]||0)||0; return c; });
  };
  return [].concat(pick('choice',counts.choice),pick('judge',counts.judge),pick('blank',counts.blank),pick('short',counts.short));
}
function quizPaperFor(k){
  const q=state.quiz||{}; const pz=q.paper;
  if(!pz||!pz.active) return [];
  if(pz.mode!=='random') return pz.questions||[];
  q.papers=q.papers||{};
  if(!q.papers[k] && state.students[k]){ q.papers[k]=quizBuildPaper(pz.counts?pz:q.config); save(); }
  return q.papers[k]||[];
}
function studentTasks(k){
  return Rules.taskList(ctxState()).filter(t=>!k||Desk.issued(ctxState(),k,t.id)).map(t=>({extension:k?Desk.extension(ctxState(),k,t.id):undefined,id:t.id,title:t.title,rootId:t.rootId||t.id,versionNo:t.versionNo||1,goal:t.goal||'',scenario:t.scenario||'',requirements:t.requirements||[],
    deliverable:t.deliverable||'',acceptance:t.acceptance||'',pts:t.pts,rubric:t.rubric.map(c=>({t:c.t,pts:c.pts}))}));
}
function studentView(k,scope){
  const s=state.students[k];
  const poll=state.poll;
  const voted=!!(poll.votes&&poll.votes[k]!==undefined);
  const _groupsOn=groupsOn();
  const {work,members,current}=totals(scope,true);
  const points=members.get(k)||{},available=studentTasks(k);
  const older=Object.keys(state.submissions||{}).filter(id=>id.startsWith(k+'||')&&!current.has(id.split('||')[1])).length;
  return {
    ok:true,room:ctxRoom(),closed:!!state.closure,scope:work.scope,older,
    me:s?{name:s.name,tail:s.tail,group:s.group,...points,score:_groupsOn?points.groupScore:points.individualScore}:null,
    groupsEnabled:_groupsOn,groupMax:Math.max(1,Math.min(10,Number(state.config&&state.config.groupMax)||3)),reviewEnabled:reviewOn(),hwCount:available.length,
    poll: poll.active?{active:true,roundId:pollRound(poll),question:poll.question,options:poll.options,voted,myVote:voted?poll.votes[k]:null,startedAt:poll.startedAt}:{active:false},
    hwOpen: !!(state.config&&state.config.hwOpen),
    workshopOpen: !!(state.config&&state.config.workshopOpen),
    tasksVersion:Assessment.taskVersion(ctxState()),
    tasksCount:available.length,
    pastTasks:Object.values(state.retiredTasks||{}).map(t=>({id:t.id,title:t.title,rootId:t.rootId||t.id,versionNo:t.versionNo||1,pts:t.pts})),
    roll:(function(){var r=state.roll||{};return {active:!!r.active,name:r.name||'',selected:!!(r.active&&r.key===k)};})(),
    card:activeCard(ctxState()),
    materialOpen:!!(state.config&&state.config.materialOpen),
    materials:!state.config?.materialOpen?[]:(function(){var out=[];try{var m=cachedRoomMeta(ctxRoom());out=(m.files||[]).filter(function(f){return f.released!==false}).map(function(f){return {name:f.name,url:'/api/room/file?name='+encodeURIComponent(f.stored)+'&room='+encodeURIComponent(ctxRoom())+'&download=1&filename='+encodeURIComponent(f.name)}})}catch(e){}; (state.materials||[]).filter(visible).forEach(function(x){out.push({name:x.name,url:x.url,type:x.type||''})}); return out})(),
    tasks:state.tasks?.length?available:[],assignmentGuide:state.tasks?.length?undefined:available,
    timer:Clock.state(state.timer),
    buzz:{enabled:!!(state.buzz&&state.buzz.enabled),running:!!(state.buzz&&state.buzz.running),winner:(state.buzz&&state.buzz.winner)||'',winnerKey:(state.buzz&&state.buzz.winnerKey)||'',won:!!(state.buzz&&state.buzz.winnerKey&&state.buzz.winnerKey===k),round:(state.buzz&&state.buzz.round)||0},
    quiz:studentExam(k),
    groupCounts: groupCounts(),
    groups: Object.keys(state.groups).map(g=>({id:g,name:state.groups[g].name})),
    submissions:s?Object.entries(state.submissions).filter(([id])=>id.startsWith(k+'||')&&(work.scope==='all'||current.has(id.split('||')[1]))).map(([id,sub])=>({
      task:id.split('||')[1],at:sub.at,total:sub.score?.total??null,max:sub.score?.max,rate:Rules.percent(sub.score?.total,sub.score?.max),files:sub.files?.length||0,
      feedback:sub.score?.feedback||'',items:sub.score?.items?.filter?.(x=>x?.t)?.map(x=>({t:x.t,score:x.score,pts:x.pts,reason:x.reason}))||[],
      ...Desk.receipt(sub),hasText:!!(sub.note||(!sub.files?.length&&sub.text)),revision:Assessment.version(sub)
    })):[]
  };
}

function remoteView(){
  const cfg=state.config||{}, poll=state.poll||{}, buzz=state.buzz||{}, quiz=state.quiz||{};
  let roomTitle=''; try{ roomTitle=cachedRoomMeta(ctxRoom()).title||''; }catch(e){}
  const paper=quiz.paper||{}, timer=state.timer||{}, roll=state.roll||{};
  const groups=Object.keys(state.groups||{}).map(function(g){return {id:g,name:(state.groups[g]&&state.groups[g].name)||g,perf:Number((state.groups[g]&&state.groups[g].perf)||0)}});
  const cards=(state.cards||[]).map(function(c){return {id:c.id,theme:c.theme,type:c.type}});
  const active=activeCard(ctxState());
  return {
    ok:true,room:ctxRoom(),title:roomTitle,closed:!!state.closure,materialOpen:!!cfg.materialOpen,hwOpen:!!cfg.hwOpen,groupsEnabled:groupsOn(),reviewEnabled:reviewOn(),hwCount:hwCountOn(),screenView:cfg.screenView||'data',screenDataTab:cfg.screenDataTab||'base',
    screenView:cfg.screenView||'data',workshopOpen:!!cfg.workshopOpen,
    groups:groups,
    roll:{active:!!roll.active,name:roll.name||'',round:roll.round||0},
    poll:{active:!!poll.active,question:poll.question||'',options:poll.options||[],count:Object.keys(poll.votes||{}).length,results:poll.results||{},startedAt:poll.startedAt||''},
    buzz:{enabled:!!buzz.enabled,running:!!buzz.running,winner:buzz.winner||'',winnerKey:buzz.winnerKey||'',round:buzz.round||0},
    quiz:{...remoteExam(),active:!!paper.active,mode:paper.mode||(quiz.config&&quiz.config.mode)||'',count:paper.count||((paper.questions||[]).length),answered:Object.keys(quiz.answers||{}).length,bank:{choice:((quiz.bank||{}).choice||[]).length,judge:((quiz.bank||{}).judge||[]).length,blank:((quiz.bank||{}).blank||[]).length,short:((quiz.bank||{}).short||[]).length}},
    timer:{...Clock.state(timer),workshopOpen:!!cfg.workshopOpen},
    activeCard:active?{id:active.id,theme:active.theme,type:active.type,content:active.content}:null,
    cards:cards,
    presets:(state.votePresets||[]).map(function(v){return {id:v.id,question:v.question,options:v.options}})
  };
}

// A projection command is scoped to a stored file in the current room.
// Page counts are metadata only. Legacy files without it are read on explicit selection.
function onProjector(f){
  return f.projectable!==false&&/\.(pptx?|html?)$/i.test(f.name||'');
}
function writeMeta(meta) {
  const file=roomMetaFile(ctxRoom()),temp=file+'.'+crypto.randomUUID()+'.tmp';
  try{
    fs.writeFileSync(temp,JSON.stringify(meta,null,1),{mode:fs.statSync(file,{throwIfNoEntry:false})?.mode & 0o777 || 0o600});
    fs.renameSync(temp,file);clearRoomMetaCache(ctxRoom());
  }finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function closeDistribution(teacher){
  applyPatch({config:{...state.config,materialOpen:false},materialHistory:[...state.materialHistory||[],
    {at:new Date().toISOString(),action:'close',by:operator(teacher),changes:[],visible:[]}]});
}
function distribution(b,teacher){
  const st=ctxState(),meta=cachedRoomMeta(ctxRoom());
  const plan=releasePlan(st,meta,b);
  if(b.preview)return {ok:true,revision:plan.revision,selected:plan.changed,final:plan.final,open:plan.open};
  checkVersion(b.revision,plan.revision,true);
  const at=new Date().toISOString();
  const update=f=>plan.selected.has(f.stored||f.id)?{...f,released:plan.release,releasedAt:at,batch:plan.release?plan.batch:f.batch||0}:f;
  const config={...st.config,materialOpen:plan.open,materialBatch:plan.batch};
  const receipt={at,by:operator(teacher),batch:plan.batch,action:plan.release?'send':plan.selected.size?'withdraw':'open',
    changes:plan.changed.map(x=>({id:x.id,name:x.name})),visible:(plan.open?plan.final:[]).map(x=>({id:x.id,name:x.name}))};
  const next={...st,materials:(st.materials||[]).map(update),config,updatedAt:at,materialHistory:[...st.materialHistory||[],receipt]};
  const files=(meta.files||[]).map(update);
  const changing=files.some((file,i)=>file!==meta.files[i]);
  if(changing)writeMeta({...meta,files});
  try{saveRoom(ctxRoom(),next);}catch(e){if(changing)writeMeta(meta);throw e;}
  Object.assign(st,next);
  return {ok:true,count:plan.changed.length,batch:plan.batch,materialOpen:plan.open,visible:plan.open?plan.final.length:0};
}
function courseFiles(){
  return (cachedRoomMeta(ctxRoom()).files||[]).filter(onProjector)
    .map(f=>({id:f.stored,name:f.name,pages:Number(f.pages)||0}));
}
function pptxPageCount(buf){
  try{return zipRead(buf).filter(e=>/^ppt\/slides\/slide\d+\.xml$/i.test(e.name)).length}
  catch{return 0}
}
// The mobile controller needs counts and display settings, not full rosters or submissions.
function controllerView(){
  const v=remoteView(),metrics=totals(),cfg=state.config||{};
  return {
    ok:true,room:v.room,closed:v.closed,courseFiles:courseFiles(),
    config:{
      screenView:v.screenView,screenDataTab:v.screenDataTab,materialOpen:v.materialOpen,
      workshopOpen:v.workshopOpen,activeCard:v.activeCard?.id||'',wsMinutes:cfg.wsMinutes,slide:Number(cfg.slide)||0,
      courseFile:cfg.courseFile||'',coursePages:cfg.coursePages||0
    },
    studentCount:Object.keys(state.students||{}).length,
    submissionCount:metrics.work.count,
    hwOpen:v.hwOpen,groupsEnabled:v.groupsEnabled,
    groups:metrics.groups,
    poll:{active:v.poll.active,question:v.poll.question,count:v.poll.count},
    roll:v.roll,buzz:v.buzz,timer:{...v.timer,duration:state.timer?.duration||0},
    quiz:remoteExam(),
    votePresets:v.presets,cards:(state.cards||[]).map(c=>({id:c.id,type:c.type,theme:c.theme,content:c.content}))
  };
}
function adminView(fileStatus=false,compact=false,scope,teacher){
  const counts=groupCounts();
  const qz=state.quiz||{bank:{},config:{},paper:null,answers:{}};
  const qans=Object.values(qz.answers||{});
  const graded=qans.filter(a=>!a.pending);
  const quizInfo={plan:planState(ctxState()),bank:Rules.counts(qz.bank),revision:Assessment.bankVersion(ctxState()),config:qz.config||{},
    paper:qz.paper?{id:qz.paper.id||qz.paper.at,round:qz.paper.round,published:qz.paper.published!==false,active:!!qz.paper.active,at:qz.paper.at,closedAt:qz.paper.closedAt,mode:qz.paper.mode,
      count:qz.paper.questions.length,points:Rules.sum(qz.paper.questions.map(q=>q.score))}:null,
    answered:qans.length,graded:graded.length,pending:qans.length-graded.length,
    avg:Rules.mean(Rules.sum(graded.map(a=>a.score)),graded.length),groups:quizGroupStats(ctxState())};
  const results={};
  if(state.poll.options&&state.poll.options.length){ state.poll.options.forEach((o,i)=>{results[i]=0}); Object.values(state.poll.votes||{}).forEach(v=>{ if(results[v]!==undefined) results[v]++ }); }
  // Polling the operations dashboard only needs a per-task count, never full work or file lists.
  const {members,groups,records,work}=totals(scope);
  const subs=records.map(({key:k})=>{
    const p=k.split('||'),st=state.students[p[0]]||{},sub=state.submissions[k];
    if(compact)return {task:p[1]};
    return {key:k,studentKey:p[0],name:st.name||p[0],tail:st.tail||'',task:p[1],slot:fileStatus?reviewSlot(ctxState(),'homework',k,teacher):undefined,basis:fileStatus?Assessment.basis(ctxState(),sub,p[1]):undefined,text:sub.text||'',note:sub.note||'',reviews:fileStatus?(sub.reviews||[]).slice(-3).map(r=>({at:r.at,by:r.by,reason:r.reason,previous:{total:r.previous?.total,feedback:r.previous?.feedback}})):undefined,jsonScore:sub.jsonScore,partial:!!sub.partial,revision:fileStatus?Assessment.submissionVersion(ctxState(),k):undefined,fileName:sub.fileName||'',q1:sub.q1||'',q2:sub.q2||'',q3:sub.q3||'',files:fileStatus?gradingFiles(sub,p[0]):sub.files||[],at:sub.at,manual:sub.manual||[],score:sub.score||null}; });
  return {ok:true,title:cachedRoomMeta(ctxRoom()).title||'课堂 '+ctxRoom(),closed:!!state.closure,homework:work,currentHomework:compact&&work.scope==='all'?totals('current').work:undefined,courseFiles:courseFiles(),timer:Clock.state(state.timer),workshopOpen:!!(state.config&&state.config.workshopOpen),quiz:quizInfo,model:publicModel(),config:{...state.config,model:undefined},taskRevision:Assessment.taskVersion(ctxState()),retiredTasks:state.retiredTasks||{},groupsEnabled:groupsOn(),reviewEnabled:!state.closure&&reviewOn(),hwCount:hwCountOn(),votePresets:state.votePresets||[],cards:state.cards||[],materials:state.materials||[],rubrics:state.rubrics||{},activeCard:(state.config&&state.config.activeCard)||'',activeCardData:(function(){var c=(state.cards||[]).filter(function(x){return x.id===(state.config&&state.config.activeCard)})[0];return c?{theme:c.theme,type:c.type,content:c.content,attrs:c.attrs}:null;})(),tasks:state.tasks||[],hwOpen:!!(state.config&&state.config.hwOpen),buzz:state.buzz||{enabled:false,running:false,winner:''},students:Array.from(members,([key,score])=>({...state.students[key],key,...score})),groups,counts,roll:state.roll||{active:false},poll:{active:state.poll.active,question:state.poll.question,options:state.poll.options,votes:state.poll.votes,results,startedAt:state.poll.startedAt},submissions:subs,updatedAt:state.updatedAt};
}
/* 【JSON 解读模块·临时】解析考试结果 JSON，提取评分（总分/等级/姓名/提示次数/各题得分）。
   通用字段名匹配（中/英），兼容不同 JSON 结构；解析不出的字段留 null，raw 保留原始 JSON。
   仅供讲师复核，上传的分数不直接入账。*/
function parseExamJson(text){
  let obj; try{ obj=JSON.parse(text); }catch(e){ return null; }
  const out={ok:true,raw:obj,total:null,grade:null,name:null,hint:null,items:[],at:new Date().toLocaleString('zh-CN')};
  const num=function(v){ return (typeof v==='number'&&isFinite(v))?v:null; };
  (function walk(o){
    if(!o||typeof o!=='object') return;
    if(Array.isArray(o)){ o.forEach(walk); return; }
    const sc0=(o.score!=null)?num(o.score):(o.pts!=null)?num(o.pts):(o.得分!=null)?num(o.得分):(o.point!=null)?num(o.point):null;
    const tt0=(o.t!=null)?o.t:(sc0!==null&&o.name!=null)?o.name:(sc0!==null&&o.id!=null)?o.id:(sc0!==null&&o.title!=null)?o.title:(sc0!==null&&o.task!=null)?o.task:(o.dim!=null)?o.dim:(o.题目!=null)?o.题目:(o.维度!=null)?o.维度:null;
    if(sc0!==null&&tt0!==null&&out.items.length<40) out.items.push({t:String(tt0),score:sc0,desc:o.desc||o.说明||o.reason||''});
    for(const k in o){
      const v=o[k]; const key=String(k).toLowerCase();
      if(out.total===null&&/^(total|totalscore|finalscore|final|score|sum|zongfen|总分|总成绩|得分)$/.test(key)&&num(v)!==null) out.total=num(v);
      if(out.grade===null&&/^(grade|level|band|档次|等级|评级)$/.test(key)&&typeof v==='string') out.grade=v;
      if(out.name===null&&/^(name|姓名|考生|student|candidate|username|用户)$/.test(key)&&typeof v==='string') out.name=v;
      if(out.hint===null&&/^(hint|hints|hintcount|usehints|tips|提示次数)$/.test(key)&&num(v)!==null) out.hint=num(v);
      walk(v);
    }
  })(obj);
  return out;
}
function mcpToolDefs(){
  return [
    {name:'room.create',description:'默认创建空白场次，sample=true 使用示例作业',inputSchema:{type:'object',properties:{title:{type:'string'},sample:{type:'boolean'}}}},
    {name:'room.list',description:'列出房间',inputSchema:{type:'object',properties:{}}},
    {name:'room.state',description:'读取房间状态',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'poll.start',description:'发起投票',inputSchema:{type:'object',properties:{room:{type:'string'},question:{type:'string'},options:{type:'array',items:{type:'string'}}},required:['room','question','options']}},
    {name:'poll.stop',description:'结束投票',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'buzz.start',description:'开始一轮抢答',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'quiz.plan',description:'读取本场待发卷、库存与版本。action=save 时需传入 revision（题库版本）、planRevision（原方案版本或空串）、mode、counts、scores。可选 pool 限定本场题目编号，results 选择成绩发布方式。不会发布。',inputSchema:{type:'object',properties:{room:{type:'string'},action:{type:'string',enum:['read','save']},revision:{type:'string'},planRevision:{type:'string'},mode:{type:'string',enum:['random','seq']},counts:{type:'object'},scores:{type:'object'},pool:{type:'array',items:{type:'string'},maxItems:200},results:{type:'string',enum:['auto','manual']}},required:['room']}},
    {name:'quiz.publish',description:'发布已保存且与题库一致的本场试卷。可用 planRevision 锁定核对过的版本。',inputSchema:{type:'object',properties:{room:{type:'string'},planRevision:{type:'string'}},required:['room']}},
    {name:'score.adjust',description:'调整小组表现分',inputSchema:{type:'object',properties:{room:{type:'string'},group:{type:'string'},delta:{type:'number'}},required:['room','group','delta']}},
    {name:'report.export',description:'课堂摘要。默认当前任务，scope=all 纳入往期任务。details=true 由有权导出者显式选择逐人统计。',inputSchema:{type:'object',properties:{room:{type:'string'},scope:{type:'string',enum:['current','all']},details:{type:'boolean'}},required:['room']}},
    {name:'homework.download',description:'批量下载学员作业文件。返回带签名的 zip 下载地址，可直接 HTTP GET；支持按任务(task)或学员(student=姓名|尾号)筛选。',inputSchema:{type:'object',properties:{room:{type:'string'},task:{type:'string'},student:{type:'string'},scope:{type:'string',enum:['current','all']}},required:['room']}},
    {name:'homework.list',description:'列出当前场次的实际作业（题目、评价维度、验收标准、数量）。',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'homework.add',description:'新增一道作业。title 必填，requirements 是要求数组。首次新增将替换内置示例，旧提交保留。先用 homework.list 检查。',inputSchema:{type:'object',properties:{room:{type:'string'},title:{type:'string'},requirements:{type:'array',items:{type:'string'}},deliverable:{type:'string'},acceptance:{type:'string'},scenario:{type:'string'}},required:['room','title']}},
    {name:'homework.update',description:'编辑实际作业；用 id 指定，title/requirements/deliverable/acceptance/scenario 按需更新。',inputSchema:{type:'object',properties:{room:{type:'string'},id:{type:'string'},title:{type:'string'},requirements:{type:'array',items:{type:'string'}},deliverable:{type:'string'},acceptance:{type:'string'},scenario:{type:'string'}},required:['room','id']}},
    {name:'homework.delete',description:'删除实际作业；用 id 指定。删除后数量自动减少，其他作业 id 不变。',inputSchema:{type:'object',properties:{room:{type:'string'},id:{type:'string'}},required:['room','id']}},
    {name:'screen.url',description:'取大屏地址',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'material.put',description:'导入课程素材或登记外链，默认待发送。由讲师在工作坊确认学员领取清单。',inputSchema:{type:'object',properties:{room:{type:'string'},name:{type:'string'},filename:{type:'string'},data_base64:{type:'string'},url:{type:'string'},type:{type:'string'},description:{type:'string'}},required:['room','name']}},
    {name:'card.put',description:'导入行动卡或场景卡；带 id 为更新，不带为新增。',inputSchema:{type:'object',properties:{room:{type:'string'},id:{type:'string'},theme:{type:'string'},type:{type:'string'},content:{type:'string'},attrs:{type:'string'}},required:['room','theme']}},
    {name:'votebank.put',description:'导入投票题库；mode=append/replace，presets 为 {question,options[]} 数组。',inputSchema:{type:'object',properties:{room:{type:'string'},mode:{type:'string',enum:['append','replace']},presets:{type:'array',items:{type:'object',properties:{question:{type:'string'},options:{type:'array',items:{type:'string'}}},required:['question','options']}},question:{type:'string'},options:{type:'array',items:{type:'string'}}},required:['room']}},
    {name:'rubric.put',description:'导入作业评分标准；items 为 {t,pts,desc}，按 task 保存。',inputSchema:{type:'object',properties:{room:{type:'string'},task:{type:'string'},items:{type:'array',items:{type:'object',properties:{t:{type:'string'},pts:{type:'number'},desc:{type:'string'}},required:['t','pts']}}},required:['room','task','items']}}

,
    {name:'remote.state',description:'读取遥控器状态：投票、抢答、答题、计时、分组、卡片、素材/作业开关。语音控制前先查状态。',inputSchema:{type:'object',properties:{room:{type:'string'}},required:['room']}},
    {name:'remote.control',description:'执行遥控器操作，适合语音/Agent：material.open/close/toggle、hw.open/close/toggle、screen.set、group.score、roll.start/stop、poll.start/stop、buzz.enable/disable/start/reset、quiz.start/close、timer.start/restart/pause/resume/reset、workshop.open/close、card.push/withdraw。',inputSchema:{type:'object',properties:{room:{type:'string'},action:{type:'string',enum:['material.open','material.close','material.toggle','hw.open','hw.close','hw.toggle','screen.set','group.score','roll.start','roll.stop','poll.start','poll.stop','buzz.enable','buzz.disable','buzz.start','buzz.reset','quiz.start','quiz.close','timer.start','timer.restart','timer.pause','timer.resume','timer.reset','workshop.open','workshop.close','card.push','card.withdraw']},group:{type:'string'},delta:{type:'number'},view:{type:'string',enum:['course','data','report','workshop']},presetId:{type:'string'},question:{type:'string'},options:{type:'array',items:{type:'string'}},cardId:{type:'string'},id:{type:'string'},minutes:{type:'number'},timerRevision:{type:'string'},planRevision:{type:'string'},materialRevision:{type:'string'},mode:{type:'string',enum:['random','seq']},counts:{type:'object'},scores:{type:'object'}},required:['room','action']}}
  ];
}
function mcpHelpHtml(){
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>YSCOT MCP 接入说明</title><style>
  :root{--bg:#0e0e10;--card:#17171b;--line:#2b2b32;--text:#f4efe2;--muted:#9db3a6;--lime:#cbf74e}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.7 -apple-system,"Microsoft YaHei",sans-serif}
  main{max-width:900px;margin:0 auto;padding:48px 24px 80px}h1{font-size:30px;margin:0 0 8px}h2{font-size:18px;margin:30px 0 8px;color:var(--lime)}
  p,li{color:#d8d2c5}small,.muted{color:var(--muted)}code{background:#22231f;color:#e7f9a6;border-radius:5px;padding:2px 5px}
  pre{background:#111216;border:1px solid var(--line);border-radius:10px;padding:14px;overflow:auto;color:#dce9c4;font:12.5px/1.6 Consolas,monospace}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin:18px 0}.warn{border-color:rgba(203,247,78,.45);background:rgba(203,247,78,.07)}
  a{color:var(--lime)}table{width:100%;border-collapse:collapse;margin-top:8px}td,th{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:500}
  </style></head><body><main>
  <h1>YSCOT MCP 接入说明</h1>
  <p class="muted">这里是 MCP JSON-RPC 端点，不是普通网页。浏览器直接打开看到这一段是正常的；AI 客户端应使用 POST 请求。</p>
  <div class="card warn"><b>先看这一条：401 unauthorized 不是服务坏了。</b><br>需要在请求头带 <code>Authorization: Bearer &lt;MCP_TOKEN&gt;</code>。登录后在工作台「模型与MCP」页的「MCP 接入令牌」里查看，可复制、可重置；只对当前讲师的场次生效，不要发给外部。</div>
  <h2>1. 客户端配置（通用 MCP HTTP）</h2>
  <pre>{
  "mcpServers": {
    "yscot": {
      "type": "http",
      "url": "https://yscot.clawshell.online/mcp",
      "headers": {
        "Authorization": "Bearer &lt;MCP_TOKEN&gt;"
      }
    }
  }
}</pre>
  <p class="muted">不同客户端的字段名可能略有差异；核心只有两个：URL 和 Authorization 请求头。</p>
  <h2>2. 先用 curl 验证</h2>
  <pre>export MCP_TOKEN='从工作台 → 模型与MCP → MCP 接入令牌 复制'
curl -s https://yscot.clawshell.online/mcp \
  -X POST \
  -H "Authorization: Bearer $MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'</pre>
  <p>返回里有 <code>"tools":[ ... ]</code> 就说明令牌和端点都通了。</p>
  <h2>3. 调用一个工具</h2>
  <pre>{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "votebank.put",
    "arguments": {
      "room": "YQ2X",
      "mode": "append",
      "presets": [
        {"question": "你从什么时候开始接触 AI？", "options": ["今天第一次", "半年内", "一到三年", "三年以上"]}
      ]
    }
  }
}</pre>
  <h2>4. 常用内容工具</h2>
  <table><tr><th>工具</th><th>用途</th><th>关键参数</th></tr>
  <tr><td><code>votebank.put</code></td><td>遥控器投票题库</td><td><code>room, mode, presets[{question,options}]</code></td></tr>
  <tr><td><code>material.put</code></td><td>课程素材</td><td><code>room, name, data_base64</code> 或 <code>url</code></td></tr>
  <tr><td><code>card.put</code></td><td>行动卡 / 场景卡</td><td><code>room, theme, type, content, attrs</code></td></tr>
  <tr><td><code>rubric.put</code></td><td>作业评分标准</td><td><code>room, task(见 homework.list), items[{t,pts,desc}]</code></td></tr>
  <tr><td><code>quiz.plan</code></td><td>读写本场待发卷</td><td><code>room, action, revision, planRevision, mode, counts, scores</code></td></tr>
  <tr><td><code>quiz.publish</code></td><td>按已保存的本场试卷发布</td><td><code>room, planRevision</code></td></tr>

  <tr><td><code>remote.state</code></td><td>读取遥控器状态</td><td><code>room</code>；返回投票、答题、计时、分组、卡片</td></tr>
  <tr><td><code>remote.control</code></td><td>执行遥控器动作</td><td><code>room, action</code>；如 <code>screen.set</code>、<code>material.toggle</code>、<code>roll.start</code>、<code>poll.start</code>、<code>timer.start</code></td></tr>
  <tr><td><code>homework.download</code></td><td>批量下载学员作业</td><td><code>room, task?, student?</code>；返回带签名的 zip 地址</td></tr>
  <tr><td><code>homework.list</code></td><td>查看实际作业</td><td><code>room</code>；返回题目、评价维度、验收标准、数量</td></tr>
  <tr><td><code>homework.add</code></td><td>新增一道作业</td><td><code>room, title, requirements[], deliverable?, acceptance?</code></td></tr>
  <tr><td><code>homework.update</code></td><td>编辑作业</td><td><code>room, id, title?, requirements[]?, deliverable?, acceptance?</code></td></tr>
  <tr><td><code>homework.delete</code></td><td>删除作业</td><td><code>room, id</code></td></tr>
  </table>
  <h2>5. 也可直接调 /api 后台（可选）</h2>
  <p>同一个个人 token 也能直接调用 /api 后台接口，不需要教师登录 Cookie。必须带 <code>?room=场次码</code>；token 只能操作自己的场次。</p>
  <pre>curl -s "https://yscot.clawshell.online/api/admin/quizbank?room=YQ2X" \
  -X POST \
  -H "Authorization: Bearer $MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"append","bank":{"judge":[{"q":"完成后应检查结果","answer":"对"}]}}'</pre>
  <p class="muted">401 = 没有 token；403 = token 没有该场次权限。</p>
  <h2>6. 常见错误</h2>
  <table><tr><th>现象</th><th>处理</th></tr>
  <tr><td>401 unauthorized</td><td>到工作台「模型与MCP → MCP 接入令牌」复制；检查是否被重置或多了空格；不要用浏览器 GET 代替 POST。</td></tr>
  <tr><td>工具返回“题库为空”</td><td>先导入 <code>votebank.put</code> 或后台「在线答题」题库；投票题和答题题库不是同一份数据。</td></tr>
  <tr><td>找不到房间</td><td><code>room</code> 必须是 4 位大写场次码，例如 <code>YQ2X</code>。</td></tr>
  <tr><td>素材超过大小</td><td>单个素材 ≤ 10MB；MCP 请求体 ≤ 16MB，建议大文件走 <code>url</code> 外链。</td></tr>
  </table>
  <p class="muted">完整字段与返回示例：<a href="https://github.com/jorinyang/YSCOT/blob/main/docs/09-MCP内容导入标准.md">docs/09-MCP内容导入标准.md</a></p>
  </main></body></html>`;
}

function mcpTaskReq(v){
  if(Array.isArray(v)) return v.map(function(x){return String(x).trim()}).filter(Boolean).slice(0,20);
  return String(v==null?'':v).split(/\r?\n|[,，;；]/).map(function(x){return x.trim()}).filter(Boolean).slice(0,20);
}
function mcpTaskView(t){ return {goal:t.goal||'',versionNo:t.versionNo||1,pts:t.pts,rubric:t.rubric,id:String(t.id||''),title:String(t.title||''),requirements:(t.requirements||[]).map(String),deliverable:String(t.deliverable||''),acceptance:String(t.acceptance||''),scenario:String(t.scenario||'')}; }
function mcpTaskIndex(tasks,id){ const key=String(id||'').trim(); return (tasks||[]).findIndex(function(t){return String(t.id)===key}); }
function mcpTasks(){
  return Rules.taskList(ctxState()).map(mcpTaskView);
}
async function mcpHandle(msg, mcpTeacher, mcpBase){
  const id=(msg&&msg.id!==undefined)?msg.id:null;
  const method=msg&&msg.method;
  const reply=function(result){ return {jsonrpc:'2.0',id,result}; };
  if(method==='initialize') return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'yscot',version:'0.4.0'}});
  if(method==='notifications/initialized') return {jsonrpc:'2.0',id:null,result:{ok:true}};
  if(method==='tools/list') return reply({tools:mcpToolDefs()});
  if(method==='tools/call'){
    const name=msg.params&&msg.params.name; const a=(msg.params&&msg.params.arguments)||{};
    const room=String(a.room||'').trim().toUpperCase();
    const scoped=!['room.create','room.list'].includes(name);
    if(scoped&&!(room===DEFAULT_ROOM||validRoom(room)&&fs.existsSync(roomStateFile(room)))){
      return reply({isError:true,content:[{type:'text',text:'请提供有效的场次码，先用 room.list 查看'}]});
    }
    setRoom(room);
    if(!Roles.granted(mcpTeacher,Roles.mcpAction(name),()=>access(mcpTeacher,room))) return reply({isError:true,content:[{type:'text',text:'当前角色没有这项场次权限'}]});
    try{
      if(scoped&&state.closure&&!(name==='quiz.plan'&&a.action!=='save')&&!['remote.state','room.state','homework.list','homework.download','report.export','screen.url'].includes(name))
        return reply({isError:true,content:[{type:'text',text:'本场已结束，请由场次负责人在协作图重新开启'}]});
      if(name==='room.create'){ const code=createRoom(a.title,a.city,a.date,mcpTeacher&&mcpTeacher.id,a.province,a.project,a.sample); return reply({content:[{type:'text',text:JSON.stringify({code,urls:{ops:'/ops?room='+code,screen:'/screen?room='+code}})}]}); }
      if(name==='room.list') return reply({content:[{type:'text',text:JSON.stringify(listRooms(mcpTeacher))}]});
      if(name==='remote.state') return reply({content:[{type:'text',text:JSON.stringify(remoteView())}]});
      if(name==='remote.control'){
        const bad=function(msg){return reply({isError:true,content:[{type:'text',text:msg}]})};
        const act=String(a.action||'');
        state.config=state.config||{};
        if(['material.open','material.close','material.toggle'].includes(act)){ const open=act==='material.open'||(act==='material.toggle'&&!state.config.materialOpen);
          const list=materials(ctxState(),cachedRoomMeta(ctxRoom()));
          if(open&&list.items.some(f=>f.released)&&a.materialRevision!==list.revision)return reply({isError:true,content:[{type:'text',text:JSON.stringify({error:'请核对最终发放范围并提交 materialRevision',materialRevision:list.revision,final:list.items.filter(f=>f.released).map(f=>f.name)})}]});
          if(open)distribution({open:true,revision:list.revision},mcpTeacher);
          else closeDistribution(mcpTeacher); }
        else if(['hw.open','hw.close','hw.toggle'].includes(act)){ setHomeworkOpen(act==='hw.open'?true:act==='hw.close'?false:!state.config.hwOpen); }
        else if(act==='screen.set'){
          let v=String(a.view||'data'); if(v==='report'||v==='stats')v='data'; if(v==='poll')v='data';
          if(['course','data','workshop'].indexOf(v)<0)return bad('view 只支持 course / data / workshop');
          if(v==='data'){ let t=String(a.tab||state.config.screenDataTab||'base'); if(a.view==='poll')t='poll'; if(['base','poll','groups','homework','quiz'].indexOf(t)<0)return bad('tab 只支持 base / poll / groups / homework / quiz'); state.config.screenDataTab=t; }
          state.config.screenView=v; save();
        }
        else if(act==='group.score')changeGroupScore(a.group,a.delta);
        else if(act==='roll.start'||act==='roll.stop'){
          state.roll=state.roll||{active:false,key:'',name:'',round:0,at:0};
          if(act==='roll.stop'){state.roll.active=false;save();}
          else{const keys=Object.keys(state.students||{});if(!keys.length)return bad('还没有学员，先让学员扫码进入');const k=keys[Math.floor(Math.random()*keys.length)];const st=state.students[k];state.roll={active:true,key:k,name:(st&&st.name)||'学员',round:(state.roll.round||0)+1,at:Date.now()};save();}
        }
        else if(act==='poll.start'||act==='poll.stop'){
          if(act==='poll.stop'){state.poll.active=false;save();}
          else{
            let q=String(a.question||'').trim(), opts=(a.options||[]).map(String).filter(Boolean);
            if(a.presetId){const p=(state.votePresets||[]).filter(function(x){return x.id===a.presetId})[0];if(!p)return bad('投票预置不存在：'+a.presetId);q=p.question;opts=(p.options||[]).slice();}
            if(!q||opts.length<2)return bad('poll.start 需要 presetId，或 question + 至少两个 options');
            beginPoll(q,opts);
          }
        }
        else if(act.indexOf('buzz.')===0){
          state.buzz=state.buzz||{enabled:false,running:false,winner:'',at:''};
          if(act==='buzz.enable'){state.buzz.enabled=true;state.buzz.running=false;state.buzz.winner='';state.buzz.winnerKey='';}
          else if(act==='buzz.disable'){state.buzz.enabled=false;state.buzz.running=false;}
          else if(act==='buzz.start'){state.buzz.enabled=true;state.buzz.running=true;state.buzz.winner='';state.buzz.winnerKey='';state.buzz.round=(state.buzz.round||0)+1;state.buzz.at=new Date().toLocaleString('zh-CN');}
          else if(act==='buzz.reset'){state.buzz.running=false;state.buzz.winner='';state.buzz.winnerKey='';}
          else return bad('buzz 动作不支持：'+act);
          save();
        }
        else if(act==='quiz.start'||act==='quiz.close'){
          state.quiz=state.quiz||{bank:{choice:[],judge:[],blank:[],short:[]},answers:{}};
          if(act==='quiz.close')closeExam();
          else{
            try{startExam(confirmedPlan(ctxState(),a,false));}catch(e){return bad(e.message);}
          }
        }
        else if(act.indexOf('timer.')===0){
          updateClock({action:act.slice(6),minutes:a.minutes,revision:a.timerRevision});
        }
        else if(['workshop.open','workshop.close','card.push','card.withdraw'].includes(act)){
          const action=act==='workshop.open'?'wait':act==='card.push'?'push':'withdraw';
          applyPatch(changeCard(ctxState(),action,String(a.cardId||a.id||'')));
        }
        else return bad('不支持的遥控器动作：'+act);
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,action:act,room:room,state:remoteView()})}]});
      }
      if(name==='room.state') return reply({content:[{type:'text',text:JSON.stringify(screenView())}]});
      if(name==='poll.start'){ beginPoll(a.question,a.options); return reply({content:[{type:'text',text:JSON.stringify({ok:true})}]}); }
      if(name==='poll.stop'){ state.poll.active=false; save(); return reply({content:[{type:'text',text:JSON.stringify({ok:true})}]}); }
      if(name==='buzz.start'){ state.buzz.enabled=true; state.buzz.running=true; state.buzz.winner='';state.buzz.winnerKey=''; state.buzz.round=(state.buzz.round||0)+1; save(); return reply({content:[{type:'text',text:JSON.stringify({ok:true,round:state.buzz.round})}]}); }
      if(name==='quiz.plan'){
        requireValid(['save','read'].includes(a.action||'read'),'请选择 read 或 save');
        if(a.action==='save')savePlan(a,mcpTeacher);
        const plan=planState(ctxState());
        const result={ok:true,plan,planRevision:plan?.revision||'',bank:Rules.counts(state.quiz?.bank),revision:Assessment.bankVersion(ctxState())};
        return reply({content:[{type:'text',text:JSON.stringify(result)}]});
      }
      if(name==='quiz.publish'){
        const result=startExam(confirmedPlan(ctxState(),a,false));
        return reply({content:[{type:'text',text:JSON.stringify(result)}]});
      }
      if(name==='score.adjust'){
        const perf=changeGroupScore(a.group,a.delta);
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,perf})}]});
      }
      if(name==='material.put'){
        const nm=String(a.name||'').trim(); if(!nm) return reply({isError:true,content:[{type:'text',text:'name 必填'}]});
        if(a.data_base64){
          const buf=Buffer.from(String(a.data_base64),'base64'); if(!buf.length) return reply({isError:true,content:[{type:'text',text:'data_base64 为空'}]});
          if(buf.length>10*1024*1024) return reply({isError:true,content:[{type:'text',text:'单文件超过 10MB'}]});
          const raw=String(a.filename||nm); const safe=raw.replace(/[^\w.\-\u4e00-\u9fa5]/g,'_');
          const stored=Date.now().toString(36)+'-'+safe; fs.writeFileSync(path.join(roomUploadDir(room),stored),buf);
          let meta={}; try{ meta=JSON.parse(fs.readFileSync(roomMetaFile(room),'utf8')); }catch(e){}
          meta.files=meta.files||[]; meta.files.push({name:nm,stored:stored,size:buf.length,source:'mcp',released:false,projectable:false,type:String(a.type||raw.split('.').pop()||''),at:new Date().toISOString()});
          writeMeta(meta);
          return reply({content:[{type:'text',text:JSON.stringify({ok:true,released:false,name:nm,stored:stored,url:'/api/room/file?name='+encodeURIComponent(stored)+'&room='+encodeURIComponent(ctxRoom()),size:buf.length})}]});
        }
        if(a.url){
          const uu=String(a.url); if(!/^https?:\/\//i.test(uu)) return reply({isError:true,content:[{type:'text',text:'url 必须是 http(s)'}]});
          state.materials=state.materials||[]; const id='m-'+Date.now().toString(36);
          state.materials.push({id:id,name:nm,url:uu,released:false,type:String(a.type||'link'),description:String(a.description||''),at:new Date().toISOString()});
          save(); return reply({content:[{type:'text',text:JSON.stringify({ok:true,id:id,name:nm,url:uu,released:false})}]});
        }
        return reply({isError:true,content:[{type:'text',text:'需要 data_base64 或 url'}]});
      }
      if(name==='card.put'){
        const theme=String(a.theme||'').trim(); if(!theme) return reply({isError:true,content:[{type:'text',text:'theme 必填'}]});
        state.cards=state.cards||[]; let id=String(a.id||''); let card=id?state.cards.filter(function(x){return x.id===id})[0]:null;
        if(!id){ id='c-'+Date.now().toString(36); card={id:id}; state.cards.push(card); }
        if(!card) return reply({isError:true,content:[{type:'text',text:'卡片不存在'}]});
        card.theme=theme; card.type=String(a.type||card.type||'行动卡'); card.content=String(a.content||''); card.attrs=String(a.attrs||'');
        save(); return reply({content:[{type:'text',text:JSON.stringify({ok:true,id:id})}]});
      }
      if(name==='votebank.put'){
        const list=Array.isArray(a.presets)?a.presets:[a];
        requireValid(list.length,'请先提供投票题目');
        const items=list.map(x=>({id:'v-'+crypto.randomUUID(),...preparePoll(x?.question,x?.options)}));
        const ids=items.map(x=>x.id);
        state.votePresets=a.mode==='replace'?items:[...(state.votePresets||[]),...items];
        save(); return reply({content:[{type:'text',text:JSON.stringify({ok:true,ids:ids,count:state.votePresets.length})}]});
      }
      if(name==='rubric.put'){
        const task=String(a.task||'').trim(); const items=Array.isArray(a.items)?a.items:[]; if(!task||!items.length) return reply({isError:true,content:[{type:'text',text:'task 与 items 必填'}]});
        requireValid(taskAllowed(task),'未找到这份作业，请先用 homework.list 核对编号');
        const issue=Rules.taskIssue({title:task,requirements:[],rubric:items});
        if(issue)return reply({isError:true,content:[{type:'text',text:issue}]});
        const tasks=Rules.taskList(ctxState()).map(t=>t.id===task?{...t,rubric:items}:t);
        const updated=saveTaskPlan({tasks})[tasks.findIndex(t=>t.id===task)];
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,task:updated.id,count:items.length})}]});
      }
      if(name==='report.export'){
        const summary=reportSummary(ctxState(),a.scope),view=screenView(a.scope);
        const result={room:ctxRoom(),...summary,quiz:view.quiz?{...view.quiz,top:[]}:null,poll:view.poll};
        if(a.details===true){
          result.kind='details';result.quiz=view.quiz;
          result.people=Array.from(totals(a.scope).members,([key,x])=>({name:state.students[key].name,group:state.students[key].group,...x}));
        }
        return reply({content:[{type:'text',text:JSON.stringify(result)}]});
      }
      if(name==='screen.url'){ return reply({content:[{type:'text',text:JSON.stringify({url:'/screen?room='+room})}]}); }
      if(name==='homework.list'){
        const tasks=mcpTasks();
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,count:tasks.length,usingDefaults:!state.tasks?.length&&!!tasks.length,tasks})}]});
      }
      if(name==='homework.add'||name==='homework.update'||name==='homework.delete'){
        const adding=name==='homework.add',removing=name==='homework.delete';
        // The first explicit program supersedes the built-in sample set, preserving linked work.
        const tasks=adding&&!state.tasks?.length?[]:mcpTasks();
        const idx=adding?tasks.length:mcpTaskIndex(tasks,a.id);
        requireValid(idx>=0,'找不到作业，请先核对 homework.list 中的编号');
        if(removing)tasks.splice(idx,1);
        else{
          const task=tasks[idx]||{requirements:[]};
          for(const k of ['title','deliverable','acceptance','scenario'])if(a[k]!==undefined)task[k]=Rules.text(a[k]);
          if(a.requirements!==undefined)task.requirements=mcpTaskReq(a.requirements);
          if(a.rubric!==undefined)task.rubric=a.rubric;
          tasks[idx]=task;
        }
        const list=saveTaskPlan({tasks}).map(mcpTaskView);
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,count:list.length,...(removing?{tasks:list}:{task:list[idx]})})}]});
      }
      if(name==='homework.download'){
        const task=String(a.task||'').trim(), student=String(a.student||'').trim();
        const scope=scopeOf(a.scope);
        const {count,skipped}=homeworkPack(state,submissionDir,task,student,scope);
        if(!count) return reply({isError:true,content:[{type:'text',text:'当前场次没有可下载的作业文件'+(task?'（任务 '+task+'）':'')}]});
        const exp=Math.floor(Date.now()/1000)+900;
        const sig=hwZipSig(room,exp,task,student,scope);
        const qs='room='+encodeURIComponent(room)+'&exp='+exp+'&scope='+scope+'&sig='+encodeURIComponent(sig)+(task?'&task='+encodeURIComponent(task):'')+(student?'&student='+encodeURIComponent(student):'');
        const url=String(mcpBase||'').replace(/\/$/,'')+'/api/admin/homework/zip?'+qs;
        return reply({content:[{type:'text',text:JSON.stringify({ok:true,count,skipped,url,filename:'YSCOT-Homework-'+room+(task?('-'+task):'')+'.zip',expiresAt:new Date(exp*1000).toISOString()})}]});
      }
      return reply({isError:true,content:[{type:'text',text:'unknown tool '+name}]});
    }catch(e){ return reply({isError:true,content:[{type:'text',text:String(e.message||e)}]}); }
  }
  return {jsonrpc:'2.0',id,error:{code:-32601,message:'method not found'}};
}
async function dingCorpUser(unionId){
  if(!(DING_ID&&DING_SECRET&&unionId)) return null;
  try{
    const tr=await fetch('https://oapi.dingtalk.com/gettoken?appkey='+encodeURIComponent(DING_ID)+'&appsecret='+encodeURIComponent(DING_SECRET));
    const tj=await tr.json(); if(!tj.access_token) return {ok:false,reason:'token',error:'gettoken 失败'};
    const u1=await fetch('https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({unionid:unionId})});
    const j1=await u1.json(); const userid=j1.result&&j1.result.userid;
    if(!userid) return {ok:false,reason:'no_permission_or_not_in_org',error:j1.errmsg||('errmsg unavailable, errcode '+(j1.errcode==null?'?':j1.errcode))};
    const u2=await fetch('https://oapi.dingtalk.com/topapi/v2/user/get?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userid:userid})});
    const j2=await u2.json(); const r2=j2.result||{};
    return {ok:true,userid:userid,name:r2.name||'',avatar:r2.avatar||'',title:r2.title||'',mobile:r2.mobile||'',dept:(r2.dept_id_list||[]).join('/')};
  }catch(e){ return {ok:false,reason:String(e.message||e)}; }
}
async function dingDeptNames(ids){
  if(!(ids&&ids.length)) return '';
  try{
    const tr=await fetch('https://oapi.dingtalk.com/gettoken?appkey='+encodeURIComponent(DING_ID)+'&appsecret='+encodeURIComponent(DING_SECRET));
    const tj=await tr.json(); if(!tj.access_token) return '';
    const out=[];
    for(const id of ids.slice(0,6)){
      const d=await fetch('https://oapi.dingtalk.com/topapi/v2/department/get?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dept_id:Number(id)})});
      const j=await d.json(); if(j.result&&j.result.name) out.push(j.result.name);
    }
    return out.join(' / ');
  }catch(e){ return ''; }
}
async function genText(prompt,maxTokens,model){
  const r=await modelChat([{role:'user',content:prompt}],maxTokens,false,model);
  return r.ok ? {text:String(r.content)} : {err:r.error};
}
function cleanText(t){ return String(t||'').replace(/```[a-zA-Z]*\n?/g,'').replace(/^\s*markdown\s*$/gim,'').trim(); }
function parsePromoText(t){
  const o={headline:'',subline:'',intro:'',modules:[],outcomes:[],schedule:[],cta:''};
  String(t||'').split(/\r?\n/).forEach(function(l){
    let s=l.trim(); if(!s)return;
    let m=s.match(/^(标题|副标题|介绍|模块|收益|安排|行动)[:：]\s*(.+)$/);
    if(m){
      const k=m[1], v=m[2];
      if(k==='标题')o.headline=v;
      else if(k==='副标题')o.subline=v;
      else if(k==='介绍')o.intro=v;
      else if(k==='模块')o.modules.push({title:v,points:[]});
      else if(k==='收益')o.outcomes.push(v);
      else if(k==='安排'){const a=v.split('|');o.schedule.push({time:a[0]||'',text:a[1]||a[0]||''});}
      else if(k==='行动')o.cta=v;
      return;
    }
    if(/^[-*]\s+/.test(s)&&o.modules.length){ o.modules[o.modules.length-1].points.push(s.replace(/^[-*]\s+/,'')); }
  });
  if(!o.headline)o.headline='课程';
  return o;
}
const sectionTypes=['course','promo','quiz','materials','homework'];
function packageRevision(dir,type){
  requireValid(sectionTypes.includes(type),'请选择课程包栏目');
  const file=path.join(dir,type+'.json');
  const revision=fs.existsSync(file)?Assessment.version(fs.readFileSync(file,'utf8')):'initial';
  if(type!=='course')return revision;
  const html=path.join(dir,'index.html');
  return Assessment.version([revision,fs.existsSync(html)?fs.readFileSync(html,'utf8'):'']);
}
function catalogSource(pkg,type){
  requireValid(/^pkg-[a-z0-9]+$/.test(pkg),'请先选择课程包');
  requireValid(['homework','quiz','materials','course'].includes(type),'请选择作业、题库、素材或课件');
  const dir=path.join(PACKAGES_DIR,pkg);
  requireValid(fs.existsSync(dir),'该课程包已移出备课库',404);
  requireValid(ctxRoom()===DEFAULT_ROOM||fs.existsSync(roomMetaFile(ctxRoom())),'请先补全场次资料',404);
  const read=(name,defaultValue)=>{
    const file=path.join(dir,name+'.json');
    if(!fs.existsSync(file))return defaultValue;
    try{return JSON.parse(fs.readFileSync(file,'utf8'));}
    catch{requireValid(false,'课程包文件无法读取，请先核对原件');}
  };
  const title=read('meta',{}).title||pkg,sourceRevision=packageRevision(dir,type);
  function asset(key,label,ext,body){
    const name=String(label).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)+'.'+ext;
    return {sourceKey:key,name,ext,body,size:body.length,digest:crypto.createHash('sha256').update(body).digest('hex')};
  }
  let items;
  if(type==='homework')items=Catalog.packageWorks(read(type,[]));
  if(type==='quiz')items=Rules.rows(Catalog.packageQuestions(read(type,{})));
  if(type==='materials')items=Catalog.packageMaterials(read(type,[])).map(m=>asset(m.sourceKey,m.title,'md',
    Buffer.from(m.content?'# '+m.title+'\n\n'+m.content:'')));
  if(type==='course'){
    const source=path.join(dir,'index.html');
    requireValid(fs.existsSync(source),'课程页原件未找到',404);
    items=[asset('course-page',read(type,{})?.title||title,'html',fs.readFileSync(source))];
  }
  return {pkg,type,title,sourceRevision,items};
}
// Install immutable copies first. Neither the student list nor the projector
// sees a file until the room metadata has been replaced atomically.
function commitAssets(result,meta){
  const rollback=[];
  try{
    for(const copy of result.copies||[]){
      const file=path.join(roomUploadDir(ctxRoom()),copy.file.stored);
      if(copy.from)fs.copyFileSync(copy.from,file,fs.constants.COPYFILE_EXCL);
      else fs.writeFileSync(file,copy.body,{flag:'wx',mode:0o600});
      rollback.push(file);
    }
    const changed=result.meta&&result.meta!==meta;
    if(changed)writeMeta(result.meta);
    try{if(result.patch&&Object.keys(result.patch).length)applyPatch(result.patch);}
    catch(error){if(changed)writeMeta(meta);throw error;}
  }catch(error){
    for(const file of rollback)try{fs.unlinkSync(file);}catch{}
    throw error;
  }
}
function assetLibrary(teacher){
  const sources=listRooms(teacher).filter(r=>r.role==='manager'&&!r.readError).map(r=>({
    code:r.code,title:r.title,meta:cachedRoomMeta(r.code),directory:path.join(roomDir(r.code),'uploads'),
    st:r.code===ctxRoom()?ctxState():roomCache[r.code]||loadRoom(r.code)
  }));
  return Assets.library(sources,ctxRoom());
}
function applyAssetEdit(teacher,b){
  requireValid(!state.closure,'本场已结束，请先重新开启',409);
  const meta=cachedRoomMeta(ctxRoom()),lib=assetLibrary(teacher);
  const method=b.action==='reference'?Assets.importReferences:Assets.editReference;
  const result=method(ctxRoom(),ctxState(),meta,lib,b);
  commitAssets(result,meta);
  return {ok:true,room:ctxRoom(),files:cachedRoomMeta(ctxRoom()).files||[]};
}
function applySection(type,b){
  requireValid(!state.closure,'本场已结束，请先重新开启',409);
  const source=catalogSource(b.pkg,type),meta=cachedRoomMeta(ctxRoom());
  const result=Catalog.actions(ctxState(),meta,source,b);
  if(result.writes){
    const entry={pkg:source.pkg,type,revision:source.sourceRevision,at:new Date().toISOString(),mode:b.mode,
      selected:result.applied,writes:result.writes};
    result.meta={...result.meta||meta,packageId:b.pkg,
      applications:[...(meta.applications||[]),entry]};
    commitAssets(result,meta);
  }
  return {ok:true,room:ctxRoom(),writes:result.writes,count:result.applied.length,
    counts:type==='quiz'?Rules.counts(ctxState().quiz?.bank):undefined};
}
// Store short-lived previews separately from the package library. A retry
// after a dropped save response returns the original receipt for this preview.
const previews=new Map();
function newPreview(req,draft){
  const previewId=crypto.randomUUID(),expires=Date.now()+20*60000;
  const owner=operator(getTeacher(req)).id,room=ctxRoom();
  const modelRevision=publicModel().revision;
  const {course,fallback,errors,quiz,materials,homework,title,model,series,promo}=draft;
  const counts={quiz:Rules.counts(quiz),homework:homework.length,materials:materials.length};
  while(previews.size>=64)previews.delete(previews.keys().next().value);
  previews.set(previewId,{owner,room,expires,modelRevision,draft,counts});
  setTimeout(()=>previews.delete(previewId),20*60000).unref();
  return {ok:true,previewId,expires,title,series,course,fallback,errors,counts,model,
    promo:promo?.headline,examples:Rules.rows(quiz).slice(0,3).map(q=>q.q),
    work:homework.map(x=>({title:x.title,pts:x.pts,rubric:x.rubric,needsConfirmation:x.needsConfirmation}))};
}
function finishPreview(req,b){
  const job=previews.get(b.previewId);
  requireValid(job&&job.room===ctxRoom()&&job.owner===operator(getTeacher(req)).id&&job.expires>Date.now(),
    '预览已失效，请核对场次并重新生成',409);
  if(job.receipt)return job.receipt;
  if(b.action==='discard'){previews.delete(b.previewId);return {ok:true};}
  requireValid(b.action==='save','请确认保存或放弃本次预览');
  checkVersion(publicModel().revision,job.modelRevision,true);
  const {series,title,course,promo,quiz,materials,homework,fallback,model,errors}=job.draft;
  requireValid(!fallback||b.useOriginal===true,'未得到合格大纲，需明确确认采用原文排版');
  fs.mkdirSync(PACKAGES_DIR,{recursive:true});
  const id='pkg-'+crypto.randomUUID().replaceAll('-',''),dir=path.join(PACKAGES_DIR,'.draft-'+id);
  fs.mkdirSync(dir);
  const json=(name,obj)=>fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(obj,null,2));
  json('course',course);
  fs.writeFileSync(path.join(dir,'index.html'),renderCoursePackage({title:course.title,subtitle:promo?.subline||'',date:''},course));
  if(series){
    fs.mkdirSync(path.join(dir,'materials'));
    if(promo){
      json('promo',promo);fs.writeFileSync(path.join(dir,'promo.html'),renderPromo({title},promo));
    }
    json('quiz',quiz);json('homework',homework);json('materials',materials);
    materials.forEach((m,i)=>{
      const name=String(i+1).padStart(2,'0')+'-'+m.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')+'.md';
      fs.writeFileSync(path.join(dir,'materials',name),'# '+m.title+'\n\n'+m.content);
    });
  }
  const origin=fallback?'original':'outline';
  json('meta',{id,title,createdAt:new Date().toISOString(),origin,errors,model,...job.counts});
  fs.renameSync(dir,path.join(PACKAGES_DIR,id));
  const url='/pkg/'+id+'/index.html';
  const urls={course:url,...(promo?{promo:'/pkg/'+id+'/promo.html'}:{}),quiz:'/pkg/'+id+'/quiz.json',homework:'/pkg/'+id+'/homework.json'};
  job.receipt={ok:true,id,title,model,origin,url,urls,counts:job.counts,errors};
  delete job.draft;
  return job.receipt;
}
function renderPromo(meta,p){
  const esc=function(x){return String(x==null?'':x).replace(/[&<>"]/g,function(c){return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]})};
  const m=meta||{}, d=p||{};
  const mods=(d.modules||[]).map(function(x){return '<div class="mod"><b>'+esc(x.title)+'</b><ul>'+(x.points||[]).map(function(y){return '<li>'+esc(y)+'</li>'}).join('')+'</ul></div>'}).join('');
  const outs=(d.outcomes||[]).map(function(x){return '<li>'+esc(x)+'</li>'}).join('');
  const sch=(d.schedule||[]).map(function(x){return '<div class="row"><span>'+esc(x.time)+'</span><span>'+esc(x.text)+'</span></div>'}).join('');
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(m.title||d.headline||'课程')+'</title>'
  +'<style>:root{--bg:#081813;--text:#F4EFE2;--muted:#9DB3A6;--amber:#D98A2B;--jade:#2F8F73}*{box-sizing:border-box;margin:0;padding:0}body{background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}'
  +'.wrap{max-width:980px;margin:0 auto;padding:64px 24px}h1{font-size:48px;line-height:1.2;margin-bottom:14px}.sub{font-size:20px;color:#F6E4C6;margin-bottom:24px}.intro{font-size:16px;line-height:1.9;color:#DDE6DE;max-width:720px}'
  +'.k{font-size:12px;letter-spacing:.18em;color:var(--muted);margin:42px 0 14px}.mods{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}.mod{border:1px solid rgba(244,239,226,.13);border-radius:14px;padding:16px;background:rgba(255,255,255,.03)}'
  +'.mod ul{margin:8px 0 0 18px;color:#CFDCD2;line-height:1.8;font-size:14px}ul.clean{list-style:none;line-height:2}.row{display:flex;justify-content:space-between;border-bottom:1px solid rgba(244,239,226,.12);padding:9px 0;font-size:15px}.cta{display:inline-block;margin-top:34px;background:var(--amber);color:#20150A;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none}</style></head><body><div class="wrap">'
  +'<h1>'+esc(d.headline||m.title||'课程')+'</h1><div class="sub">'+esc(d.subline||m.subtitle||'')+'</div><p class="intro">'+esc(d.intro||'')+'</p>'
  +'<div class="k">课程模块</div><div class="mods">'+mods+'</div>'
  +'<div class="k">你会得到</div><ul class="clean">'+outs+'</ul>'
  +'<div class="k">时间安排</div>'+sch
  +'<a class="cta" href="#">'+esc(d.cta||'报名/咨询')+'</a></div></body></html>';
}
function roomDir(code){ return code===DEFAULT_ROOM ? path.join(DATA_DIR,'room0') : path.join(ROOMS_DIR,code); }
function renderQuests(tasks){
  return (tasks||[]).map(function(t,i){
    return '<div class="qcard"><b>'+(i+1)+'. '+String(t.title||'作业').replace(/[<>&]/g,'')+'</b>'
      +(t.scenario?('<p>'+String(t.scenario).replace(/[<>&]/g,'')+'</p>'):'')
      +((t.requirements||[]).length?('<ul>'+t.requirements.map(function(x){return '<li>'+String(x).replace(/[<>&]/g,'')+'</li>'}).join('')+'</ul>'):'')
      +(t.deliverable?('<div class="m">交付：'+String(t.deliverable).replace(/[<>&]/g,'')+'</div>'):'')
      +(t.acceptance?('<div class="m">验收：'+String(t.acceptance).replace(/[<>&]/g,'')+'</div>'):'')
      +'</div>';
  }).join('');
}
function xmlText(xml){
  return String(xml||'').replace(/<w:p[ >]/g,'\n<w:p ').replace(/<a:p[ >]/g,'\n<a:p ')
    .replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\n{2,}/g,'\n').trim();
}
function zipRead(buf){
  const entries=[]; let eocd=-1;
  for(let i=buf.length-22;i>=0;i--){ if(buf.readUInt32LE(i)===0x06054b50){ eocd=i; break; } }
  if(eocd<0) throw new Error('不是有效的 zip/docx');
  const n=buf.readUInt16LE(eocd+10); let off=buf.readUInt32LE(eocd+16);
  for(let k=0;k<n;k++){
    if(buf.readUInt32LE(off)!==0x02014b50) break;
    const nameLen=buf.readUInt16LE(off+28), extra=buf.readUInt16LE(off+30), cmt=buf.readUInt16LE(off+32);
    const method=buf.readUInt16LE(off+10), csize=buf.readUInt32LE(off+20), usize=buf.readUInt32LE(off+24);
    const lho=buf.readUInt32LE(off+42), name=buf.toString('utf8',off+46,off+46+nameLen);
    entries.push({name,method,csize,usize,lho});
    off+=46+nameLen+extra+cmt;
  }
  return entries;
}
// Read entries in memory only. Excerpts never unpack archives onto the classroom disk.
function zipEntry(buf,entry,limit=16*1024*1024){
  if(entry.usize>limit)throw Error('文件较大，请下载后人工核对');
  const lho=entry.lho; const nameLen=buf.readUInt16LE(lho+26), extra=buf.readUInt16LE(lho+28);
  const start=lho+30+nameLen+extra; const data=buf.slice(start,start+entry.csize);
  if(entry.method===0&&data.length===entry.usize)return data;
  if(entry.method===8){
    const decoded=zlib.inflateRawSync(data,{maxOutputLength:limit});
    if(decoded.length===entry.usize)return decoded;
  }
  throw new Error('不支持的压缩方式');
}
function extractParts(buf,parts,format){
  const limit=24*1024*1024;
  if(parts.length>500||parts.reduce((n,x)=>n+x.usize,0)>limit)throw Error('文档过大，请下载后人工核对');
  const output=[];
  let length=0;
  for(const [i,x] of parts.entries()){
    const part=format(x,i);
    output.push(part);length+=part.length;
    if(length>200000)break;
  }
  return output.join('\n');
}
function extractText(filename,buf){
  const ext=String(filename||'').toLowerCase().split('.').pop();
  if(ext==='md'||ext==='txt') return buf.toString('utf8');
  if(ext==='html'||ext==='htm') return buf.toString('utf8').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/\s{2,}/g,' ').trim();
  if(ext==='docx'){ const e=zipRead(buf); const d=e.filter(function(x){return x.name==='word/document.xml'})[0]; if(!d)throw new Error('docx 缺少正文'); return xmlText(zipEntry(buf,d).toString('utf8')); }
  if(ext==='pptx'){ const e=zipRead(buf); const slides=e.filter(function(x){return /^ppt\/slides\/slide\d+\.xml$/.test(x.name)}).sort(function(a,b){return a.name.localeCompare(b.name,undefined,{numeric:true})}); if(!slides.length)throw new Error('pptx 缺少页面'); return extractParts(buf,slides,(s,i)=>'第 '+(i+1)+' 页\n'+xmlText(zipEntry(buf,s).toString('utf8'))); }
  if(ext==='pdf'){ const r=spawnSync('pdftotext',['-','-'],{input:buf,timeout:6000,maxBuffer:2*1024*1024}); if(r.error||r.status!==0) throw new Error('未能读取 PDF 文字，请核对原件或手动粘贴正文'); return String(r.stdout||'').trim(); }
  if(ext==='xlsx'){
    const e=zipRead(buf);
    const parts=e.filter(function(x){return x.name==='xl/sharedStrings.xml'||/^xl\/worksheets\/sheet\d+\.xml$/.test(x.name)}).sort(function(a,b){return a.name.localeCompare(b.name,undefined,{numeric:true})});
    if(!parts.length) throw new Error('xlsx 缺少工作表');
    return extractParts(buf,parts,x=>xmlText(zipEntry(buf,x).toString('utf8'))).trim();
  }
  return buf.toString('utf8');
}
function homeworkExcerpt({key,revision,index}){
  const sub=state.submissions[key];
  requireValid(sub,'未找到作业',404);
  checkVersion(revision,Assessment.submissionVersion(ctxState(),key),true);
  const file=Number.isInteger(index)&&sub.files?.[index];
  requireValid(file?.path&&path.basename(file.path)===file.path,'未找到这个附件',404);
  const target=path.join(submissionDir(sub,key.split('||')[0]),file.path);
  const stat=fs.statSync(target,{throwIfNoEntry:false});
  requireValid(stat?.isFile(),'原件不可用，请核对历史记录',404);
  requireValid(stat.size<=25*1024*1024,'文件过大，请核对原件后粘贴摘录');
  const ext=path.extname(file.name||'').toLowerCase();
  requireValid(/^\.(txt|md|html?|docx|pptx|pdf|xlsx|json|zip)$/.test(ext),'请查看原件并手动摘录可用文字');
  const buf=fs.readFileSync(target);
  let value='',skipped=0,read=0;
  try{
    if(ext==='.zip'){
      const entries=zipRead(buf).filter(x=>!x.name.endsWith('/'));
      for(const entry of entries){
        if(read>=12||value.length>=20000||entry.usize>256*1024||!/\.(md|txt|html?)$/i.test(entry.name)){
          skipped++;continue;
        }
        try{
          const part=extractText(entry.name,zipEntry(buf,entry,256*1024)).trim();
          if(!part){skipped++;continue;}
          value+=(read?'\n\n':'')+'【文档 '+(++read)+'】\n'+part;
        }catch{skipped++;}
      }
    }else{
      value=(ext==='.json'?buf.toString('utf8'):extractText(file.name,buf)).trim();
      read=1;
    }
  }catch{throw Object.assign(Error('无法读取此附件。请查看原件并手动摘录。'),{status:422});}
  requireValid(value,'没有提取到文字。请核对原件并手动摘录。',422);
  return {ok:true,text:value.slice(0,20000),read,skipped,partial:value.length>20000||skipped>0};
}
function renderQuestsPage(tasks){ return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{background:#081813;color:#F4EFE2;font-family:-apple-system,"PingFang SC",sans-serif;padding:16px}.qcard{border:1px solid rgba(244,239,226,.13);border-radius:12px;padding:14px;margin-bottom:10px}.qcard b{color:#F6E4C6}.qcard p,.qcard li{font-size:14px;color:#DDE6DE;line-height:1.7}.qcard ul{margin:6px 0 0 18px}.m{font-size:12px;color:#9DB3A6;margin-top:6px}</style></head><body>'+renderQuests(tasks)+'</body></html>'; }
function ensureRoomAssets(code){ const d=path.join(roomDir(code),'assets'); fs.mkdirSync(d,{recursive:true}); return d; }
function mdToHtml(md){
  const esc=function(x){return String(x).replace(/[&<>]/g,function(c){return ({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]})};
  const lines=String(md||'').split(/\r?\n/); let out=[]; let inList=false;
  lines.forEach(function(line){
    let s=line;
    if(/^\s*[-*]\s+/.test(s)){ if(!inList){out.push('<ul>');inList=true;} out.push('<li>'+esc(s.replace(/^\s*[-*]\s+/,''))+'</li>'); return; }
    if(inList){ out.push('</ul>'); inList=false; }
    const h=s.match(/^(#{1,3})\s+(.*)$/);
    if(h){ out.push('<h'+h[1].length+'>'+esc(h[2])+'</h'+h[1].length+'>'); return; }
    if(!s.trim()){ out.push(''); return; }
    out.push('<p>'+esc(s).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>')+'</p>');
  });
  if(inList) out.push('</ul>');
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>课程大纲</title><style>body{background:#081813;color:#F4EFE2;font-family:-apple-system,"PingFang SC",sans-serif;max-width:860px;margin:0 auto;padding:40px 24px;line-height:1.9}h1,h2,h3{color:#F6E4C6;margin:1.2em 0 .5em}p,li{color:#DDE6DE}</style></head><body>'+out.join('\n')+'</body></html>';
}
function roomUploadDir(code){ const d=path.join(roomDir(code),'uploads'); fs.mkdirSync(d,{recursive:true}); return d; }
function savePackage(title, html){
  fs.mkdirSync(PACKAGES_DIR,{recursive:true});
  const id='pkg-'+Date.now().toString(36);
  const dir=path.join(PACKAGES_DIR,id);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(dir,'meta.json'), JSON.stringify({id,title,createdAt:new Date().toISOString()},null,1));
  return id;
}
function listPackages(){
  if(!fs.existsSync(PACKAGES_DIR)) return [];
  return fs.readdirSync(PACKAGES_DIR).filter(d=>/^pkg-[a-z0-9]+$/.test(d)).map(function(d){
    let m={}; try{ m=JSON.parse(fs.readFileSync(path.join(PACKAGES_DIR,d,'meta.json'),'utf8')); }catch(e){}
    return {id:d,title:m.title||d,createdAt:m.createdAt||'',url:'/pkg/'+d+'/index.html'};
  }).sort(function(a,b){return String(b.createdAt).localeCompare(String(a.createdAt))});
}
function screenView(scope){
  const poll=state.poll||{};
  const results={};
  if(poll.options) poll.options.forEach((o,i)=>{results[i]=0});
  Object.values(poll.votes||{}).forEach(v=>{ if(results[v]!==undefined) results[v]++ });
  const quiz=maskedQuiz(state.quiz||{});
  const paper=quiz.paper;
  const cfg=state.config||{};
  let _meta=cachedRoomMeta(ctxRoom());
  const {groups,members,work}=totals(scope,true);
  const _students=Array.from(members,([key,m])=>{
    const st=state.students[key];
    return {name:st.name,group:st.group||'',votes:st.votes||0,buzzes:st.buzzes||0,
      hwScore:m.hwScore,quizPending:m.quizPending,quizScore:m.quizScore,individualScore:m.individualScore};
  });
  const _indivTop=_students.filter(s=>!s.quizPending).sort(function(a,b){return b.individualScore-a.individualScore||b.buzzes-a.buzzes}).slice(0,12);
  const _quizTop=Object.keys(quiz.answers||{}).filter(k=>!quiz.answers[k].pending).map(function(k){const a=quiz.answers[k]||{};const st=state.students[k]||{};return {name:st.name||k,tail:st.tail||'',score:a.score||0,total:a.total||0};}).sort(function(a,b){return b.score-a.score});
  const _quizVals=Object.values(quiz.answers||{}).filter(a=>!a.pending);
  return {ok:true,room:ctxRoom(),title:_meta.title||('课堂 '+ctxRoom()),at:Date.now(),groupsEnabled:groupsOn(),reviewEnabled:reviewOn(),hwCount:hwCountOn(),screenView:(cfg.screenView)||'data',screenDataTab:(function(){var t=String(cfg.screenDataTab||'base');return ['base','poll','groups','homework','quiz'].indexOf(t)>=0?t:'base'})(),slide:cfg.slide||0,courseFile:cfg.courseFile||'',courseRevision:cfg.courseRevision||0,packageId:_meta.packageId||'',materialOpen:!!cfg.materialOpen,hwOpen:!!cfg.hwOpen,workshopOpen:!!cfg.workshopOpen,
    meta:{title:_meta.title||('课堂 '+ctxRoom()),date:_meta.date||'',city:_meta.city||'',province:_meta.province||'',project:_meta.project||''},
    groups,
    students:_students.length,individualTop:_indivTop,
    files:(_meta.files||[]).filter(onProjector).map(function(f){return {name:f.name,url:'/api/room/file?name='+encodeURIComponent(f.stored)+'&room='+encodeURIComponent(ctxRoom())}}),
    timer:Clock.state(state.timer),
    poll:{active:!!poll.active,question:poll.question||'',options:poll.options||[],results,count:Object.keys(poll.votes||{}).length},
    buzz:{enabled:!!(state.buzz&&state.buzz.enabled),running:!!(state.buzz&&state.buzz.running),winner:(state.buzz&&state.buzz.winner)||'',winnerKey:(state.buzz&&state.buzz.winnerKey)||'',round:(state.buzz&&state.buzz.round)||0},
    quiz:paper?{active:!!paper.active,published:paper.published!==false,count:paper.questions.length,points:Rules.sum(paper.questions.map(q=>q.score)),answered:Object.keys(quiz.answers||{}).length,graded:_quizVals.length,pending:Object.keys(quiz.answers||{}).length-_quizVals.length,avg:Rules.mean(Rules.sum(_quizVals.map(a=>a.score)),_quizVals.length),top:_quizTop,groups:quizGroupStats({...ctxState(),quiz})}:null,
    homework:work,
    activeCard:activeCard(ctxState())?.id||'',activeCardData:activeCard(ctxState())
  };
}
function sendFileStream(req,res,filePath,displayName,contentType,attachment){
  let stat; try{ stat=fs.statSync(filePath); }catch(e){ return send(res,404,'not found','text/plain'); }
  const size=stat.size; const name=String(displayName||path.basename(filePath)||'file');
  let start=0,end=size>0?size-1:0,status=200;
  const range=String(req.headers.range||'');
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if(m){
      if(!m[1]&&m[2]){ const n=Number(m[2]); start=Math.max(0,size-n); end=size-1; }
      else{ start=Number(m[1]||0); if(m[2])end=Math.min(size-1,Number(m[2])); }
      if(start<0||start>=size||start>end){ res.writeHead(416,{'Content-Range':'bytes */'+size,'Accept-Ranges':'bytes'}); return res.end(); }
      status=206;
    }
  }
  const len=size>0?(end-start+1):0;
  const hdr={'Content-Type':contentType||'application/octet-stream','Content-Length':len,'Accept-Ranges':'bytes','Content-Disposition':(attachment?'attachment':'inline')+'; filename*=UTF-8\'\''+encodeURIComponent(name),'Cache-Control':'no-store'};
  if(status===206)hdr['Content-Range']='bytes '+start+'-'+end+'/'+size;
  if(/^text\/html/i.test(hdr['Content-Type'])&&!attachment)hdr['Content-Security-Policy']='sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock';
  res.writeHead(status,hdr);
  if(req.method==='HEAD'||len===0)return res.end();
  const stream=fs.createReadStream(filePath,{start:start,end:end});
  stream.on('error',function(){ try{res.destroy()}catch(e){} });
  return stream.pipe(res);
}
function send(res,code,obj,type='application/json; charset=utf-8',extra){ const raw=Buffer.isBuffer(obj)||typeof obj==='string'?obj:JSON.stringify(obj); const body=Buffer.isBuffer(raw)?raw:Buffer.from(String(raw)); const _h={'Content-Type':type,'Content-Length':body.length,'Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization, X-MCP-Token','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}; if(typeof extra==='string'&&extra)_h['Content-Disposition']=extra; else if(extra&&typeof extra==='object')Object.assign(_h,extra); res.writeHead(code,_h); res.end(body); }
function readRaw(req, limit){
  return new Promise((resolve,reject)=>{ const chunks=[]; let n=0; const max=limit||8*1024*1024;
    req.on('data',c=>{ n+=c.length; if(n>max){ reject(new Error('too large')); req.destroy(); return; } chunks.push(c); });
    req.on('end',()=>resolve(Buffer.concat(chunks))); req.on('error',reject); });
}
function readBody(req,max){ req.setEncoding('utf8'); const limit=Number(max)||2e6; return new Promise((resolve,reject)=>{ let d=''; req.on('data',c=>{d+=c; if(d.length>limit){reject(new Error('too large'));req.destroy()}}); req.on('end',()=>{ try{resolve(d?JSON.parse(d):{})}catch(e){reject(Object.assign(Error('无法解析提交内容，请重新检查'),{status:400}))} }); req.on('error',reject); }); }
const MIME={'.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json; charset=utf-8','.csv':'text/csv; charset=utf-8','.mp4':'video/mp4','.webm':'video/webm','.jpg':'image/jpeg'};
const MAP=_IS_KIT
  ? {'/':'promo.html','/promo':'promo.html','/hw-setup':'hw-setup.html','/live':'live.html','/live.html':'live.html','/course':'course/course.html','/course.html':'course/course.html','/grader':'course/grader.html','/grader.html':'course/grader.html','/admin':'course/admin.html','/admin.html':'course/admin.html','/ops':'course/admin.html','/join':'live.html','/screen':'screen.html','/course-screen':'course-screen.html','/remote':'remote.html','/login':'login.html','/shell':'course-shell.html','/teachers':'teachers.html','/packages':'packages.html','/report':'report.html','/package-edit':'package-edit.html','/room':'room.html','/home':'home.html','/room-setup':'room-setup.html','/demo':'demo.html','/architecture':'architecture.html','/scene':'scene.html','/flow':'flow.html'}
  : {'/':'宣传页/课程大纲-宣传版.html','/promo':'宣传页/课程大纲-宣传版.html','/hw-setup':'hw-setup.html','/live':'宣传页/live.html','/live.html':'宣传页/live.html','/course':'课件/course.html','/course.html':'课件/course.html','/grader':'课件/grader.html','/grader.html':'课件/grader.html','/admin':'课件/admin.html','/admin.html':'课件/admin.html','/ops':'课件/admin.html','/join':'宣传页/live.html','/screen':'screen.html','/remote':'remote.html','/login':'login.html','/shell':'course-shell.html','/teachers':'teachers.html','/packages':'packages.html','/report':'report.html','/package-edit':'package-edit.html','/room':'room.html','/home':'home.html','/room-setup':'room-setup.html','/demo':'demo.html','/architecture':'architecture.html','/scene':'scene.html','/flow':'flow.html'};
function serveStatic(res,pathname){
  let rel=MAP[pathname] || decodeURIComponent(pathname).replace(/^\/+/,'');
  const abs=path.resolve(ROOT,rel);
  const relPath=path.relative(ROOT,abs);
  if(relPath.startsWith('..')||path.isAbsolute(relPath)||relPath.split(path.sep)[0].toLowerCase()==='data'||path.extname(abs)==='.mjs')
    return send(res,404,'not found','text/plain');
  fs.readFile(abs,(err,buf)=>{ if(err) return send(res,404,'not found','text/plain; charset=utf-8'); send(res,200,buf,MIME[path.extname(abs).toLowerCase()]||'application/octet-stream'); });
}
function authorize(req,res,u){
  if(!AUTH_REQUIRED)return true;
  const p=u.pathname;
  const page=p.replace(/^\/(?:course\/)?(admin|grader)\.html$/,'/$1').replace(/\.html$/,'');
  const html=Roles.staffPages.has(page);
  const action=html?Roles.pageAction(page):Roles.routeAction(p,u.searchParams.get('view'));
  if(!action)return true;
  if(p==='/api/admin/homework/zip'&&req.method==='GET'){
    const exp=Number(u.searchParams.get('exp')||0),sig=u.searchParams.get('sig');
    const task=u.searchParams.get('task')||'',student=u.searchParams.get('student')||'';
    if(exp>Math.floor(Date.now()/1000)&&sig&&sig===hwZipSig(ctxRoom(),exp,task,student,u.searchParams.get('scope')))return true;
  }
  const t=getTeacher(req);
  const code=page==='/room-setup'?String(u.searchParams.get('code')||ctxRoom()).toUpperCase():ctxRoom();
  if(t&&!getCookieTeacher(req)&&t.role!=='admin'&&!['account','instructor'].includes(action)&&!u.searchParams.get('room')){
    send(res,403,{ok:false,error:'使用个人令牌操作场次时请带上场次码'});return false;
  }
  if(Roles.granted(t,action,()=>access(t,code)))return true;
  if(html){
    const role=access(t,code);
    const fallback=role==='viewer'&&['manage','operate'].includes(action)?'/report?room='+encodeURIComponent(code):
      role==='assistant'&&action==='manage'?'/room?code='+encodeURIComponent(code):'/home';
    res.writeHead(302,{Location:t?fallback:'/login','Cache-Control':'no-store'});res.end();
  }
  else send(res,t?403:401,{ok:false,error:t?'当前角色未获此场次操作权限':'请先登录讲师账号'});
  return false;
}
async function serve(req,res){
  const u=new URL(req.url,'http://x');
  const p=u.pathname;
  if(req.method==='OPTIONS') return send(res,204,'');
  const publicGuide=p==='/flow'||p==='/flow.html';
  const roomQ=publicGuide?'':String(u.searchParams.get('room')||'').toUpperCase();
  if(roomQ&&roomQ!==DEFAULT_ROOM&&!validRoom(roomQ)&&p.startsWith('/api/'))return send(res,400,{ok:false,error:'请核对场次码'});
  const selected=roomQ||cookieRoom(req)||DEFAULT_ROOM;
  if(selected!==DEFAULT_ROOM&&((roomQ&&req.method==='POST'&&p.startsWith('/api/'))||p==='/api/state'||p==='/api/join')&&
    !fs.existsSync(roomStateFile(selected)))return send(res,404,{ok:false,error:'场次不存在或已删除，请重新选择'});
  setRoom(selected);
  if(!authorize(req,res,u))return;
  if(roomQ && validRoom(roomQ)) res.setHeader('Set-Cookie','gtsc_room='+roomQ+'; Path=/; SameSite=Lax');
  if(p==='/collaboration'&&req.method==='GET'){
    if(!roomQ){res.writeHead(302,{Location:'/home'});res.end();return;}
    const t=getTeacher(req),role=access(t,ctxRoom());
    const html=fs.readFileSync(path.join(__dirname,'flow.html'),'utf8')
      .replace('<html lang="zh-CN">',`<html lang="zh-CN" data-private="true" data-role="${role}" data-admin="${t?.role==='admin'}">`)
      .replace('  <script defer src="./flow.js">',`  <link rel="stylesheet" href="/collaboration.css">
  <script defer src="/dialog.js"></script>
  <script defer src="/collaboration.js"></script>
  <script defer src="./flow.js">`)
      .replace('<span class="where">协作流程图','<span class="where">本场协作')
      .replace('<span>复制本步</span>','<span>分享公开说明</span>');
    return send(res,200,html,'text/html; charset=utf-8',{'Cache-Control':'private, no-store',Vary:'Cookie'});
  }
  if(publicGuide&&req.method==='GET'){
    // Only adapt the destination labels. The public guide never embeds room state.
    const code=(u.searchParams.get('room')||u.searchParams.get('code')||'').toUpperCase();
    const teacher=getTeacher(req);
    const role=teacher&&(code===DEFAULT_ROOM||validRoom(code))?access(teacher,code):'';
    const guide=fs.readFileSync(path.join(__dirname,'flow.html'),'utf8');
    return send(res,200,guide.replace('<html lang="zh-CN">',`<html lang="zh-CN" data-role="${role}" data-admin="${teacher?.role==='admin'}">`),
      'text/html; charset=utf-8',{'Cache-Control':'private, no-store',Vary:'Cookie'});
  }
  if(req.method==='POST'&&p.startsWith('/api/')&&state.closure&&TeamFlow.locks(p))
    return send(res,409,{ok:false,error:'本场已结束，请由负责人到本场协作重新开启。原记录保留。'});
  if(p==='/embed.js'){
    return send(res,200,fs.readFileSync(path.join(__dirname,'embed.js')),'text/javascript; charset=utf-8');
  }
  if(p==='/embed') return send(res,200,fs.readFileSync(path.join(__dirname,'embed.html')),'text/html; charset=utf-8');
  if((p==='/rooms'||p==='/rooms.html') && req.method==='GET'){
    res.writeHead(302,{'Location':'/home','Cache-Control':'no-store'}); return res.end();
  }
  if(p==='/mcp'){
    if(req.method!=='POST'){
      if(req.method==='GET'){
        if(String(req.headers.accept||'').indexOf('text/event-stream')>=0) return send(res,405,{jsonrpc:'2.0',error:{code:-32600,message:'本端点不支持 GET SSE；请用 POST JSON-RPC'},id:null});
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}); return res.end(mcpHelpHtml());
      }
      return send(res,405,{jsonrpc:'2.0',error:{code:-32600,message:'MCP 只接受 POST JSON-RPC'},id:null});
    }
    const auth=String(req.headers.authorization||'');
    const bearer=auth.indexOf('Bearer ')===0?auth.slice(7).trim():'';
    let mcpTeacher=teacherByMcpToken(bearer);
    if(!mcpTeacher&&process.env.MCP_TOKEN&&bearer===process.env.MCP_TOKEN) mcpTeacher={id:'local',name:'服务令牌',role:'admin'};
    if(!mcpTeacher) return send(res,401,{jsonrpc:'2.0',error:{code:-32001,message:'unauthorized: 请使用工作台「模型与MCP → MCP 接入令牌」里的个人 token，并放在 Authorization: Bearer 后'},id:null});
    const body=await readBody(req,16*1024*1024);
    const _hostHeader=String(req.headers['x-forwarded-host']||req.headers.host||'yscot.clawshell.online');
    const _proto=String(req.headers['x-forwarded-proto']||'').split(',')[0].trim()||(/^(localhost|127\.0\.0\.1|\[::1\])/.test(_hostHeader)?'http':'https');
    const _host=_hostHeader;
    const _base=_proto+'://'+_host;
    const reply=await mcpHandle(body,mcpTeacher,_base);
    return send(res,200,reply);
  }
  if(p==='/api/auth/config') return send(res,200,{ok:true,dingtalk:!!(DING_ID&&DING_SECRET),local:!!LOCAL_PASSWORD,required:AUTH_REQUIRED});
  if(p==='/auth/local' && req.method==='POST'){
    const b=await readBody(req);
    if(!LOCAL_PASSWORD) return send(res,400,{ok:false,error:'未配置本地口令'});
    if(String(b.password||'')!==LOCAL_PASSWORD) return send(res,401,{ok:false,error:'口令不对'});
    const t={id:'local',name:'本地讲师',role:'admin'};
    setTeacherCookie(res,t); return send(res,200,{ok:true,teacher:t});
  }
  if(p==='/auth/dingtalk'){
    if(!(DING_ID&&DING_SECRET)) return send(res,501,{ok:false,error:'未配置钉钉应用'});
    const host=(req.headers.host||'').split(':')[0];
    const proto=(req.headers['x-forwarded-proto']||((host==='localhost'||host==='127.0.0.1')?'http':'https')).split(',')[0];
    const allowedHost=/(^|\.)clawshell\.online$/.test(host)||host==='localhost'||host==='127.0.0.1';
    const origin=allowedHost?(proto+'://'+host):(process.env.PUBLIC_URL||u.origin).replace(/\/$/,'');
    const redirect=origin+'/auth/dingtalk/callback';
    const target='https://login.dingtalk.com/oauth2/auth?redirect_uri='+encodeURIComponent(redirect)+'&response_type=code&client_id='+encodeURIComponent(DING_ID)+'&scope=openid&prompt=consent&state=gtsc';
    res.writeHead(302,{Location:target}); return res.end();
  }
  if(p==='/auth/dingtalk/callback'){
    if(!(DING_ID&&DING_SECRET)) return send(res,501,{ok:false,error:'未配置钉钉应用'});
    const code=u.searchParams.get('authCode')||u.searchParams.get('code')||'';
    try{
      const tr=await fetch('https://api.dingtalk.com/v1.0/oauth2/userAccessToken',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:DING_ID,clientSecret:DING_SECRET,code,grantType:'authorization_code'})});
      const tj=await tr.json();
      if(!tj.accessToken) return send(res,401,'钉钉授权失败','text/html; charset=utf-8');
      const ur=await fetch('https://api.dingtalk.com/v1.0/contact/users/me',{headers:{'x-acs-dingtalk-access-token':tj.accessToken}});
      const me=await ur.json();
      if(tj.idToken||tj.id_token){ try{ const claims=JSON.parse(Buffer.from(String(tj.idToken||tj.id_token).split('.')[1]||'','base64url').toString()); me.unionId=me.unionId||claims.unionId||claims.unionid||''; me.openId=me.openId||claims.openId||claims.openid||''; me.nick=me.nick||claims.nick||claims.name||''; me.avatarUrl=me.avatarUrl||claims.avatarUrl||claims.avatar||''; }catch(e){} }
      let corpInfo=null;
      if(process.env.DINGTALK_CORP_ID){ try{ corpInfo=await dingCorpUser(me.unionId); }catch(e){} }
      if(corpInfo&&corpInfo.name&&!me.nick) me.nick=corpInfo.name;
      const uid=me.unionId||me.openId||'';
      if(corpInfo&&corpInfo.dept) me._dept=corpInfo.dept;
      let changed=false;
      const teachers=loadTeachers();
      let t=teachers.filter(x=>(uid&&(x.dingUnionId===uid||x.dingOpenId===uid))||(!uid&&x.id==='t-bootstrap'))[0];
      if(!t && uid){ const orphans=teachers.filter(x=>!x.dingUnionId&&!x.dingOpenId); t=orphans.find(x=>x.id==='t-bootstrap')||orphans.find(x=>x.name===me.nick)||(orphans.length===1?orphans[0]:null); }
      if(!t && teachers.length===0){
        t={id:'t-bootstrap',name:me.nick||'首位讲师',role:'admin',dept:'',dingUnionId:me.unionId||'',dingOpenId:me.openId||'',avatar:me.avatarUrl||'',createdAt:new Date().toISOString()};
        teachers.push(t);changed=true;
      }
      if(!t){
        t={id:'t-'+Date.now().toString(36),name:me.nick||'钉钉讲师',role:'teacher',dept:'',dingUnionId:me.unionId||'',dingOpenId:me.openId||'',avatar:me.avatarUrl||'',createdAt:new Date().toISOString()};
        teachers.push(t);changed=true;
      }
      if(me.unionId && !t.dingUnionId){ t.dingUnionId=me.unionId; changed=true; }
      if(me.openId && !t.dingOpenId){ t.dingOpenId=me.openId; changed=true; }
      if(me.avatarUrl && !t.avatar){ t.avatar=me.avatarUrl; changed=true; }
      if(corpInfo && corpInfo.ok){
        try{ const ids=String(corpInfo.dept||'').split('/').map(function(x){return Number(x)}).filter(Boolean); if(ids.length){ const names=await dingDeptNames(ids); if(names) corpInfo.dept=names; } }catch(e){}
        if(corpInfo.userid && t.dingUserId!==corpInfo.userid){ t.dingUserId=corpInfo.userid; changed=true; }
        if(corpInfo.name && t.name!==corpInfo.name){ t.name=corpInfo.name; changed=true; }
        if(corpInfo.avatar && t.avatar!==corpInfo.avatar){ t.avatar=corpInfo.avatar; changed=true; }
        if(corpInfo.title && t.title!==corpInfo.title){ t.title=corpInfo.title; changed=true; }
        if(corpInfo.mobile && !t.mobile){ t.mobile=corpInfo.mobile; changed=true; }
        if(corpInfo.dept && !t.dept){ t.dept=corpInfo.dept; changed=true; }
        if(t.dingError){ delete t.dingError; changed=true; }
      }else if(corpInfo && !corpInfo.ok && corpInfo.error){
        if(t.dingError!==corpInfo.error){ t.dingError=corpInfo.error; changed=true; }
      }
      if((!t.name||t.name==='首位讲师') && me.nick){ t.name=me.nick; changed=true; }
      if(!t.dept){ const dept=(corpInfo&&corpInfo.dept)||await dingDept(me.unionId); if(dept){ t.dept=dept; changed=true; } }
      if(changed) saveTeachers(teachers);
      setTeacherCookie(res,t);
      res.writeHead(302,{Location:'/home'}); return res.end();
    }catch(e){ return send(res,500,'钉钉登录失败：'+String(e.message||e),'text/html; charset=utf-8'); }
  }
  if(p==='/auth/logout'){ res.setHeader('Set-Cookie','gtsc_teacher=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'); res.writeHead(302,{Location:'/'}); return res.end(); }
  if(p==='/api/dingtalk/refresh' && req.method==='POST'){
    const t=freshTeacher(getTeacher(req)); if(!t||!t.dingUnionId) return send(res,400,{ok:false,error:'当前账号没有 unionId'});
    const info=await dingCorpUser(t.dingUnionId);
    if(!info||!info.ok) return send(res,400,{ok:false,error:(info&&info.error)||'钉钉信息读取失败'});
    const list=loadTeachers(); const m=list.filter(function(x){return x.id===t.id||x.dingUnionId===t.dingUnionId})[0];
    if(!m) return send(res,404,{ok:false,error:'讲师记录不存在'});
    if(info.name) m.name=info.name; if(info.avatar) m.avatar=info.avatar; if(info.userid) m.dingUserId=info.userid; if(info.title) m.title=info.title;
    try{ const ids=String(info.dept||'').split('/').map(function(x){return Number(x)}).filter(Boolean); if(ids.length){ const names=await dingDeptNames(ids); m.dept=names||info.dept||m.dept; } }catch(e){ m.dept=info.dept||m.dept; }
    saveTeachers(list); setTeacherCookie(res,m);
    return send(res,200,{ok:true,teacher:m});
  }
  if(p==='/api/dingtalk/debug' && req.method==='GET'){ return send(res,200,{ok:true,last:global.__lastDingLogin||null}); }
  if(p==='/api/dingtalk/diag' && req.method==='GET'){
    const now=Date.now();
    const fresh=u.searchParams.get('fresh')==='1';
    if(!fresh && global.__dingDiag && now-global.__dingDiag.at<60000) return send(res,200,global.__dingDiag.data);
    const out={ok:false,configured:!!(DING_ID&&DING_SECRET)};
    try{
      const tr=await fetch('https://oapi.dingtalk.com/gettoken?appkey='+encodeURIComponent(DING_ID)+'&appsecret='+encodeURIComponent(DING_SECRET));
      const tj=await tr.json(); out.token=!!tj.access_token;
      if(tj.access_token){
        const u1=await fetch('https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token='+tj.access_token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({unionid:'gtscdt-diagnostic'})});
        const j1=await u1.json(); out.errcode=j1.errcode; out.errmsg=j1.errmsg||'';
        const missing=/60011|qyapi_get_member/.test(out.errmsg)||j1.errcode===88;
        out.permission=!missing;
        out.ok=!!tj.access_token && !missing;
        if(missing) fromErrMsg(j1.errmsg);
      }
    }catch(e){ out.error=String(e.message||e); }
    function fromErrMsg(msg){ const m=String(msg||'').match(/https:\/\/open-dev\.dingtalk\.com\/appscope\/apply\?[^\s,]+/); if(m) out.applyUrl=m[0]; }
    global.__dingDiag={at:now,data:out};
    return send(res,200,out);
  }
  if(p==='/api/me/mcp-token'){
    const t=freshTeacher(getTeacher(req)); if(!t) return send(res,401,{ok:false,error:'请先登录'});
    if(req.method==='GET'){ const rec=ensureMcpToken(t); return send(res,200,{ok:true,token:rec.token,name:t.name||'',updatedAt:rec.updatedAt}); }
    if(req.method==='POST'){
      const b=await readBody(req);
      if(b.action!=='reset') return send(res,400,{ok:false,error:'action 必须是 reset'});
      const rec=resetMcpToken(t); return send(res,200,{ok:true,token:rec.token,name:t.name||'',updatedAt:rec.updatedAt});
    }
    return send(res,405,{ok:false,error:'method not allowed'});
  }
  if(p==='/api/me'){ const t=getTeacher(req); const f=freshTeacher(t); if(f){ try{ setTeacherCookie(res,f); }catch(e){} } return send(res,200,{ok:true,teacher:f}); }
  if(p==='/api/teachers' && req.method==='GET') return send(res,200,{ok:true,teachers:loadTeachers()});
  if(p==='/api/teachers' && req.method==='POST'){
    const b=await readBody(req);
    const name=String(b.name||'').trim(); if(!name) return send(res,400,{ok:false,error:'缺少姓名'});
    const list=loadTeachers();
    const t={id:'t-'+Date.now().toString(36),name,role:['admin','teacher','assistant','viewer'].indexOf(b.role)>=0?b.role:'teacher',dept:String(b.dept||''),dingUnionId:String(b.dingUnionId||''),dingOpenId:String(b.dingOpenId||''),createdAt:new Date().toISOString()};
    list.push(t); saveTeachers(list); return send(res,200,{ok:true,teacher:t});
  }
  if(p==='/api/teachers/update' && req.method==='POST'){
    const b=await readBody(req); const list=loadTeachers(); const t=list.filter(function(x){return x.id===b.id})[0];
    if(b.role!==undefined&&!Roles.roles.includes(b.role))return send(res,400,{ok:false,error:'请核对账号角色'});
    if(!t) return send(res,404,{ok:false,error:'not found'});
    ['name','role','dept','dingUnionId','dingOpenId'].forEach(function(k){ if(b[k]!==undefined) t[k]=String(b[k]||''); });
    saveTeachers(list); return send(res,200,{ok:true,teacher:t});
  }
  if(p==='/api/teachers/delete' && req.method==='POST'){
    const b=await readBody(req);
    const teachers=loadTeachers();
    if(b.id===getTeacher(req)?.id)return send(res,400,{ok:false,error:'不能删除当前登录账号'});
    const list=teachers.filter(x=>x.id!==b.id);
    if(list.length===teachers.length)return send(res,404,{ok:false,error:'成员已变更，请刷新'});
    saveTeachers(list);
    return send(res,200,{ok:true});
  }
  if(p==='/api/room/upload' && req.method==='POST'){
    const b=await readBody(req,42*1024*1024);
    if(state.closure)return send(res,409,{ok:false,error:'本场已结束，请联系负责人重新开启'}); // 30MB 文件的 base64 会到 40MB，默认 2MB 上限会把请求掐断成 502
    try{
      const buf=Buffer.from(String(b.data||''),'base64');
      if(!buf.length) return send(res,400,{ok:false,error:'空文件'});
      if(buf.length>30*1024*1024) return send(res,413,{ok:false,error:'文件超过 30MB'});
      const raw=String(b.filename||'file.bin');
      const ext=(raw.split('.').pop()||'bin').toLowerCase();
      const safe=raw.replace(/[^\w.\-\u4e00-\u9fa5]/g,'_');
      const stored=Date.now().toString(36)+'-'+safe;
      const dir=roomUploadDir(ctxRoom());
      fs.writeFileSync(path.join(dir,stored),buf);
      let meta={}; try{ meta=JSON.parse(fs.readFileSync(roomMetaFile(ctxRoom()),'utf8')); }catch(e){}
      meta.files=meta.files||[]; meta.files.push({name:raw,stored,size:buf.length,type:ext,at:new Date().toISOString(),source:b.material?'material':'course',projectable:b.projectable===true&&!b.material,released:false,batch:0,
        ...(ext==='pptx'?{pages:pptxPageCount(buf)}:{})});
      fs.writeFileSync(roomMetaFile(ctxRoom()),JSON.stringify(meta,null,1));
      clearRoomMetaCache(ctxRoom());
    return send(res,200,{ok:true,name:raw,stored,size:buf.length,projectable:b.projectable===true&&!b.material,released:false,url:'/api/room/file?name='+encodeURIComponent(stored)+'&room='+encodeURIComponent(ctxRoom())});
    }catch(e){ return send(res,400,{ok:false,error:String(e.message||e)}); }
  }
  if(p==='/api/room/library'){
    try{
      if(req.method==='GET'){
        const {rows,revision}=assetLibrary(getTeacher(req));
        return send(res,200,{ok:true,room:ctxRoom(),rows,revision,batches:(state.materialHistory||[]).slice(-30).reverse()});
      }
      if(req.method==='POST')return send(res,200,applyAssetEdit(getTeacher(req),await readBody(req)));
    }catch(err){return send(res,err.status||500,{ok:false,error:err.status?err.message:'资产未更新，请检查原件并重新核对'});}
  }
  if(['/api/room/deletefile','/api/room/renamefile'].includes(p)&&req.method==='POST'){
    // Retain bookmarked actions and legacy clients. All removals need the same preview.
    try{
      const b=await readBody(req),teacher=getTeacher(req),lib=assetLibrary(teacher);
      const ref=lib.rows.find(x=>x.id===b.stored&&x.room===ctxRoom()&&!x.link&&!x.retired);
      requireValid(ref,'文件不在本场的有效清单',404);
      const action=p.endsWith('deletefile')?'remove':'rename';
      if(b.preview)return send(res,200,{ok:true,...ref,revision:lib.revision,uses:lib.groups.get(ref.assetId)});
      return send(res,200,applyAssetEdit(teacher,{...b,action,token:ref.token,
        revision:b.revision??(action==='rename'?lib.revision:undefined)}));
    }catch(err){return send(res,err.status||500,{ok:false,error:err.status?err.message:'文件未更新，请重新核对'});}
  }
  if(p==='/api/room/file'){
    const name=String(u.searchParams.get('name')||'');
    if(!name||name.indexOf('/')>=0||name.indexOf('..')>=0) return send(res,404,'not found','text/plain');
    const entry=(cachedRoomMeta(ctxRoom()).files||[]).find(f=>f.stored===name);
    const canRead=entry&&(onProjector(entry)||(state.config?.materialOpen&&visible(entry))||access(getTeacher(req),ctxRoom()));
    if(!canRead)return send(res,404,'该文件当前未开放','text/plain; charset=utf-8');
    const f=path.join(roomUploadDir(ctxRoom()),name);
    if(!fs.existsSync(f)) return send(res,404,'not found','text/plain');
    const ext=(name.split('.').pop()||'').toLowerCase();
    const ct=ext==='pdf'?'application/pdf':ext==='pptx'?'application/vnd.openxmlformats-officedocument.presentationml.presentation':ext==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':(ext==='html'||ext==='htm')?'text/html; charset=utf-8':'application/octet-stream';
    const disp=String(u.searchParams.get('filename')||name); const dl=u.searchParams.get('download')==='1';
    return sendFileStream(req,res,f,disp,ct,dl);
  }
  if(p==='/api/room/markdown' && req.method==='POST'){
    const b=await readBody(req); const text=String(b.text||'');
    if(!text.trim()) return send(res,400,{ok:false,error:'缺少内容'});
    const dir=ensureRoomAssets(ctxRoom());
    const base='syllabus-'+Date.now().toString(36);
    fs.writeFileSync(path.join(dir,base+'.html'), mdToHtml(text));
    let _m={}; try{_m=JSON.parse(fs.readFileSync(roomMetaFile(ctxRoom()),'utf8'));}catch(e){} _m.frameworkUrl='/api/room/asset?name='+base; fs.writeFileSync(roomMetaFile(ctxRoom()),JSON.stringify(_m,null,1));
    return send(res,200,{ok:true,url:'/api/room/asset?name='+base});
  }
  if(p==='/api/extract' && req.method==='POST'){
    const b=await readBody(req,21*1024*1024); // 15MB 文件的 base64 约 20MB，默认 2MB 不够
    try{
      const buf=Buffer.from(String(b.data||''),'base64');
      if(!buf.length) return send(res,400,{ok:false,error:'空文件'});
      if(buf.length>15*1024*1024) return send(res,413,{ok:false,error:'文件超过 15MB'});
      const text=extractText(b.filename,buf);
      return send(res,200,{ok:true,filename:b.filename,chars:text.length,text:text.slice(0,200000)});
    }catch(e){ return send(res,400,{ok:false,error:String(e.message||e)}); }
  }
  if(p.startsWith('/api/generate/apply-')&&req.method==='POST'){
    try{
      const body=await readBody(req);
      return send(res,200,applySection(p.slice('/api/generate/apply-'.length),body));
    }catch(e){return send(res,e.status||500,{ok:false,error:e.status?e.message:'应用未完成，已保留本场记录，请重新核对'});}
  }
  if(p==='/api/room/asset' && state.tasks?.length && req.method==='GET'){
    const name=u.searchParams.get('name');
    if(name==='quests'||name==='quests.html')return send(res,200,renderQuestsPage(studentTasks()),'text/html; charset=utf-8');
    if(name==='quests.json')return send(res,200,studentTasks());
  }
  if(p==='/api/room/asset'){
    const name=String(u.searchParams.get('name')||'quests').replace(/[^a-z0-9_-]/gi,'');
    const f=path.join(roomDir(ctxRoom()),'assets',name+'.html');
    if(!fs.existsSync(f)) return send(res,404,'not found','text/plain');
    return send(res,200,fs.readFileSync(f),'text/html; charset=utf-8');
  }
  if(p==='/api/generate/course' && req.method==='POST'){
    const b=await readBody(req);
    if(b.modelRevision!=null&&b.modelRevision!==publicModel().revision)return send(res,409,{ok:false,error:'模型设置已更新，请重新读取并核对'});
    if(String(b.outline||'').length>8000||String(b.courseware||'').length>8000)return send(res,400,{ok:false,error:'大纲和课件各限 8000 字，请先删减'});
    const title=String(b.title||'').slice(0,80)||'课程';
    const outline=String(b.outline||'').slice(0,8000);
    const courseware=String(b.courseware||'').slice(0,8000);
    if(!outline.trim()&&!courseware.trim()) return send(res,400,{ok:false,error:'请提供课程大纲或课件内容'});
    const mc=modelCfg(); if(!mc.key) return send(res,400,{ok:false,error:'请先在「模型管理」里配置模型与 API Key'});
    const base='课程名称：'+title+'\n大纲：\n'+outline+'\n课件/素材：\n'+courseware+'\n';
    const call=(messages,n,json,kind)=>modelChat(messages,n,json,mc,kind);
    const failed=err=>({err:err.status?err.message:'模型返回不完整'});
    const [r1,r2,r3,r4]=await Promise.all([
      genText('你是企业 AI 培训课程设计助手。根据素材输出讲课大纲，只输出大纲本身，不要解释。格式：第一行“# 课程标题”，每个页用“## 页标题”，页下要点用“- ”开头。\n'+base,6000,mc),
      genText('根据素材输出宣传页文案，逐行输出，不要解释。格式：\n标题：一句话主标题\n副标题：一句话副标题\n介绍：80 字以内介绍\n模块：模块名\n- 该模块要点\n收益：一条学员收益（可多行）\n安排：09:00|开场与分组\n行动：报名或咨询\n'+base,4000,mc),
      Assessment.bundleQuiz(base,call).catch(failed),
      Assessment.bundlePractice(base,call).catch(failed)
    ]);
    if(b.modelRevision!=null&&b.modelRevision!==publicModel().revision)return send(res,409,{ok:false,error:'模型设置已更新，请核对后重试'});
    const outlineDraft=Outlines.outline(cleanText(r1.text));
    if(!r1.err&&!outlineDraft)r1.err='未得到合格大纲，可预览原文排版';
    const promoDoc=parsePromoText(cleanText(r2.text));
    if(!r2.err&&!/^标题[:：]\s*\S/m.test(cleanText(r2.text)))r2.err='缺少有效宣传标题';
    const errors=[];
    [r1,r2,r3,r4].forEach((r,i)=>{if(r.err)errors.push(['课程页','宣传页','题库','素材与作业'][i]+' · '+r.err)});
    if(errors.length===4)return send(res,502,{ok:false,error:'课程包未生成。'+errors[0]});
    const course=outlineDraft||Outlines.originalPages([outline,courseware].filter(Boolean).join('\n\n'),title);
    const promo=r2.err?null:promoDoc;
    const quiz=r3.err?Rules.empty():Catalog.packageQuestions(r3,true);
    const misc=r4.err?{homework:[],materials:[]}:r4;
    if(misc.homework.some(t=>t.needsConfirmation))errors.push('作业评分标准需要讲师确认，应用前请核对建议分配');
    if(!r4.err&&misc.homework.length<6)errors.push('作业仅生成 '+misc.homework.length+' 份，请打开编辑页核对');
    if(!r4.err&&misc.materials.length<4)errors.push('素材仅生成 '+misc.materials.length+' 份，请打开编辑页核对');
    return send(res,200,newPreview(req,{series:true,title,course,promo,quiz,errors,model:mc.model,
      fallback:!outlineDraft,materials:Catalog.packageMaterials(misc.materials,true),homework:Catalog.packageWorks(misc.homework,true)}));
  }
  if(p==='/api/generate/confirm'&&req.method==='POST'){
    try{return send(res,200,finishPreview(req,await readBody(req)));}
    catch(err){return send(res,err.status||500,{ok:false,error:err.status?err.message:'课程包未保存，请稍后重试'});}
  }
  if(p==='/api/package' && req.method==='GET'){
    const id=String(u.searchParams.get('pkg')||'');
    if(!/^pkg-[a-z0-9]+$/.test(id)) return send(res,400,{ok:false,error:'bad package'});
    const dir=path.join(PACKAGES_DIR,id);
    if(!fs.existsSync(dir)) return send(res,404,{ok:false,error:'not found'});
    const read=function(f,d){ try{ return JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')); }catch(e){ return d; } };
    const revisions=Object.fromEntries(sectionTypes.map(type=>[type,packageRevision(dir,type)]));
    return send(res,200,{ok:true,id,revisions,meta:read('meta.json',{}),course:read('course.json',null),promo:read('promo.json',null),quiz:Catalog.packageQuestions(read('quiz.json',Rules.empty())),homework:Catalog.packageWorks(read('homework.json',[])),materials:Catalog.packageMaterials(read('materials.json',[])),urls:{course:'/pkg/'+id+'/index.html',promo:'/pkg/'+id+'/promo.html'}});
  }
  if(p==='/api/package/save' && req.method==='POST'){
    const b=await readBody(req); const id=String(b.pkg||''); const type=String(b.type||'');
    if(!/^pkg-[a-z0-9]+$/.test(id)) return send(res,400,{ok:false,error:'bad package'});
    const dir=path.join(PACKAGES_DIR,id); if(!fs.existsSync(dir)) return send(res,404,{ok:false,error:'not found'});
    let meta={}; try{ meta=JSON.parse(fs.readFileSync(path.join(dir,'meta.json'),'utf8')); }catch(e){}
    try{
      checkVersion(b.revision,packageRevision(dir,type));
      if(type==='course'){
        const d=b.data||{}; if(!Array.isArray(d.sections)) return send(res,400,{ok:false,error:'课程页需要 sections 数组'});
        fs.writeFileSync(path.join(dir,'course.json'), JSON.stringify(d,null,2));
        fs.writeFileSync(path.join(dir,'index.html'), renderCoursePackage({title:d.title||meta.title||'课程',subtitle:d.subtitle||'',date:d.date||''}, d));
      }else if(type==='promo'){
        const d=b.data||{}; fs.writeFileSync(path.join(dir,'promo.json'), JSON.stringify(d,null,2));
        fs.writeFileSync(path.join(dir,'promo.html'), renderPromo({title:meta.title||d.headline||'课程'}, d));
      }else if(type==='quiz'){
        const q=Catalog.packageQuestions(b.data,true); fs.writeFileSync(path.join(dir,'quiz.json'), JSON.stringify(q,null,2));
      }else if(type==='homework'){
        if(!Array.isArray(b.data)) return send(res,400,{ok:false,error:'作业需要数组'});
        const data=Catalog.packageWorks(b.data,true);
        fs.writeFileSync(path.join(dir,'homework.json'), JSON.stringify(data,null,2));
      }else if(type==='materials'){
        const arr=Catalog.packageMaterials(b.data,true);
        fs.writeFileSync(path.join(dir,'materials.json'), JSON.stringify(arr,null,2));
        const mdir=path.join(dir,'materials'); if(fs.existsSync(mdir))fs.renameSync(mdir,path.join(dir,'.materials-'+crypto.randomUUID()));
        fs.mkdirSync(mdir,{recursive:true});
        arr.forEach(function(m,i){ const name=String(i+1).padStart(2,'0')+'-'+String(m.title||'素材').replace(/[\\/:*?"<>|]/g,'_')+'.md'; fs.writeFileSync(path.join(mdir,name), '# '+(m.title||'素材')+'\n\n'+(m.content||'')); });
      }else return send(res,400,{ok:false,error:'bad type'});
      meta.updatedAt=new Date().toISOString(); fs.writeFileSync(path.join(dir,'meta.json'), JSON.stringify(meta,null,1));
      return send(res,200,{ok:true,urls:{course:'/pkg/'+id+'/index.html',promo:'/pkg/'+id+'/promo.html'}});
    }catch(e){ return send(res,e.status||500,{ok:false,error:e.status?e.message:'课程包未能保存'}); }
  }
  if(p==='/api/packages' && req.method==='GET') return send(res,200,{ok:true,packages:listPackages()});
  if(p==='/api/packages' && req.method==='POST'){
    const title=String(u.searchParams.get('title')||'课程包');
    const buf=await readRaw(req,20*1024*1024);
    if(!buf.length) return send(res,400,{ok:false,error:'空文件'});
    const id=savePackage(title, buf.toString('utf8'));
    return send(res,200,{ok:true,id,url:'/pkg/'+id+'/index.html'});
  }
  if(p==='/api/packages/delete' && req.method==='POST'){
    const b=await readBody(req); const id=String(b.id||'');
    if(!/^pkg-[a-z0-9]+$/.test(id)) return send(res,400,{ok:false,error:'bad id'});
    const dir=path.join(PACKAGES_DIR,id);
    if(fs.existsSync(dir))fs.renameSync(dir,path.join(PACKAGES_DIR,'.retired-'+id+'-'+crypto.randomUUID()));
    return send(res,200,{ok:true});
  }
  if(p==='/api/packages/ai' && req.method==='POST'){
    const b=await readBody(req);
    if(b.modelRevision!=null&&b.modelRevision!==publicModel().revision)return send(res,409,{ok:false,error:'模型设置已更新，请重新读取并核对'});
    const content=String(b.content||'').trim();
    if(!content||content.length>6000)return send(res,400,{ok:false,error:'请提供 1 至 6000 字的课程素材'});
    const prompt='你是课程设计助手。把下面素材整理成讲课大纲，只输出大纲，不要解释。\n格式：第一行以“# 课程标题”开头；之后每一页以“## 页标题”开头；每页要点用“- ”开头，每行一条。\n素材：\n'+content;
    const model=modelCfg();
    const r=await modelChat([{role:'user',content:prompt}],2000,false,model);
    if(b.modelRevision!=null&&b.modelRevision!==publicModel().revision)return send(res,409,{ok:false,error:'模型设置已更新，请核对后重试'});
    const outline=r.ok?Outlines.outline(cleanText(r.content)):null;
    const excerpt=Array.from(content.split(/\r?\n/)[0]).slice(0,32).join('');
    const course=outline||Outlines.originalPages(content,'原文排版 · '+excerpt);
    const errors=outline?[]:[r.ok?'模型未返回合格大纲':r.error];
    return send(res,200,newPreview(req,{series:false,course,title:course.title,fallback:!outline,model:model.model,
      errors,quiz:Rules.empty(),materials:[],homework:[]}));
  }
  if(p.startsWith('/pkg/')){
    const rest=decodeURIComponent(p.slice('/pkg/'.length)).split('/');
    const id=rest.shift()||''; const rel=rest.join('/')||'index.html';
    if(!/^pkg-[a-z0-9]+$/.test(id)) return send(res,404,'not found','text/plain');
    if(!['index.html','promo.html'].includes(rel)&&AUTH_REQUIRED&&!Roles.instructor(getTeacher(req)))return send(res,403,'请登录备课账号','text/plain; charset=utf-8');
    const file=path.resolve(PACKAGES_DIR,id,rel);
    if(!file.startsWith(path.resolve(PACKAGES_DIR,id)+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return send(res,404,'not found','text/plain');
    const ext=path.extname(file).slice(1).toLowerCase();
    const ct=ext==='html'?'text/html; charset=utf-8':ext==='css'?'text/css; charset=utf-8':ext==='js'?'text/javascript; charset=utf-8':ext==='svg'?'image/svg+xml':'application/octet-stream';
    return send(res,200,fs.readFileSync(file),ct);
  }
  if(p==='/api/rooms' && req.method==='GET') return send(res,200,{ok:true,rooms:listRooms(getTeacher(req)),current:ctxRoom()});
  if(p==='/api/rooms/create' && req.method==='POST'){
    const b=await readBody(req);
    const _t=getTeacher(req); const code=createRoom(b.title,b.city,b.date,_t&&_t.id,b.province,b.project,b.sample);
    return send(res,200,{ok:true,code,urls:{room:'/room?code='+code,ops:'/ops?room='+code,join:'/join?room='+code,screen:'/screen?room='+code,remote:'/remote?room='+code}});
  }
  if(p==='/api/rooms/update' && req.method==='POST'){
    const b=await readBody(req); const code=String(b.code||'').toUpperCase();
    if(code===DEFAULT_ROOM) return send(res,400,{ok:false,error:'默认房间不可修改'});
    if(!validRoom(code)) return send(res,400,{ok:false,error:'房间码不对'});
    if(AUTH_REQUIRED&&access(getTeacher(req),code)!=='manager')return send(res,403,{ok:false,error:'请由场次负责人处理'});
    let meta={}; try{ meta=JSON.parse(fs.readFileSync(roomMetaFile(code),'utf8')); }catch(e){ return send(res,404,{ok:false,error:'房间不存在'}); }
    const oldCity=meta.city||''; const oldDate=meta.date||''; const oldProject=meta.project||'';
    const oldAutoCity=oldDate+' '+(oldCity||'未设城市');
    const oldAutoProject=oldDate+' '+(oldProject||'未命名客户/项目');
    const nextCity=b.city!==undefined?String(b.city||'').trim():oldCity;
    const nextProvince=b.province!==undefined?String(b.province||'').trim():(meta.province||'');
    const nextProject=b.project!==undefined?String(b.project||'').trim():oldProject;
    const nextDate=b.date!==undefined?String(b.date||'').trim():oldDate;
    const autoTitle=nextDate+' '+(nextProject||'未命名客户/项目');
    const currentAuto=(!meta.title||meta.title===oldAutoCity||meta.title===oldAutoProject);
    let nextTitle=meta.title||autoTitle;
    if(b.title!==undefined){
      const incoming=String(b.title||'').trim();
      if(!incoming) nextTitle=autoTitle;
      else if(incoming!==meta.title && incoming!==oldAutoCity && incoming!==oldAutoProject) nextTitle=incoming;
      else nextTitle=currentAuto?autoTitle:meta.title;
    }else if(currentAuto){ nextTitle=autoTitle; }
    meta.title=nextTitle; meta.city=nextCity; meta.date=nextDate; meta.province=nextProvince; meta.project=nextProject;
    fs.writeFileSync(roomMetaFile(code), JSON.stringify(meta,null,1));
    clearRoomMetaCache(code);
    return send(res,200,{ok:true,meta});
  }
  if(p==='/api/rooms/delete' && req.method==='POST'){
    const b=await readBody(req); const code=String(b.code||'').toUpperCase();
    if(code===DEFAULT_ROOM) return send(res,400,{ok:false,error:'默认房间不可删除'});
    if(!validRoom(code)) return send(res,400,{ok:false,error:'房间码不对'});
    if(AUTH_REQUIRED&&access(getTeacher(req),code)!=='manager')return send(res,403,{ok:false,error:'请由场次负责人处理'});
    const dir=path.join(ROOMS_DIR,code);
    if(!fs.existsSync(dir)) return send(res,404,{ok:false,error:'房间不存在'});
    enterRoom(code);
    try{beforeCleanup('room',b);}catch(e){return send(res,e.status||409,{ok:false,error:e.message});}
    const retired=path.join(DATA_DIR,'.retired-rooms');
    fs.mkdirSync(retired,{recursive:true});
    // Move the entire room, including uploads and archives, outside the active roster.
    fs.renameSync(dir,path.join(retired,code));
    delete roomCache[code];totalsByRoom.delete(code);clearRoomMetaCache(code);
    return send(res,200,{ok:true,code});
  }
  if(p==='/api/rooms/clear' && req.method==='POST'){
    const b=await readBody(req); const code=String(b.code||'').toUpperCase();
    if(!validRoom(code)) return send(res,400,{ok:false,error:'房间码不对'});
    if(AUTH_REQUIRED&&access(getTeacher(req),code)!=='manager')return send(res,403,{ok:false,error:'请由场次负责人处理'});
    const f=roomStateFile(code); if(!fs.existsSync(f)) return send(res,404,{ok:false,error:'房间不存在'});
    return send(res,409,{ok:false,error:'旧版清空已停用，请到场次管理核对影响后处理。原记录未变更。'});
  }
  if(p==='/api/screen/perf' && req.method==='POST'){
    const b=await readBody(req); const g=String(b.group||''); const d=Math.max(-10,Math.min(10,Number(b.delta)||0));
    const perf=changeGroupScore(g,d);
    return send(res,200,{ok:true,group:g,perf});
  }
  if(p==='/api/screen/tab' && req.method==='POST'){ const b=await readBody(req); const t=String(b.tab||''); if(['base','poll','groups','homework','quiz'].indexOf(t)<0) return send(res,400,{ok:false,error:'tab 不支持'}); state.config=state.config||{}; state.config.screenDataTab=t; state.config.screenView='data'; state.updatedAt=new Date().toISOString(); save(); return send(res,200,{ok:true,screenView:'data',screenDataTab:t}); }
  if(p==='/api/screen')return send(res,200,{...screenView(u.searchParams.get('scope')),canOperate:!state.closure&&Roles.allows(access(getTeacher(req),ctxRoom()),'operate')});
  if(p==='/api/stream'){
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache','Connection':'keep-alive','Access-Control-Allow-Origin':'*'});
    res.write('retry: 3000\n\n');
    const tick=function(){ try{ res.write('data: '+JSON.stringify(screenView(u.searchParams.get('scope')))+'\n\n'); }catch(e){} };
    tick(); const t=setInterval(tick,2000);
    req.on('close',function(){ clearInterval(t); try{res.end()}catch(e){} });
    return;
  }
  if(p.startsWith('/materials/')){
    const name=decodeURIComponent(p.slice('/materials/'.length));
    const fp=path.join(__dirname,'materials',name);
    if(!fs.existsSync(fp)) return send(res,404,'not found','text/plain');
    const buf=fs.readFileSync(fp);
    const ext=(name.split('.').pop()||'').toLowerCase();
    const ct=ext==='csv'?'text/csv; charset=utf-8':(ext==='md'?'text/markdown; charset=utf-8':'application/octet-stream');
    res.writeHead(200,{'Content-Type':ct,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name),'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
    return res.end(buf);
  }
  if(p.startsWith('/api/')){
    try{
      if(p==='/api/ping') return send(res,200,{ok:true,ts:Date.now()});
      if(p==='/api/state'){ const name=u.searchParams.get('name')||''; const tail=u.searchParams.get('tail')||''; if(!name||!tail) return send(res,400,{ok:false,error:'need name+tail'}); joinedStudent(name,tail); return send(res,200,studentView(keyOf(name,tail),u.searchParams.get('scope'))); }
      if(p==='/api/admin/homework/zip' && req.method==='GET'){
    const task=String(u.searchParams.get('task')||'').trim();
    const student=String(u.searchParams.get('student')||'').trim();
    try{
      const pack=homeworkPack(state,submissionDir,task,student,u.searchParams.get('scope'));
      if(!pack.count) return send(res,404,pack.skipped?'附件未找到，提交记录仍在，请联系管理员核对':'没有可下载的作业文件','text/plain; charset=utf-8');
      res.setHeader('X-YSCOT-Skipped',String(pack.skipped));
      const filename='YSCOT-Homework-'+String(ctxRoom())+(task?('-'+task):'')+'.zip';
      res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(filename));
      res.writeHead(200,{'Content-Type':'application/zip','Content-Length':pack.length,'Cache-Control':'no-store'});
      return await pack.send(res);
    }catch(e){
      if(res.headersSent){if(!res.destroyed)res.destroy();return;}
      return send(res,e.status||500,e.status?e.message:'未能生成作业包，请稍后再试','text/plain; charset=utf-8');
    }
  }
  if(p==='/api/admin/team'&&['GET','POST'].includes(req.method)){
    const room=ctxRoom(),file=roomMetaFile(room);
    const body=req.method==='POST'?await readBody(req):null;
    requireValid(room!==DEFAULT_ROOM&&fs.existsSync(file),'请选取有场次信息的课堂');
    const meta=JSON.parse(fs.readFileSync(file,'utf8'));
    const choices=loadTeachers().filter(t=>t.id!==meta.owner&&Roles.assignable.includes(t.role))
      .map(({id,name,role,dept})=>({id,name,role,dept:dept||''}));
    let members=Array.isArray(meta.collaborators)?meta.collaborators:[];
    const revision=()=>Assessment.version([members,choices]);
    if(body){
      checkVersion(body.revision,revision(),true);
      requireValid(Array.isArray(body.members)&&body.members.every(id=>choices.some(t=>t.id===id)),'成员信息已变化，请重新打开');
      members=[...new Set(body.members)];
      meta.collaborators=members;
      const tmp=file+'.'+crypto.randomUUID()+'.tmp';
      try{
        fs.writeFileSync(tmp,JSON.stringify(meta,null,1),{mode:fs.statSync(file).mode & 0o777});
        fs.renameSync(tmp,file);clearRoomMetaCache(room);
      }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
    }
    return send(res,200,{ok:true,members,choices,revision:revision()});
  }
  if(p==='/api/admin/collaboration'){
    const teacher=getTeacher(req);
    if(req.method==='GET'){
      const d=collaboration(teacher);
      if(u.searchParams.get('view')==='summary'){
        const {counts,stats,room,closure,manager,todo}=d;
        return send(res,200,{ok:true,room,counts,stats,closed:!!closure,manager,todo:todo.length});
      }
      return send(res,200,{ok:true,...d});
    }
    if(req.method==='POST'){
      const b=await readBody(req),d=collaboration(teacher);
      if(b.action==='previewRoster'){
        requireValid(d.manager,'请联系场次负责人核对应到名单',403);
        return send(res,200,{ok:true,...TeamFlow.rosterPreview(b.text,state.students),revision:d.rosterVersion});
      }
      applyPatch(TeamFlow.change(ctxState(),d,b));
      return send(res,200,{ok:true,...collaboration(teacher)});
    }
  }
  if(p==='/api/admin/package-impact'&&req.method==='GET'){
    try{
      const source=catalogSource(u.searchParams.get('pkg'),u.searchParams.get('type'));
      const {preview}=Catalog.compareSection(ctxState(),cachedRoomMeta(ctxRoom()),source);
      return send(res,200,{ok:true,room:ctxRoom(),...preview});
    }catch(e){return send(res,e.status||500,{ok:false,error:e.status?e.message:'无法比较，请先核对课程包原件'});}
  }
  if(p==='/api/admin/state'){
    const view=u.searchParams.get('view');
    if(view==='materials')return send(res,200,{ok:true,role:access(getTeacher(req),ctxRoom()),...materials(ctxState(),cachedRoomMeta(ctxRoom()))});
    if(view==='cleanup'){
      const scope=u.searchParams.get('scope');
      try{
        const impact=cleanupImpact(ctxState(),scope,u.searchParams.get('key')||'',cachedRoomMeta(ctxRoom()).files||[]);
        return send(res,200,{ok:true,...impact});
      }catch(e){return send(res,e.status||400,{ok:false,error:e.message});}
    }
    if(view==='settings'){
      return send(res,200,{ok:true,room:ctxRoom(),model:publicModel()});
    }
    const role=access(getTeacher(req),ctxRoom());
    return send(res,200,{...(view==='remote'?controllerView():adminView(view==='grading',view==='ops',u.searchParams.get('scope'),getTeacher(req))),role});
  }
        if(p==='/api/report'){
          const scope=u.searchParams.get('scope'), {members,records,work}=totals(scope);
          const view=screenView(scope);
          const students=Array.from(members,([key,m])=>({...state.students[key],key,...m}));
          const subs=records.map(({key,studentKey,...item})=>{
            const st=state.students[studentKey]||{},sub=state.submissions[key];
            return {...item,name:st.name||studentKey,tail:st.tail||'',grade:sub.score?.grade||'',source:sub.score?.source||''};
          });
          const byTask=Object.fromEntries(work.byTask.map(t=>[t.id,t.count]));
          const quiz=state.quiz||{};
          const answers=Object.keys(quiz.answers||{}).map(k=>{const a=quiz.answers[k];return {key:k,score:a.pending?null:a.score,pending:!!a.pending,total:a.total,at:a.at}});
          return send(res,200,{ok:true,room:ctxRoom(),role:access(getTeacher(req),ctxRoom()),generatedAt:new Date().toISOString(),groupsEnabled:groupsOn(),students,groups:view.groups,poll:view.poll,quiz:{paper:view.quiz,answers},homework:work,submissions:{count:subs.length,byTask,list:subs},timer:state.timer||null});
        }
        if(p==='/api/admin/reviews.json' && req.method==='GET'){
          return send(res,200,{room:ctxRoom(),events:state.reviewEvents||[],workEvents:state.workEvents||[]},'application/json; charset=utf-8','attachment; filename="reviews-'+ctxRoom()+'.json"');
        }
        if(p==='/api/quiz-export.csv'){
          const archive=u.searchParams.get('archive');
          const q=archive?getArchivedExam(archive):state.quiz||{};
          const ans=q.answers||{}; const pz=q.paper||{};
          const head=['姓名','尾号','小组','提交时间','得分','总分','得分率','选择题','判断题','填空题','简答题','阅卷状态','复核时间'];
          const rows=[head.join(',')];
          const byType={choice:'',judge:'',blank:'',short:''};
          Object.keys(ans).forEach(function(k){
            const a=ans[k]||{}; const st=archive?{name:k.split('|')[0],tail:k.split('|')[1],group:q.audience?.[k]?.group}:state.students[k]||{};
            const rate=a.total?Math.round(a.score/a.total*1000)/10:0;
            const agg={choice:0,judge:0,blank:0,short:0};
            (a.detail||[]).forEach(function(d){ if(agg[d.type]!==undefined) agg[d.type]+=(d.score||0); });
            const cells=[st.name||k, st.tail||'', st.group||'', a.at||'', a.pending?'':a.score||0, a.total||0, a.pending?'':rate+'%',
                         Math.round(agg.choice*10)/10, Math.round(agg.judge*10)/10, Math.round(agg.blank*10)/10, a.pending?'':Math.round(agg.short*10)/10,a.pending?'待阅卷':'已评分',a.reviewedAt||''];
            rows.push(cells.map(csvCell).join(','));
          });
          const csv='\ufeff'+rows.join('\r\n');
          return send(res,200,csv,'text/csv; charset=utf-8','attachment; filename="quiz-result-'+ctxRoom()+(archive?'-'+Assessment.version(archive).slice(0,8):'')+'.csv"');
        }
        if(p==='/api/admin/workbench' && req.method==='GET')return send(res,200,{ok:true,...workDesk(getTeacher(req))});
        if(p==='/api/admin/tasks' && req.method==='GET') return send(res,200,{ok:true,tasks:state.tasks||[],revision:Assessment.taskVersion(ctxState())});
        if(p==='/api/admin/quizbrief'&&req.method==='GET')return send(res,200,{ok:true,...Assessment.briefLibrary(ctxState())});
        if(p==='/api/admin/quizbank' && req.method==='GET') return send(res,200,{ok:true,bank:state.quiz?.bank||Rules.empty(),revision:Assessment.bankVersion(ctxState())});
        if(p==='/api/admin/history' && req.method==='GET'){ const h=historyView(u.searchParams.get('view')==='index'); return send(res,200,Object.assign({ok:true,role:access(getTeacher(req),ctxRoom()),toReview:(state.corrections||[]).filter(c=>!c.answeredAt).length},h)); }
        if(p==='/api/report.csv'){
          return send(res,200,classCSV(ctxState(),u.searchParams.get('scope')),'text/csv; charset=utf-8','attachment; filename="class-'+ctxRoom()+'.csv"');
        }
      if(p==='/api/file' && req.method==='GET'){
        const k=u.searchParams.get('key')||'',task=u.searchParams.get('task')||'',idx=Number(u.searchParams.get('i')||0),rid=u.searchParams.get('record')||'';
        let sub=state.submissions[k+'||'+task]; if(rid){ ensureHistory(); const h=(state.history.submissions||[]).filter(function(x){return x.id===rid})[0]; sub=h; }
        if(!sub||!sub.files||!sub.files[idx]) return send(res,404,'not found','text/plain');
        const fp=path.join(submissionDir(sub,k),sub.files[idx].path);
        const fn=String(sub.files[idx].name||'file.bin'); const ext=(fn.split('.').pop()||'').toLowerCase();
        const ct=ext==='pdf'?'application/pdf':ext==='md'?'text/markdown; charset=utf-8':ext==='json'?'application/json; charset=utf-8':ext==='txt'?'text/plain; charset=utf-8':ext==='html'||ext==='htm'?'text/html; charset=utf-8':'application/octet-stream';
        return sendFileStream(req,res,fp,fn,ct,true);
      }
      if(req.method==='POST'){
        const b=(p==='/api/upload')?{}:await readBody(req);
        requireValid(!state.closure||!TeamFlow.locks(p),'本场已结束，请联系负责人重新开启',409);
        if(p==='/api/join'){
          const fresh=!state.students[keyOf(b.name,b.tail)];
          requireValid(!fresh||!state.closure,'本场已结束，不再接受新签到',409);
          const s=joinStudent(b.name,b.tail);
          if(fresh)setStudyReceipt(res,s.learnerId);
          return send(res,200,{ok:true,me:s});
        }
        if(p==='/api/learning')return personalLearning(req,res,b);
        if(p==='/api/draw'){
          if(!groupsOn()) return send(res,400,{ok:false,error:'分组抽签已关闭，按个人计分'});
          const k=keyOf(b.name,b.tail); const s=joinedStudent(b.name,b.tail);
          if(s.group) return send(res,200,{ok:true,group:s.group,already:true});
          const counts=groupCounts(); const max=Number(state.config&&state.config.groupMax)||3;
          const ids=Object.keys(state.groups).filter(g=>counts[g]<max);
          if(!ids.length) return send(res,409,{ok:false,error:'所有分组已满'});
          const min=Math.min.apply(null,ids.map(g=>counts[g])); const cand=ids.filter(g=>counts[g]===min);
          const g=cand[Math.floor(Math.random()*cand.length)]; s.group=g; state.updatedAt=new Date().toISOString(); save();
          return send(res,200,{ok:true,group:g});
        }
        if(p==='/api/vote'){
          const k=keyOf(b.name,b.tail); joinedStudent(b.name,b.tail);
          if(!state.poll.active) return send(res,400,{ok:false,error:'no active poll'});
          requireValid(b.roundId===pollRound(state.poll),'投票已切换，请重新选择本轮选项',409);
          if(state.poll.votes[k]!==undefined) return send(res,400,{ok:false,error:'already voted'});
          const idx=Number(b.choice); if(!(Number.isInteger(idx)&&idx>=0&&idx<state.poll.options.length)) return send(res,400,{ok:false,error:'bad choice'});
          state.poll.votes[k]=idx; const _st=state.students[k]; if(_st)_st.votes=(_st.votes||0)+1; state.updatedAt=new Date().toISOString(); save(); return send(res,200,{ok:true});
        }
        if(p==='/api/quiz/open'){
          const k=keyOf(b.name,b.tail),q=state.quiz;
          joinedStudent(b.name,b.tail);
          requireValid(q?.paper?.active&&b.paperId===(q.paper.id||q.paper.at),'试卷已更新',409);
          const row=q.audience?.[k];
          if(row&&!row.openedAt){
            row.openedAt=new Date().toISOString();
            try{save();}catch(e){delete row.openedAt;throw e;}
          }
          return send(res,200,{ok:true,recorded:!!row});
        }
        if(p==='/api/quiz/submit'){
          const quiz=state.quiz,k=keyOf(b.name,b.tail);
          requireValid(quiz?.paper?.active,'答题未开始或已经收卷');
          requireValid(state.students[k],'请先签到');
          requireValid(!quiz.answers[k],'已经提交过',409);
          if(b.paperId!=null)requireValid(b.paperId===(quiz.paper.id||quiz.paper.at||''),'试卷已更新，请刷新后再答题',409);
          const answer=Assessment.submittedAnswer(quiz.paper,quizPaperFor(k),b.answers);
          answer.submittedAt=new Date().toISOString();
          quiz.answers[k]=answer;
          try{save();}catch(e){delete quiz.answers[k];throw e;}
          return send(res,200,{ok:true,withheld:quiz.paper.published===false,score:quiz.paper.published===false?null:answer.score,total:answer.total,pending:answer.pending});
        }
        if(p==='/api/homework')return send(res,200,commitWork(b));
        if(p==='/api/upload'&&req.method==='POST'){
          const q=u.searchParams;const name=q.get('name')||'',tail=q.get('tail')||'',task=q.get('task')||'T1',fn=q.get('filename')||'file.bin',batch=String(q.get('batch')||'');
          const k=keyOf(name,tail);
          requireValid(Desk.accepting(ctxState(),k,task),'讲师已关闭作业提交或补交已到期',409);
          requireValid(state.students[k],'请先签到');
          if(!taskAllowed(task)) return send(res,400,{ok:false,error:'该作业未启用'});
          const chunks=[];let size=0;
          for await (const ch of req){size+=ch.length;if(size>25*1024*1024){return send(res,413,{ok:false,error:'file too large (25MB)'})}chunks.push(ch)}
          const buf=Buffer.concat(chunks);
          const key=k+'||'+task;
          requireValid(Desk.accepting(ctxState(),k,task) && state.students[k] && taskAllowed(task),'课堂或任务已更新，请刷新后重试',409);
          requireValid(buf.length>0,'空文件无法提交');
          if(q.get('staged')==='1'){
            requireValid(batch && batch.length<=128,'请重新发起提交');
            return send(res,200,{ok:true,token:stageUpload(buf,fn,key,batch)});
          }
          // Older clients upload files directly. Keep accepting batches while the new UI uses commitWork.
          const prev=state.submissions[key];
          const replacing=prev&&batch&&prev.batch!==batch;
          const at=new Date().toLocaleString('zh-CN');
          const sub=!prev||replacing?{text:'',manual:[],score:null,files:[],batch}:structuredClone(prev);
          const dir=submissionDir(sub,k);
          fs.mkdirSync(dir,{recursive:true});
          const safe=String(fn).replace(/[^\w.\-\u4e00-\u9fa5]/g,'_').slice(-80);
          const fname=task+'-'+crypto.randomUUID()+'-'+safe;
          fs.writeFileSync(path.join(dir,fname),buf,{flag:'wx'});
          sub.at=at;
          sub.files=[...(sub.files||[]),{name:fn,size:buf.length,path:fname,at}];
          fileContents(fn,buf,sub);
          saveSubmission(key,prev,sub,'resubmit',!!replacing);
          return send(res,200,{ok:true,files:sub.files,batch:sub.batch});
        }
        if(p==='/api/file'){const k=u.searchParams.get('key')||'',task=u.searchParams.get('task')||'',idx=Number(u.searchParams.get('i')||0),rid=u.searchParams.get('record')||'';
          let sub=state.submissions[k+'||'+task]; if(rid){ ensureHistory(); const h=(state.history.submissions||[]).filter(function(x){return x.id===rid})[0]; sub=h; }
          if(!sub||!sub.files||!sub.files[idx])return send(res,404,'not found','text/plain');
          const fp=path.join(submissionDir(sub,k),sub.files[idx].path);
          return fs.readFile(fp,(e,b)=>e?send(res,404,'not found','text/plain'):send(res,200,b,'application/octet-stream'));
        }
        if(p==='/api/admin/quizbrief'){
          const change=Assessment.changeBrief(ctxState(),b,operator(getTeacher(req)),Roles.allows(access(getTeacher(req),ctxRoom()),'manage'));
          const next={...ctxState(),questionBriefs:change.items,updatedAt:new Date().toISOString()};
          saveRoom(ctxRoom(),next);
          Object.assign(ctxState(),next);
          return send(res,200,{ok:true,...Assessment.briefLibrary(next),id:change.id});
        }
        if(p==='/api/admin/quizbank'){
          const bank=Assessment.prepareBank(ctxState(),b);
          const accepted=Rules.types.flatMap(t=>bank[t].slice(b.action==='append'?state.quiz?.bank?.[t]?.length||0:0).map(q=>q.id));
          const next={...ctxState(),quiz:{...state.quiz,bank},updatedAt:new Date().toISOString()};
          saveRoom(ctxRoom(),next);
          Object.assign(ctxState(),next);
          return send(res,200,{ok:true,counts:Rules.counts(bank),accepted,revision:Assessment.bankVersion(ctxState())});
        }
        if(p==='/api/admin/homework/excerpt')return send(res,200,homeworkExcerpt(b));
        if(p==='/api/admin/assist'){
          checkVersion(b.modelRevision,publicModel().revision);
          const st=ctxState();
          const draft=await Assessment.assist(st,b,(messages,n,json,kind)=>modelChat(messages,n,json,modelCfg(),kind));
          requireValid(roomCache[ctxRoom()]===st,'课堂已更新，请重新打开',409);
          return send(res,200,{ok:true,...draft});
        }
        if(p==='/api/admin/quizgen'||p==='/api/admin/scoreai'||p==='/api/admin/rescore'){
          return send(res,409,{ok:false,error:'已切换为草稿复核模式，请刷新页面后生成建议并手动确认'});
        }
        if(p==='/api/admin/quiz'){
          if(b.action==='savePlan')return send(res,200,savePlan(b,getTeacher(req)));
          if(b.action==='publish'){
            const config=state.quiz?.plan ? confirmedPlan(ctxState(),b):b;
            return send(res,200,startExam(config));
          }
          if(b.action==='startPreset')return send(res,200,startExam(confirmedPlan(ctxState(),b)));
          const quiz=state.quiz;
          if(b.paperId!==undefined)requireValid(b.paperId===(quiz.paper?.id||quiz.paper?.at||''),'考试已更新，请刷新后重试',409);
          if(b.action==='release'){
            requireValid(quiz.paper&&!quiz.paper.active&&quiz.paper.published===false,'请先结束考试，核对成绩是否已公布',409);
            checkVersion(b.paperId,quiz.paper.id||quiz.paper.at,true);
            requireValid(!Object.values(quiz.answers||{}).some(a=>a.pending),'还有答卷待阅，请先完成复核',409);
            applyPatch({quiz:{...quiz,paper:{...quiz.paper,published:true,releasedAt:new Date().toISOString(),releasedBy:operator(getTeacher(req))}}});
            return send(res,200,{ok:true});
          }
          if(b.action==='close'){
            closeExam();return send(res,200,{ok:true});
          }
          if(['clear','resetbank'].includes(b.action)){
            requireValid(Roles.allows(access(getTeacher(req),ctxRoom()),'manage'),'请由场次负责人归档或清空题库',403);
            checkVersion(b.revision,Assessment.bankVersion(ctxState()));
            beforeCleanup('exam',b);
            archiveQuiz(b.action==='clear'?'cleared':'resetbank');
            if(b.action==='resetbank')quiz.bank=Rules.empty();
            quiz.paper=null;quiz.answers={};quiz.papers={};quiz.audience=null;
            save();return send(res,200,{ok:true});
          }
          return send(res,400,{ok:false,error:'请选择考试操作'});
        }
        if(p==='/api/admin/groupcfg'){ state.config=state.config||{};
            if(b.enabled!==undefined){ state.config.groupsEnabled=!!b.enabled; }
            if(b.max!==undefined){ state.config.groupMax=Math.max(1,Math.min(10,Number(b.max)||3)); }
            save(); return send(res,200,{ok:true,groupMax:state.config.groupMax||3,groupsEnabled:groupsOn()}); }
        if(p==='/api/admin/groupadd'){ if(!groupsOn()) return send(res,400,{ok:false,error:'分组抽签已关闭'});
          const used=Object.keys(state.groups);
          const letter='ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(c=>used.indexOf(c)<0)[0];
          if(!letter) return send(res,400,{ok:false,error:'分组已达上限'});
          state.groups[letter]={name:letter+'组',perf:0}; state.updatedAt=new Date().toISOString(); save();
          return send(res,200,{ok:true,id:letter});
        }
        if(p==='/api/admin/grouprename'){ if(!groupsOn()) return send(res,400,{ok:false,error:'分组抽签已关闭'});
          if(!state.groups[b.id]) return send(res,404,{ok:false,error:'no group'});
          state.groups[b.id].name=String(b.name||'').trim()||state.groups[b.id].name; save();
          return send(res,200,{ok:true});
        }
        if(p==='/api/admin/groupdel'){ if(!groupsOn()) return send(res,400,{ok:false,error:'分组抽签已关闭'});
          const ids=Object.keys(state.groups);
          if(ids.length<=1) return send(res,400,{ok:false,error:'至少保留一个分组'});
          if(!state.groups[b.id]) return send(res,404,{ok:false,error:'no group'});
          delete state.groups[b.id];
          Object.keys(state.students).forEach(k=>{ if(state.students[k].group===b.id) state.students[k].group='' });
          save(); return send(res,200,{ok:true});
        }
        if(p==='/api/admin/student'){
          const act=b.action;
          if(act==='clear'){
            requireValid(Roles.allows(access(getTeacher(req),ctxRoom()),'manage'),'请由场次负责人清空名单',403);
            cleanupRoom(b);return send(res,200,{ok:true});
          }
          const oldKey=b.key, st=state.students[oldKey];
          if(!st) return send(res,404,{ok:false,error:'student not found'});
          const related=[state.poll?.votes,state.quiz?.answers,state.quiz?.papers,state.quiz?.audience,state.buzz?.counts].filter(Boolean);
          if(act==='delete'){
            requireValid(Roles.allows(access(getTeacher(req),ctxRoom()),'manage'),'请由场次负责人移除学员',403);
            beforeCleanup('student',b);
            archiveQuiz('student_delete',oldKey);
            for(const k of Object.keys(state.submissions)){
              if(!k.startsWith(oldKey+'||')) continue;
              archiveSubmission(k,state.submissions[k],'student_delete');
              delete state.submissions[k];
            }
            related.forEach(map=>{delete map[oldKey]});
            if(state.buzz?.winnerKey===oldKey){state.buzz.winnerKey='';state.buzz.winner=''}
            if(state.roll?.key===oldKey){state.roll.active=false;state.roll.key='';state.roll.name=''}
            delete state.students[oldKey]; save(); return send(res,200,{ok:true});
          }
          if(act==='update'){
            const nn=(b.name||st.name).trim(), nt=(b.tail||st.tail).trim(), ng=(b.group!==undefined?b.group:st.group);
            const nk=keyOf(nn,nt);
            if(nk!==oldKey){
              if(!nn||nn.includes('|')||!/^\d{4}$/.test(nt)) return send(res,400,{ok:false,error:'请检查学员姓名和四位尾号'});
              const taken=state.students[nk]||related.some(map=>Object.hasOwn(map,nk))||
                Object.keys(state.submissions).some(k=>k.startsWith(nk+'||'));
              if(taken) return send(res,409,{ok:false,error:'该姓名和尾号已有课堂记录，不能覆盖。请核对后再保存。'});
              for(const k of Object.keys(state.submissions)){
                if(!k.startsWith(oldKey+'||'))continue;
                const sub=state.submissions[k];
                if(sub.files?.length&&!sub.storageKey)sub.storageKey=oldKey;
                state.submissions[nk+k.slice(oldKey.length)]=sub;
                delete state.submissions[k];
              }
              for(const map of related){
                if(Object.hasOwn(map,oldKey)){map[nk]=map[oldKey];delete map[oldKey]}
              }
              if(state.buzz?.winnerKey===oldKey){state.buzz.winnerKey=nk;state.buzz.winner=nn}
              if(state.roll?.key===oldKey){state.roll.key=nk;state.roll.name=nn}
              delete state.students[oldKey];
            }
            state.students[nk]=Object.assign({},st,{name:nn,tail:nt,group:ng});
            save(); return send(res,200,{ok:true,key:nk});
          }
          return send(res,400,{ok:false,error:'bad action'});
        }
        if(p==='/api/admin/buzz'){
          state.buzz=state.buzz||{enabled:false,running:false,winner:'',at:''};
          const a=b.action;
          if(a==='enable'){state.buzz.enabled=true;state.buzz.running=false;state.buzz.winner='';state.buzz.winnerKey=''}
          else if(a==='disable'){state.buzz.enabled=false;state.buzz.running=false}
          else if(a==='start'){state.buzz.enabled=true;state.buzz.running=true;state.buzz.winner='';state.buzz.winnerKey='';state.buzz.round=(state.buzz.round||0)+1;state.buzz.at=new Date().toLocaleString('zh-CN')}
          else if(a==='reset'){state.buzz.running=false;state.buzz.winner='';state.buzz.winnerKey=''}
          state.updatedAt=new Date().toISOString();save();
          return send(res,200,{ok:true,buzz:state.buzz});
        }
        if(p==='/api/buzz'){
          const s=joinedStudent(b.name,b.tail);
          const _bk=keyOf(b.name,b.tail);
          state.buzz=state.buzz||{};
          if(!state.buzz.enabled) return send(res,400,{ok:false,error:'not enabled'});
          const _rq=Number(b.round||0);
          if(_rq && Number(state.buzz.round||0)!==_rq) return send(res,409,{ok:false,error:'round changed',round:state.buzz.round||0,winner:state.buzz.winner||''});
          if(state.buzz.winner) return send(res,200,{ok:true,winner:state.buzz.winner,winnerKey:state.buzz.winnerKey||'',won:state.buzz.winnerKey===_bk});
          if(!state.buzz.running) return send(res,400,{ok:false,error:'not running'});
          state.buzz.winner=s.name;state.buzz.winnerKey=_bk;state.buzz.running=false;s.buzzes=(s.buzzes||0)+1;state.updatedAt=new Date().toISOString();save();
          return send(res,200,{ok:true,winner:state.buzz.winner,winnerKey:state.buzz.winnerKey,won:true});
        }
        if(p==='/api/admin/votepreset'){
          state.votePresets=state.votePresets||[];
          if(b.action==='delete'){ state.votePresets=state.votePresets.filter(function(x){return x.id!==b.id}); save(); return send(res,200,{ok:true,list:state.votePresets}); }
          if(b.action==='add'){ const q=String(b.question||'').trim(); const opts=(b.options||[]).map(String).filter(Boolean); if(!q||opts.length<2) return send(res,400,{ok:false,error:'问题+至少两个选项'}); state.votePresets.push({id:'v-'+Date.now().toString(36),question:q,options:opts}); save(); return send(res,200,{ok:true,list:state.votePresets}); }
          if(b.action==='update'){ const v=state.votePresets.filter(function(x){return x.id===b.id})[0]; if(!v) return send(res,404,{ok:false,error:'题目不存在'}); if(b.question!==undefined){ const q=String(b.question||'').trim(); if(q)v.question=q; } if(Array.isArray(b.options)){ const opts=b.options.map(String).filter(Boolean); if(opts.length>=2)v.options=opts; } save(); return send(res,200,{ok:true,list:state.votePresets}); }
          return send(res,200,{ok:true,list:state.votePresets});
        }
        if(p==='/api/admin/cards'){
          state.cards=state.cards||[];
          if(b.action==='add'){ var c={id:'c-'+crypto.randomUUID(),theme:String(b.theme||'').trim(),type:String(b.type||'行动卡'),content:String(b.content||'').trim(),attrs:String(b.attrs||'').trim()}; if(!c.theme) return send(res,400,{ok:false,error:'主题必填'}); state.cards.push(c); save(); return send(res,200,{ok:true,list:state.cards}); }
          if(b.action==='update'){ var cardU=state.cards.filter(function(x){return x.id===b.id})[0]; if(!cardU) return send(res,404,{ok:false,error:'卡片不存在'}); ['theme','type','content','attrs'].forEach(function(k){ if(b[k]!==undefined)cardU[k]=String(b[k]||'').trim(); }); save(); return send(res,200,{ok:true,list:state.cards}); }
          if(['delete','push','withdraw'].includes(b.action)){
            const patch=changeCard(ctxState(),b.action,b.id);
            applyPatch(patch);
            return send(res,200,{ok:true,list:state.cards,activeCard:patch.config.activeCard,workshopOpen:patch.config.workshopOpen});
          }
          return send(res,200,{ok:true,list:state.cards});
        }
        if(p==='/api/admin/material'){
          if(b.open||b.preview)return send(res,200,distribution({...b,open:true,stored:[],released:false},getTeacher(req)));
          closeDistribution(getTeacher(req));
          return send(res,200,{ok:true,materialOpen:false});
        }
        if(p==='/api/admin/material-release')return send(res,200,distribution(b,getTeacher(req)));
        if(p==='/api/admin/screen'){ state.config=state.config||{}; let v=(b.view==='course'||b.view==='workshop'||b.view==='data')?b.view:'data'; if(b.view==='poll'||b.view==='report'||b.view==='stats')v='data'; if(v==='data'){ var tabs=['base','poll','groups','homework','quiz']; var t=String(b.tab||state.config.screenDataTab||'base'); if(b.view==='poll')t='poll'; if(tabs.indexOf(t)>=0)state.config.screenDataTab=t; } state.config.screenView=v; save(); return send(res,200,{ok:true,screenView:v,screenDataTab:state.config.screenDataTab||'base'}); }
        if(p==='/api/admin/slide'){
          const cfg=state.config=state.config||{};
          let n=Number(cfg.slide)||0;
          if(b.file!==undefined){
            const file=courseFiles().find(f=>f.id===b.file);
            if(!file||!file.id||path.basename(file.id)!==file.id)
              return send(res,404,{ok:false,error:'课件已变更，请重新选择'});
            if(cfg.courseFile!==file.id){
              let pages=file.pages;
              if(!pages&&/\.pptx$/i.test(file.name)){
                try{pages=pptxPageCount(fs.readFileSync(path.join(roomUploadDir(ctxRoom()),file.id)))}
                catch{return send(res,404,{ok:false,error:'无法读取课件'})}
              }
              cfg.courseFile=file.id;cfg.coursePages=pages;n=0;
            }
          }
          if(b.action==='next')n++; else if(b.action==='prev')n=Math.max(0,n-1);
          else if(b.value!==undefined)n=Math.max(0,Math.floor(Number(b.value)||0));
          if(cfg.coursePages)n=Math.min(n,cfg.coursePages-1);
          cfg.slide=n;cfg.courseRevision=(cfg.courseRevision||0)+1;
          save();return send(res,200,{ok:true,slide:n,courseFile:cfg.courseFile||'',pages:cfg.coursePages||0,courseRevision:cfg.courseRevision});
        }
        if(p==='/api/admin/timer'){
          const timer=updateClock(b);
          return send(res,200,{ok:true,timer});
        }
        if(p==='/api/admin/roll'){
          state.roll=state.roll||{active:false,key:'',name:'',round:0,at:0};
          if(b.action==='start'){
            var keys=Object.keys(state.students||{}); if(!keys.length) return send(res,400,{ok:false,error:'还没有学员，先让学员扫码进入'});
            var k=keys[Math.floor(Math.random()*keys.length)]; var st=state.students[k];
            state.roll={active:true,key:k,name:(st&&st.name)||'学员',round:(state.roll.round||0)+1,at:Date.now()};
            save(); return send(res,200,{ok:true,roll:state.roll});
          }
          if(b.action==='stop'){ state.roll.active=false; save(); return send(res,200,{ok:true,roll:state.roll}); }
          return send(res,200,{ok:true,roll:state.roll});
        }
        if(p==='/api/admin/workshopcfg'){ state.config=state.config||{}; state.config.wsMinutes=Math.max(1,Math.min(240,Number(b.minutes)||90)); save(); return send(res,200,{ok:true,wsMinutes:state.config.wsMinutes}); }
        if(p==='/api/admin/workshop'){
          const patch=changeCard(ctxState(),b.open?'wait':'withdraw');
          applyPatch(patch);
          return send(res,200,{ok:true,workshopOpen:patch.config.workshopOpen});
        }
        if(p==='/api/admin/quiz/insights'){
          const quiz=b.archive?getArchivedExam(b.archive):state.quiz;
          return send(res,200,{ok:true,...Assessment.quizInsights(quiz)});
        }
        if(p==='/api/admin/learning'){
          if(b.action==='issue')return send(res,200,issueStudyCode(b.key));
          if(b.action==='reply')applyPatch({corrections:Learning.answerCorrection(ctxState(),b,operator(getTeacher(req)))});
          return send(res,200,{ok:true,roster:Object.keys(state.students),requests:Learning.correctionList(ctxState())});
        }
        if(p==='/api/admin/history/release'){
          const q=getArchivedExam(b.id);
          requireValid(q.paper.published===false,'本轮成绩已公布',409);
          requireValid(!Object.values(q.answers).some(a=>a.pending),'仍有待阅试卷，请先补评',409);
          const releasedAt=new Date().toISOString(),releasedBy=operator(getTeacher(req));
          applyPatch({supplements:Learning.withSupplement(ctxState(),b.id,{releasedAt,releasedBy})});
          return send(res,200,{ok:true});
        }
        if(p==='/api/admin/history/score'){
          const sub=state.history?.submissions?.find(x=>x.id===b.id);
          requireValid(sub,'无法找到历史提交',404);
          const previous=Learning.amendedWork(ctxState(),sub);
          const revision=Assessment.version([sub.id,previous,sub.taskSnapshot]);
          checkVersion(b.revision,revision,true);
          const max=sub.taskSnapshot&&!sub.taskSnapshot.unverified?sub.taskSnapshot.pts:previous?.max;
          requireValid(Rules.text(b.reason),'请填写补评依据');
          requireValid(max||b.confirmBasis===true,'旧记录没有可核对的量表，请确认满分');
          const full=max||Number(b.max);
          requireValid(Rules.points(full,10000)&&Rules.points(b.total,full,true),'请核对满分与补评分数');
          requireValid(Rules.text(b.feedback).length<=1500,'评语最多 1500 字');
          const teacher=getTeacher(req),at=new Date().toISOString();
          const score={total:Number(b.total),max:full,feedback:Rules.text(b.feedback),at,source:'supplement',by:operator(teacher)};
          const event=auditEvent({teacher,domain:'homework',record:{archive:sub.id,task:sub.task},
            learner:sub.learnerId||sub.studentKey,previous,next:score,at,reason:b.reason,revision});
          applyPatch({supplements:Learning.withSupplement(ctxState(),sub.id,{score}),reviewEvents:[...state.reviewEvents||[],event]});
          return send(res,200,{ok:true,score});
        }
        if(p==='/api/admin/history/quiz'){
          const summary=state.history?.quizzes?.find(x=>x.id===b.id);
          requireValid(summary,'未找到考试记录',404);
          let original;
          try{original=getArchivedExam(b.id);}catch(err){if(err.status!==404)throw err;}
          const answers={};
          for(const [key,x] of Object.entries(original?.answers||summary.answers||{})){
            answers[key]={score:x.pending?null:x.score??0,pending:!!x.pending,total:x.total||0,available:!!original&&Assessment.paperItems(original,key).length>0};
          }
          return send(res,200,{ok:true,answers,summaryOnly:!original,published:original?.paper?.published!==false,
            amended:Object.keys(state.supplements?.[b.id]?.answers||{})});
        }
        if(p==='/api/admin/history/submission'){
          const sub=state.history?.submissions?.find(x=>x.id===b.id);
          requireValid(sub,'找不到该条历史提交',404);
          const latest=Learning.amendedWork(ctxState(),sub);
          const max=sub.taskSnapshot&&!sub.taskSnapshot.unverified?sub.taskSnapshot.pts:latest?.max;
          return send(res,200,{ok:true,text:Assessment.submissionText(sub),files:gradingFiles(sub,sub.studentKey),
            revision:Assessment.version([sub.id,latest,sub.taskSnapshot]),max,task:sub.taskSnapshot?.title,
            rubric:sub.taskSnapshot&&!sub.taskSnapshot.unverified?sub.taskSnapshot.rubric:null,
            score:latest||null,original:sub.score||null,amended:!!state.supplements?.[b.id]?.score});
        }
        if(p==='/api/admin/quiz/student'){
          const key=String(b.key||'');
          const quiz=b.archive?getArchivedExam(b.archive,b.original===true):state.quiz;
          const detail=Assessment.quizDetail(quiz,key);
          const st=b.archive?{}:state.students[key]||{};
          return send(res,200,{ok:true,...detail,slot:reviewSlot(ctxState(),'quiz',key,getTeacher(req),b.archive),amended:!!state.supplements?.[b.archive]?.answers?.[key],operator:operator(getTeacher(req)),paperId:quiz.paper?.paperId||quiz.paper?.id||quiz.paper?.at,active:!!quiz.paper?.active,archived:!!b.archive,
            student:{key,name:st.name||key.split('|')[0],tail:st.tail||key.split('|')[1]||'',group:st.group||''}});
        }
        if(p==='/api/admin/review-draft'){
          requireValid(['quiz','homework'].includes(b.kind)&&typeof b.key==='string','请指定评审对象');
          const teacher=getTeacher(req);
          requireValid(!b.archive||b.kind==='quiz','请指定答卷');
          const revision=b.kind==='quiz'?Assessment.quizDetail(b.archive?getArchivedExam(b.archive):state.quiz,b.key).revision:Assessment.submissionVersion(ctxState(),b.key);
          requireValid(b.kind==='quiz'||state.submissions[b.key],'提交已更新',409);
          const patch=editDraft(ctxState(),b,teacher,revision);
          saveRoom(ctxRoom(),{...ctxState(),...patch});
          Object.assign(ctxState(),patch);
          return send(res,200,{ok:true,slot:reviewSlot(ctxState(),b.kind,b.key,teacher,b.archive)});
        }
        if(p==='/api/admin/quiz/adjust'){
          const result=blankAdjustment(ctxState(),b,getTeacher(req));
          if(b.preview===true)return send(res,200,{ok:true,...result});
          saveRoom(ctxRoom(),{...ctxState(),...result.patch});
          Object.assign(ctxState(),result.patch);
          return send(res,200,{ok:true,...result.scope});
        }
        if(p==='/api/admin/quiz/review'){
          const quiz=b.archive?getArchivedExam(b.archive):state.quiz;
          const item=Assessment.reviewQuiz({quiz},b);
          const teacher=getTeacher(req),old=quiz.answers[b.key],paper=quiz.paper;
          requireValid(!b.archive&&old.pending||Rules.text(b.reason),'请填写本次调整的理由');
          const event=auditEvent({teacher,domain:'quiz',record:{paper:paper.paperId||paper.id||paper.at,archive:b.archive},
            learner:quiz.audience?.[b.key]?.learnerId||(!b.archive&&state.students[b.key]?.learnerId)||b.key,
            previous:old,next:item,at:item.reviewedAt,revision:b.revision,reason:b.reason,proposals:b.proposals});
          Object.assign(item.reviews.at(-1),{by:event.by,reason:event.reason});
          item.reviewedBy=event.by;
          const patch=reviewPatch(ctxState(),b,'quiz',teacher,event);
          if(b.archive){
            const answers={...state.supplements?.[b.archive]?.answers,[b.key]:item};
            patch.supplements=Learning.withSupplement(ctxState(),b.archive,{answers});
          }else patch.quiz={...quiz,answers:{...quiz.answers,[b.key]:item}};
          saveRoom(ctxRoom(),{...ctxState(),...patch});
          Object.assign(ctxState(),patch);
          return send(res,200,{ok:true,score:item.score,total:item.total,reviewedAt:item.reviewedAt});
        }
        if(p==='/api/admin/workbench/page'){
          const page=Desk.queuePage(workDesk(getTeacher(req)),b);
          return send(res,200,{ok:true,...page});
        }
        if(p==='/api/admin/workbench'){
          const teacher=getTeacher(req),desk=workDesk(teacher);
          if(b.view)Desk.queuePage(desk,b.view); // Validate the view before applying the change.
          const patch=Desk.changeWork(ctxState(),desk,b);
          applyPatch({...patch,updatedAt:new Date().toISOString()});
          const next=workDesk(teacher);
          return send(res,200,{ok:true,...(b.view?Desk.queuePage(next,b.view):next)});
        }
        if(p==='/api/admin/tasks'){
          const tasks=saveTaskPlan(b);
          return send(res,200,{ok:true,count:tasks.length,tasks,revision:Assessment.taskVersion(ctxState())});
        }
        if(p==='/api/admin/hwcfg'){ requireValid(!state.tasks?.length&&state.config?.hwCount!==0,'请在「布置作业」中管理任务。',409); state.config.hwCount=Math.max(1,Math.min(6,Number(b.count)||6)); state.updatedAt=new Date().toISOString(); save(); return send(res,200,{ok:true,hwCount:hwCountOn()}); }
        if(p==='/api/admin/review'){ checkVersion(b.revision,Assessment.taskVersion(ctxState()));state.config=state.config||{}; state.config.reviewEnabled=!!b.open; state.updatedAt=new Date().toISOString(); save(); return send(res,200,{ok:true,reviewEnabled:reviewOn()}); }
        if(p==='/api/admin/hw'){ checkVersion(b.revision,Assessment.taskVersion(ctxState()));setHomeworkOpen(!!b.open); return send(res,200,{ok:true,hwOpen:state.config.hwOpen}); }
        if(p==='/api/admin/delsub'){
          const sub=state.submissions[b.key];
          requireValid(sub,'未找到提交记录',404);
          requireValid(Roles.allows(access(getTeacher(req),ctxRoom()),'manage'),'移入历史请联系负责人',403);
          checkVersion(b.revision,Assessment.submissionVersion(ctxState(),b.key),true);
          const [student,task]=b.key.split('||');
          const learner=state.students[student]?.learnerId;
          requireValid(sub.score?.total!=null,'作业尚待评审，请先评分或退回修改',409);
          requireValid(!Desk.extension(ctxState(),student,task)&&!Desk.reviewFor(ctxState(),state.students[student],task,sub),
            '仍有补交或复核安排，请先完成或撤回',409);
          requireValid(!learner||!(state.corrections||[]).some(x=>x.learnerId===learner&&!x.answeredAt),'该学员仍有核分请求，请先答复',409);
          archiveSubmission(b.key,sub,'removed');
          delete state.submissions[b.key];
          state.updatedAt=new Date().toISOString();
          save();return send(res,200,{ok:true});
        }
        if(p==='/api/admin/poll'){
          if(b.action==='stop'){ state.poll.active=false; save(); return send(res,200,{ok:true}); }
          beginPoll(b.question,b.options);
          return send(res,200,{ok:true});
        }
        if(p==='/api/admin/group'){ if(!groupsOn()) return send(res,400,{ok:false,error:'分组抽签已关闭'}); const k=keyOf(b.name,b.tail); const s=state.students[k]; if(!s) return send(res,404,{ok:false,error:'student not found'}); s.group=b.group||''; state.updatedAt=new Date().toISOString(); save(); return send(res,200,{ok:true}); }
        if(p==='/api/admin/perf')return send(res,200,{ok:true,perf:changeGroupScore(b.group,b.delta)});
        if(p==='/api/admin/model'){
          checkVersion(b.revision,publicModel().revision);
          const cfg=editedModel(b);
          if(b.action==='test'){
            requireValid(cfg.key,'请先填写 API Key');
            const r=await modelChat([{role:'user',content:'只回复两个字母 OK'}],256,false,cfg);
            if(!r.ok)return send(res,502,{ok:false,error:r.error});
            return send(res,200,{ok:true,reply:String(r.content).slice(0,40),ms:r.ms,model:r.model});
          }
          const existing=state.config?.model||{};
          const config={...state.config,model:{baseUrl:cfg.base,model:cfg.model,custom:true,apiKey:String(b.apiKey||'').trim()||existing.apiKey||'',revision:crypto.randomUUID()}};
          saveRoom(ctxRoom(),{...ctxState(),config});
          state.config=config;
          return send(res,200,{ok:true,room:ctxRoom(),model:publicModel()});
        }
        if(p==='/api/admin/score'){
          requireValid(reviewOn(),'作业评审已关闭');
          const score=Assessment.gradeHomework(ctxState(),b);
          const teacher=getTeacher(req),prev=state.submissions[b.key];
          const [person,taskId]=b.key.split('||');
          const checked=Assessment.basis(ctxState(),prev,taskId);
          const taskSnapshot=checked.unverified?{...checked,unverified:false,confirmedAt:score.at}:checked;
          requireValid(prev.score?.total==null||Rules.text(b.reason),'请填写本次调整的理由');
          const event=auditEvent({teacher,domain:'homework',record:{task:taskId,version:checked.versionNo||1,
            submitted:prev.id||Assessment.version([prev.at,prev.batch]),basis:Assessment.version(checked.rubric)},
            learner:state.students[person]?.learnerId||person,previous:prev.score,next:score,at:score.at,
            revision:b.revision||Assessment.submissionVersion(ctxState(),b.key),reason:b.reason,proposals:b.proposals});
          score.by=event.by;score.reason=event.reason;
          const reviews=prev.score?[...(prev.reviews||[]),{at:score.at,by:event.by,reason:event.reason,previous:prev.score}]:prev.reviews;
          const updated={...prev,taskSnapshot,score,reviews,manual:Array.isArray(b.manual)?b.manual:prev.manual||[]};
          const patch={...reviewPatch(ctxState(),b,'homework',teacher,event),
            ...Desk.closeHandoff(ctxState(),state.students[person]?.learnerId,taskId,updated,event.by),submissions:{...state.submissions,[b.key]:updated}};
          saveRoom(ctxRoom(),{...ctxState(),...patch});Object.assign(ctxState(),patch);
          return send(res,200,{ok:true,score,slot:reviewSlot(ctxState(),'homework',b.key,teacher),basis:taskSnapshot,
            revision:Assessment.submissionVersion(ctxState(),b.key)});
        }
        if(p==='/api/admin/reset'){
          if(b.scope==='poll'){archivePoll('cleared');state.poll={active:false,question:'',options:[],votes:{},startedAt:''};save();}
          else if(b.scope==='groups'){Object.values(state.students).forEach(s=>s.group='');save();}
          else{requireValid(b.scope==='all','请明确重置范围');cleanupRoom(b,true);}
          return send(res,200,{ok:true});
        }
      }
      return send(res,404,{ok:false,error:'no api'});
    }catch(e){
      if(e.status)return send(res,e.status,{ok:false,error:e.message});
      console.error('Classroom operation failed',e.code||e.name);
      return send(res,500,{ok:false,error:'课堂操作未完成，请刷新核对后重试'});
    }
  }
  if(p==='/assets/assessment.mp4'||p==='/assets/demo.mp4'){
    return sendFileStream(req,res,path.join(ROOT,p),path.basename(p),'video/mp4',false);
  }
  if(p==='/hw-setup'){ res.writeHead(302,{Location:'/ops'+(u.search||'')+'#tasks'}); return res.end(); }
  if(p==='/'){
    const t=getTeacher(req);
    if(t){ res.writeHead(302,{Location:'/home'}); return res.end(); }
    return send(res,200,fs.readFileSync(path.join(ROOT,'login.html')),'text/html; charset=utf-8');
  }
  serveStatic(res,p);
}
const server=http.createServer((req,res)=>requestCtx.run({},()=>{
  serve(req,res).catch(err=>{
    if(res.headersSent||res.destroyed){if(!res.writableEnded)res.end();return;}
    if(!err.status)console.error('Request failed',err.code||err.name);
    send(res,err.status||500,{ok:false,error:err.status?err.message:'系统无法处理当前请求，请核对场次和服务状态'});
  });
}));
function lanIPs(){ const out=[]; const nets=os.networkInterfaces(); for(const n of Object.keys(nets)){ for(const a of nets[n]||[]){ if(a.family==='IPv4'&&!a.internal) out.push(a.address); } } return out; }
server.listen(PORT,'0.0.0.0',4096,()=>{ console.log('camp server on http://0.0.0.0:'+PORT); console.log('LAN: '+lanIPs().map(ip=>'http://'+ip+':'+PORT).join('  ')); console.log('ROOT='+ROOT); });
