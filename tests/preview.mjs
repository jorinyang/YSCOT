// Isolated, loopback-only fixture. Never loads accounts, uploads or settings from an existing installation.
import fs from 'node:fs';
import os from 'node:os';
import Rules from '../templates/assessment-rules.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'templates');
const port = Number(process.argv[2] || 18761);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Expected a local preview port');
const openOnWindows=process.argv.includes('--open')&&process.platform==='win32';
const url='http://127.0.0.1:'+port;
function openPreview(){
  execFile('explorer.exe',[url+'/login?local=1'],{windowsHide:true},()=>{});
}
let alreadyRunning=false;
if(openOnWindows){
  const existing=await fetch(url+'/api/screen?room=K7P2',{redirect:'error',signal:AbortSignal.timeout(2000)})
    .then(r=>r.json()).catch(()=>null);
  if(existing?.room==='K7P2'&&existing.title==='AI 办公实战课'){
    openPreview();
    // No second demo process or duplicate set of temporary data.
    alreadyRunning=true;
  }
}
if(!alreadyRunning)await runPreview();

async function runPreview(){
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yscot-demo-'));
  const root = path.join(temp, 'app');
  process.on('exit', () => {
    if (path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith('yscot-demo-'))
      fs.rmSync(temp, {recursive:true,force:true,maxRetries:2});
  });
  process.once('SIGINT',()=>process.exit(0));
  process.once('SIGTERM',()=>process.exit(0));
  const data = path.join(temp, 'fixture');
  fs.mkdirSync(root);
  // Copy only the web distribution. Never read a deployment's data directory.
  for (const dir of ['', 'course', 'materials', 'assets', 'course-package-template']) {
    fs.mkdirSync(path.join(root,dir), {recursive:true});
    for (const file of fs.readdirSync(path.join(src,dir),{withFileTypes:true})) {
      if (!file.isFile() || file.name.startsWith('.')) continue;
      if (dir==='' && !/\.(?:html|css|js|mjs)$/.test(file.name)) continue;
      if (dir==='course' && !/\.(?:html|css|js)$/.test(file.name)) continue;
      fs.copyFileSync(path.join(src,dir,file.name),path.join(root,dir,file.name));
    }
  }

  // Run the same handlers with temporary storage and a loopback listener.
  const entry = path.join(root, 'server.mjs');
  let source = fs.readFileSync(entry, 'utf8');
  function replaceOnce(from, to) {
    if (source.split(from).length !== 2) throw Error('Review the fixture adapter for ' + from);
    source = source.replace(from, () => to);
  }
  replaceOnce("const DATA_DIR = path.join(__dirname, 'data');", 'const DATA_DIR = '+JSON.stringify(data)+';');
  // Simulated invited staff only exist in this isolated temporary application.
  // Use the normal local login and room policy, including live directory changes.
  replaceOnce("const t={id:'local',name:'本地讲师',role:'admin'};",
    "const t=b.fixtureStaff?loadTeachers().find(x=>x.id===b.fixtureStaff&&['assistant','viewer'].includes(x.role)):{id:'local',name:'本地讲师',role:'admin'};if(!t)return send(res,400,{ok:false});");
  const listener = source.split(/\r?\n/).filter(line=>line.startsWith("server.listen(PORT,'0.0.0.0',"));
  if (listener.length!==1) throw Error('Review the preview listener for this server version');
  replaceOnce(listener[0], "server.listen(PORT,'127.0.0.1',4096,()=>console.log('YSCOT local preview ready at http://127.0.0.1:'+PORT+'/login?local=1'));");
  fs.writeFileSync(entry, source);
  for (const name of Object.keys(process.env)) {
    if (/^(DINGTALK_|DEEPSEEK_|MCP_|PUBLIC_URL|ALIYUN_|OSS_|SESSION_SECRET|LOCAL_TEACHER_PASSWORD)/.test(name)) delete process.env[name];
  }
  Object.assign(process.env, {
    PORT: String(port), REQUIRE_AUTH: '1', SESSION_SECRET: crypto.randomUUID(),
    LOCAL_TEACHER_PASSWORD: 'demo', DEEPSEEK_BASE: 'http://127.0.0.1:1'
  });
  const now = new Date();
  function day(offset) {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
  }
  function save(dir, name, obj) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
  }

  const preset = {id:'topic1',question:'你最想把哪项工作交给 AI？',options:['整理会议纪要','分析业务数据','撰写项目方案','制作演示文稿']};
  function seed(code, project, offset, province, city, size, active = false) {
    const dir=path.join(data,'rooms',code);
    save(dir,'room.json',{title:project,project,owner:'local',city,province,date:day(offset),createdAt:now.toISOString(),files:[]});
    const students={}, votes={}, answers={}, submissions={};
    const groups={};
    ['星火','潮汐','云帆','极光','远山','青松','银河'].forEach((name,i) => {
      groups['ABCDEFG'[i]]={name,perf:[92,76,84,69,54,48,46][i]};
    });
    for(let i=0;i<size;i++){
      const name='学员 '+String(i+1).padStart(2,'0'),tail=String(1000+i);
      const key=name+'|'+tail;
      students[key]={name,tail,group:'ABCDEFG'[i%7],votes:i<48?1:0,buzzes:0,joinedAt:now.toISOString()};
      if(i<48) votes[key]=i<20?0:i<34?1:i<43?2:3;
      if(i<45) answers[key]={at:now.toISOString(),score:100-(i%14)*4,total:100,answers:[]};
      if(i<36) submissions[key+'||T'+(i<15?1:i<26?2:i<33?3:4)]={text:'课堂练习示例',at:now.toISOString(),files:[],score:i<27?{total:14-i%6,override:14-i%6}:null};
    }
    // One older room still lacks submission snapshots to exercise the manual check.
    if(size===60)for(const [key,sub] of Object.entries(submissions)){
      const task=Rules.taskList({hwCount:4}).find(t=>key.endsWith('||'+t.id));
      sub.taskSnapshot=task;
    }
    const question={id:'demo-q',type:'choice',q:'协作前应该先明确什么？',options:['任务目标','文件颜色'],answer:'A',score:100};
    save(dir,'state.json',{
      students,groups,submissions,
      config:{hwOpen:active,screenView:'data',screenDataTab:active?'poll':'base',groupsEnabled:true,groupMax:10,hwCount:4,wsMinutes:8,reviewEnabled:true,materialOpen:active},
      poll:{...preset,active,votes,startedAt:now.toISOString()},
      votePresets:[preset,{id:'topic2',question:'接下来想体验哪个场景？',options:['文档协作','表格分析','演示设计']}],
      cards:[{id:'card1',theme:'拆解一项重复工作',type:'行动卡',content:'列出输入、步骤和验收标准，再请同组伙伴检查。'}],
      quiz:{bank:{choice:[question],judge:[],blank:[],short:[]},paper:size?{active:false,at:now.toISOString(),questions:[question]}:null,answers,config:{mode:'random',counts:{choice:1,judge:0,blank:0,short:0},scores:{choice:100,judge:0,blank:0,short:0}}}
    });
  }
  seed('K7P2','AI 办公实战课',0,'浙江省','杭州市',60,true);
  seed('D8N4','业务流程自动化工作坊',2,'广东省','深圳市',0);
  seed('H2S7','团队知识库搭建与应用',6,'江苏省','南京市',0);
  seed('Q4T8','一线管理者的数据分析课',-4,'上海市','上海市',32);
  seed('B9M3','AI 辅助方案写作',-8,'浙江省','宁波市',24);
  if(process.argv.includes('--showcase')){
    const {renderCoursePackage}=await import(pathToFileURL(path.join(root,'course-render.mjs')).href);
    const dir=path.join(data,'rooms','K7P2');
    const room=JSON.parse(fs.readFileSync(path.join(dir,'room.json'),'utf8'));
    const pkg=path.join(data,'packages','pkg-workshop');
    const title='AI 办公实战课', subtitle='工作坊 · 从一件小事开始';
    const course={title,subtitle,sections:[
      {type:'cover',title:'让 AI 接手一件重复工作',text:'从上周做了三次以上的事情里，选一件开始。'},
      {type:'bullets',title:'先交代清楚任务',items:['输入来自哪里？','哪些步骤需要人工判断？','如何检查交付结果？']},
      {type:'quote',title:'小组互评',text:'如果换一个人接手，他知道怎样才算完成吗？'}
    ]};
    const meta={id:'pkg-workshop',title,createdAt:now.toISOString()};
    const html=renderCoursePackage(meta,course);
    save(pkg,'meta.json',meta);
    save(pkg,'course.json',course);
    save(pkg,'quiz.json',{choice:[{q:'协作前先明确什么？',options:['任务目标','文件颜色'],answer:'A'}],judge:[],short:[],blank:[]});
    save(pkg,'homework.json',[{title:'给同伴一份工作说明',scenario:'整理一场例会',requirements:['列出原始材料','标出需核实的内容'],deliverable:'一页工作说明',acceptance:'同伴能独立执行'}]);
    save(pkg,'materials.json',[{title:'任务说明模板',content:'输入材料、执行步骤、验收方式'}]);
    fs.writeFileSync(path.join(pkg,'index.html'),html);
    fs.mkdirSync(path.join(dir,'uploads'),{recursive:true});
    const contents=[
      ['课堂练习.pptx',fs.readFileSync(path.join(here,'fixtures','classroom.pptx'))],
      ['讨论引导页.html',Buffer.from(html)],
      ['课堂练习说明.txt',Buffer.from('请写下输入、执行步骤和验收方式，再请同伴检查。')]
    ];
    for(const [name,buf] of contents){
      const type=name.split('.').pop();
      const stored='example-'+name;
      fs.writeFileSync(path.join(dir,'uploads',stored),buf);
      room.files.push({name,stored,type,size:buf.length,at:now.toISOString(),released:true,batch:0,...(type==='pptx'?{pages:3}:{})});
    }
    save(dir,'room.json',room);
  }
  console.log('Synthetic classroom K7P2 · local-only passphrase: demo');
  await import(pathToFileURL(entry).href);
  if(openOnWindows)openPreview();
}
