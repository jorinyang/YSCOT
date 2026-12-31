var API=(window.YSCOT_API||'');
var ROOM=(new URLSearchParams(location.search).get('room')||'').toUpperCase();
(function(){var f=window.fetch.bind(window);window.fetch=function(u,o){if(typeof u==='string'&&u.indexOf('/api/')===0&&ROOM&&u.indexOf('room=')<0)u+=(u.indexOf('?')>=0?'&':'?')+'room='+encodeURIComponent(ROOM);return f(u,o)}})();
var KEY='camp_live_v4_'+ROOM;
var inClass=false,joining=false,uploading=false,refreshId=0,refreshing=false;
var preview=new URLSearchParams(location.search).get('preview')==='1';
var me={name:'',tail:''};
var stateData=null,pollChoice=-1,lastPollId='',pending=[];
var hwToastTimer=null,quizToastId=null;
function showHwToast(msg,bad,paperId=null){
  const toast=$('hwToast');
  if(!toast)return;
  clearTimeout(hwToastTimer);
  quizToastId=paperId;
  toast.textContent=msg;
  toast.className='show'+(bad?' fail':'');
  hwToastTimer=setTimeout(()=>{toast.className='';quizToastId=null},4200);
}
function quizNotice(q){
  if(q.withheld)return '已交卷 · 待统一公布';
  if(q.pending)return '已交卷 · 简答题待讲师复核';
  return Number.isFinite(q.myScore)?'已交卷 · '+q.myScore+' / '+q.total+' 分':'已交卷';
}
function syncQuizNotice(q){
  if(quizToastId===null)return;
  const toast=$('hwToast');
  if(!q.submitted||q.id!==quizToastId){
    clearTimeout(hwToastTimer);
    toast.className='';toast.textContent='';quizToastId=null;
    return;
  }
  // Update the active notice in place. Polls must not restart its timer or live announcement.
  const message=quizNotice(q);
  if(toast.textContent!==message)toast.textContent=message;
}
var QUIZPICK_KEY='',quizPick={};
function loadDraft(qz){
  var next='camp_live_quiz_'+JSON.stringify([ROOM,me.name,me.tail,qz.id||qz.questions.map(function(q){return [q.id,q.q,q.options]})]);
  if(next===QUIZPICK_KEY)return;
  QUIZPICK_KEY=next;
  try{quizPick=JSON.parse(sessionStorage.getItem(next)||'{}')||{}}catch(e){quizPick={}}
}
function saveQuizPick(){try{sessionStorage.setItem(QUIZPICK_KEY,JSON.stringify(quizPick))}catch(e){}}
function isSafariDownload(){var ua=navigator.userAgent||'';return /Macintosh/.test(ua)&&/Safari/.test(ua)&&!/Chrome|Chromium|CriOS|Edg|OPR|Android/i.test(ua)}
function sleepMs(ms){return new Promise(function(r){setTimeout(r,ms)})}
async function safariRangeDownload(url,name){
  var head=await fetch(url,{method:'HEAD',cache:'no-store'});
  var size=Number(head.headers.get('Content-Length'))||0;
  if(!head.ok||!size)throw new Error('无法读取文件大小');
  var chunk=512*1024,parts=[],pos=0;
  while(pos<size){
    var end=Math.min(size-1,pos+chunk-1),blob=null,lastErr='';
    for(var attempt=0;attempt<3&&!blob;attempt++){
      try{
        var r=await fetch(url,{headers:{Range:'bytes='+pos+'-'+end},cache:'no-store'});
        if(r.status!==206&&r.status!==200)throw new Error('HTTP '+r.status);
        var b=await r.blob();
        if(r.status===200&&b.size===size){parts=[b];pos=size;break}
        if(b.size!==end-pos+1)throw new Error('分片长度不完整');
        blob=b;
      }catch(e){lastErr=e.message||'网络错误';await sleepMs(600)}
    }
    if(size&&pos>=size)break;
    if(!blob)throw new Error(lastErr||'分片下载失败');
    parts.push(blob);pos=end+1;
    showHwToast('正在下载 '+name+' '+Math.round(pos/size*100)+'%');
  }
  var out=new Blob(parts,{type:'application/octet-stream'});
  var a=document.createElement('a');var obj=URL.createObjectURL(out);
  a.href=obj;a.download=name;document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(obj);a.remove()},60000);
  showHwToast('下载完成：'+name);
}
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;
  if(!a||!isSafariDownload())return;
  e.preventDefault();
  safariRangeDownload(a.href,a.getAttribute('download')||'文件').catch(function(err){
    showHwToast('下载失败：'+err.message,true);
  });
});
function escHtml(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
var $=function(id){return document.getElementById(id)};
function valid(){return $('name').value.trim().length>=2&&/^[0-9]{4}$/.test($('tail').value.trim())}
function checkFields(){
  $('tail').value=$('tail').value.replace(/[^0-9]/g,'').slice(0,4);
  $('enter').disabled=joining||!valid();
}
$('entryForm').addEventListener('input',checkFields);
$('entryForm').addEventListener('submit',async function(event){
  event.preventDefault();
  if(joining||!valid())return;
  joining=true;
  me={name:$('name').value.trim(),tail:$('tail').value.trim()};
  $('joinError').textContent='';
  $('enter').firstElementChild.textContent='正在进入…';
  $('name').readOnly=$('tail').readOnly=true;
  checkFields();
  try{
    await YS.json(API+'/api/join',me);
    if(!preview&&ROOM)try{localStorage.setItem(KEY,JSON.stringify(me))}catch(e){}
    openMain();
  }catch(e){$('joinError').textContent=e.message}
  finally{
    joining=false;
    $('name').readOnly=$('tail').readOnly=false;
    $('enter').firstElementChild.textContent='进入课堂';
    checkFields();
  }
});
$('switchMe').onclick=function(){
  if(uploading)return;
  GTSC.confirm({title:'切换学员',message:pending.length?'离开后需要重新选择未提交的文件。':'已交记录会保留。切换后再次查看个人学习记录需向讲师领取查看码。',submitText:'切换学员',onConfirm:async function(){
    if(!preview)await YS.json(API+'/api/learning',{...me,action:'forget'});
    try{localStorage.removeItem(KEY)}catch(e){}
    var url=new URL(location.href);
    url.searchParams.delete('preview');
    url.hash='';
    history.replaceState(null,'',url.href);
    location.reload();
  }});
};
function loseEnrollment(message){
  inClass=false;
  try{
    const saved=JSON.parse(localStorage.getItem(KEY)||'{}');
    if(saved.name===me.name&&saved.tail===me.tail)localStorage.removeItem(KEY);
  }catch{}
  const banner=$('offline');
  banner.textContent=message;
  banner.classList.remove('hidden');
  const btn=document.createElement('button');
  btn.className='btn sm';btn.textContent='返回签到';
  btn.onclick=function(){
    const leave=()=>{const url=new URL(location.href);url.searchParams.delete('preview');url.hash='';history.replaceState(null,'',url.href);location.reload();};
    if(pending.length)GTSC.confirm({title:'返回签到',message:'未提交的附件需要重新选择，文字草稿按原身份暂存。',submitText:'返回签到',onConfirm:leave});
    else leave();
  };
  banner.append(btn);
  // Allow copying drafts. Do not send further actions under the previous identity.
  $('main').querySelectorAll('button,input,select,textarea').forEach(el=>{
    if(el===btn)return;
    if(el.matches('textarea,input[type=text]'))el.readOnly=true;
    else el.disabled=true;
  });
  banner.scrollIntoView({block:'start'});
  btn.focus({preventScroll:true});
}
YS.bindScope(()=>refresh());
async function refresh(background){
  if(!inClass||(background&&refreshing))return;
  refreshing=true;
  var id=++refreshId;
  try{
    var data=await YS.json(API+'/api/state?name='+encodeURIComponent(me.name)+'&tail='+encodeURIComponent(me.tail)+'&scope='+YS.scope());
    if(id!==refreshId)return;
    if(!data.me)throw Error('未找到课堂身份');
    stateData=data;
    $('offline').classList.add('hidden');
  }catch(e){
    if(id!==refreshId)return;
    if([400,404,409].includes(e.status))loseEnrollment(e.message);
    else $('offline').classList.remove('hidden');
    return;
  }finally{
    if(id===refreshId)refreshing=false;
  }
  render();
}
function updated(element, data){
  var signature=JSON.stringify(data);
  if(element.ysData===signature)return false;
  element.ysData=signature;
  return true;
}
function submittedTasks(){
  var m={};(stateData&&stateData.submissions||[]).forEach(function(s){m[s.task]=s});
  return m;
}
// Files stay in memory. Only text drafts are scoped to this tab, classroom, student and assignment.
const workDrafts=new Map(), batches=new Map();
function noteKey(id){return JSON.stringify(['yscot-work',ROOM,me.name,me.tail,id]);}
function noteFor(id){
  if(!workDrafts.has(id)){
    let value='';
    try{value=sessionStorage.getItem(noteKey(id))||'';}catch{}
    workDrafts.set(id,value);
  }
  return workDrafts.get(id);
}
function saveNote(id,value){
  workDrafts.set(id,value);
  try{
    if(value)sessionStorage.setItem(noteKey(id),value);
    else sessionStorage.removeItem(noteKey(id));
    return true;
  }catch{return false;}
}
function activeWork(){return stateData.tasks?.length?stateData.tasks:stateData.assignmentGuide||[];}
function workFiles(id){return pending.filter(x=>x.task===id);}
function hasDraft(id){return !!(noteFor(id).trim()||workFiles(id).length);}
function maySubmit(t){return !t.retired&&(stateData.hwOpen||!!t.extension);}
function pendingWork(){return activeWork().filter(t=>maySubmit(t)&&hasDraft(t.id));}
function renderWorkActions(){
  const n=pendingWork().length;
  $('hwPendingN').textContent=n;
  $('hwConfirm').disabled=uploading||!n;
  $('hwConfirm').hidden=!activeWork().some(maySubmit);
  if(!uploading&&!n)$('hwAction').textContent='确认提交';
}
function describeWork(id,sub){
  const files=workFiles(id);
  const draft=hasDraft(id);
  if(draft)return '待提交 · '+[noteFor(id).trim()?'文字':'',...files.map(x=>x.file.name)].filter(Boolean).join('、');
  if(!sub)return '尚未提交';
  return '已提交'+(sub.files?' · '+sub.files+' 个附件':' · 文字')+(sub.total==null?' · 待评':' · '+sub.total+(sub.max?' / '+sub.max:'')+' 分'+(sub.rate!=null?' · '+sub.rate+'%':''));
}
function reviewReceipt(sub){
  if(!sub)return '';
  return `<div class="work-receipt"><div class="small">${escHtml(sub.at)} 已收件${sub.versionNo?' · 第 '+sub.versionNo+' 版':''}${sub.replaced?' · 已替换上一稿':sub.replaced===false?' · 首次提交':''}${sub.feedback?' · 讲师反馈':''}</div>
    ${sub.receipt?`<div class="small">回执号 ${escHtml(sub.receipt)}</div>`:''}
    ${sub.summary?`<p class="work-summary"><b>正文摘录　</b>${escHtml(sub.summary)}</p>`:''}
    ${sub.attachments?.length?`<ul class="receipt-files">${sub.attachments.map(f=>`<li>${escHtml(f.name)} ${f.size!=null?' · '+Math.max(1,Math.ceil(f.size/1024))+' KB':''}</li>`).join('')}</ul>`:''}
    ${sub.feedback?`<p>${escHtml(sub.feedback)}</p>`:''}
    ${sub.items?.length?`<details><summary>查看分项得分</summary>${sub.items.map(x=>`<p><b>${escHtml(x.t)}　${escHtml(x.score)} / ${escHtml(x.pts)}</b> ${escHtml(x.reason||'')}</p>`).join('')}</details>`:''}</div>`;
}
function renderHw(){
  const submissions=submittedTasks(), open=!!stateData.hwOpen;
  const tasks=activeWork(), group=stateData.me?.group;
  const past=stateData.pastTasks||[];
  const recover=[...tasks,...past].filter(t=>hasDraft(t.id));
  const limited=!open&&tasks.some(maySubmit);
  const show=open||limited||stateData.submissions?.length||recover.length||stateData.older;
  $('workScope').hidden=!stateData.older&&stateData.scope!=='all';
  $('pastSummary').textContent=stateData.scope==='all'?'同一版只统计最后一次提交':'往期还有 '+stateData.older+' 份作业记录';
  $('hwCard').style.display=show?'':'none';
  if(!show)return;
  $('hwGroup').textContent=(group?group+' 组 · ':'')+tasks.filter(t=>submissions[t.id]).length+' / '+tasks.length+' 本轮已交';
  $('hwTitle').textContent=open?'提交作业':limited?'指定补交':'作业记录';
  $('workHint').textContent=limited?'全班收件已结束。仅标注了补交期限的任务可以再交一次。':open?'可写文字或添加附件，每项最多 12 个，每个不超过 25 MB。重交会替换该项的整份内容。':'提交已关闭，仍可查看已交作业与讲师反馈。';
  renderWorkActions();
  const list=$('hwList');
  if(!updated(list,[tasks,past,submissions,open,pending.map(x=>[x.task,x.file.name,x.file.size,x.file.lastModified]),uploading]))return;
  const opened=new Set(Array.from(list.querySelectorAll('details[open][data-keep]')).map(el=>el.dataset.keep));
  const previous=list.contains(document.activeElement)?document.activeElement:null;
  const caret=previous?.dataset.note?[previous.dataset.note,previous.selectionStart,previous.selectionEnd]:null;
  const keep=key=>opened.has(key)?'open':'';
  const retired=[...new Set([...Object.keys(submissions),...recover.map(t=>t.id)])]
    .filter(id=>!tasks.some(t=>t.id===id)).map(id=>{
      const old=past.find(t=>t.id===id);
      return {...old,id,title:'往期 · '+(old?.title||id),retired:true};
    });
  list.innerHTML=tasks.concat(retired).map((task,i)=>{
    const {id}=task, h=escHtml(id), files=workFiles(id);
    const sub=submissions[id],note=noteFor(id);
    if(!maySubmit(task)&&!sub&&!hasDraft(id))return '';
    const readOnly=!maySubmit(task);
    const newer=task.rootId&&tasks.find(t=>t.rootId===task.rootId&&t.id!==id);
    const draft=readOnly&&hasDraft(id)?`<div class="work-receipt" data-old-draft="${h}">
      <b>${task.retired?'旧版草稿':'未交草稿'} · 仅本标签页可见</b>
      ${note?`<textarea aria-label="未交正文" rows="3" readonly>${escHtml(note)}</textarea>`:''}
      ${files.length?`<p>${escHtml(files.map(x=>x.file.name).join('、'))} · 新版请重新选择附件</p>`:''}
      ${newer&&maySubmit(newer)&&note?`<button class="btn ghost sm" data-copy-note="${h}" data-to="${escHtml(newer.id)}">核对后复制到第 ${newer.versionNo} 版</button>`:''}
    </div>`:'';
    const pendingHere=hasDraft(id)&&!readOnly;
    const rubric=task.rubric||[],req=task.requirements||[];
    return `<article class="hw" data-work="${h}"><div class="info">
      <div class="work-name"><span>${String(i+1).padStart(2,'0')}</span><b>${escHtml(task.title)}${task.versionNo?' · 第 '+task.versionNo+' 版':''}</b>${task.pts?`<strong>${task.pts} 分</strong>`:''}</div>
      ${task.goal?`<p class="small"><b>学习目标　</b>${escHtml(task.goal)}</p>`:''}
      <p class="small">${escHtml(task.deliverable||'')}</p>
      ${task.retired?'':`<details class="work-brief" data-keep="brief-${h}" ${keep('brief-'+id)}><summary>任务要求与评分标准</summary>
        ${task.scenario?`<p>${escHtml(task.scenario)}</p>`:''}
        ${req.length?`<ol>${req.map(x=>`<li>${escHtml(x)}</li>`).join('')}</ol>`:''}
        ${task.acceptance?`<p><b>验收说明</b>${escHtml(task.acceptance)}</p>`:''}
        <div class="work-weights">${rubric.map(x=>`<span style="flex:${Number(x.pts)||1}"></span>`).join('')}</div>
        ${rubric.map(x=>`<div class="work-weight"><span>${escHtml(x.t)}</span><strong>${escHtml(x.pts)} 分</strong></div>`).join('')}
        </details>`}</div>
      <span class="stat ${pendingHere?'pending':sub?'ok':''}">${escHtml(describeWork(id,sub))}</span>
      ${readOnly?'':`<label class="pick btn sm">${YS.icon('plus')}${files.length?'再加附件':sub?'重新提交':'添加附件'}<input aria-label="${escHtml(task.title)} 添加附件" type="file" multiple data-hw="${h}" ${uploading?'disabled':''}></label>`}
      ${task.extension?`<div class="work-receipt work-return"><b>${task.extension.replace?'退回修改':'补交机会'} · ${escHtml(new Date(task.extension.until).toLocaleString('zh-CN',{hour12:false}))} 前</b><p>${escHtml(task.extension.reason)}</p>
      <p>${open?'全班仍可提交，期限仅用于额外补交。':'本次可补交一次。'}${task.extension.replace?'重交前原稿和已评分数保留。':''}</p></div>`:''}
      ${reviewReceipt(sub)}${draft}
      ${readOnly?'':`${files.map((x,j)=>`<div class="work-file"><span>${escHtml(x.file.name)} · ${Math.max(1,Math.ceil(x.file.size/1024))} KB</span><button data-unstage="${h}" data-index="${j}" class="undo" ${uploading?'disabled':''}>移除</button></div>`).join('')}
      <details class="work-writing" data-keep="text-${h}" ${note||keep('text-'+id)?'open':''}>
        <summary>${YS.icon('edit')} 写作业或补充说明</summary>
        <textarea data-note="${h}" rows="4" maxlength="8000" placeholder="直接在这里作答，也可说明附件中的重点" aria-label="${escHtml(task.title)} 正文" ${uploading?'disabled':''}>${escHtml(note)}</textarea>
        <div class="work-foot"><span class="small" data-draft-status>${note?note.length+' 字 · 已暂存':'文字仅暂存在当前标签页'}</span>
        <button class="btn sm ghost" data-outline="${h}" ${uploading?'disabled':''}>插入提纲</button></div>
      </details>`}
    </article>`;
  }).join('');
  if(caret&&!uploading){
    const active=Array.from(list.querySelectorAll('[data-note]')).find(x=>x.dataset.note===caret[0]);
    if(active){active.focus({preventScroll:true});active.setSelectionRange(caret[1],caret[2]);}
  }
}
$('hwList').addEventListener('input',ev=>{
  const el=ev.target, id=el.dataset.note;
  if(!id||uploading)return;
  const saved=saveNote(id,el.value), card=el.closest('[data-work]'),sub=submittedTasks()[id];
  const stat=card.querySelector('.stat');
  stat.className='stat '+(hasDraft(id)?'pending':sub?'ok':'');
  stat.textContent=describeWork(id,sub);
  card.querySelector('[data-draft-status]').textContent=el.value.length+' / 8000 · '+(saved?'已暂存':'离开后将丢失');
  renderWorkActions();
});
$('hwList').addEventListener('change',ev=>{
  const inp=ev.target,task=inp.dataset.hw;
  if(!task||uploading)return;
  const files=Array.from(inp.files||[]);inp.value='';
  if(!files.length)return;
  if(files.some(x=>!x.size||x.size>25*1024*1024))return showHwToast('请选择非空文件，每个不超过 25 MB',true);
  const prev=workFiles(task);
  const selected=new Map(files.map(x=>[x.name,x]));
  if(selected.size!==files.length)return showHwToast('所选文件有重名，请更名后再添加',true);
  const replacing=prev.filter(x=>selected.has(x.file.name));
  if(files.length+prev.length-replacing.length>12)return showHwToast('每份作业最多 12 个附件',true);
  if(replacing.length){
    pending=pending.filter(x=>!replacing.includes(x));
    showHwToast('已用新选择的文件更新 '+replacing.length+' 个同名待交附件');
  }
  for(const file of files)pending.push({task,file});
  renderHw();YS.pop($('hwPendingN'));
});
$('hwList').addEventListener('click',ev=>{
  const el=ev.target.closest('button');
  if(!el||uploading)return;
  const {unstage,index,outline,copyNote,to}=el.dataset;
  if(copyNote){
    const dest=activeWork().find(t=>t.id===to);
    if(!dest||!maySubmit(dest))return;
    if(noteFor(to).trim())return showHwToast('新版已有正文，已保留。请手动复制需要的部分。',true);
    GTSC.confirm({title:'核对新版要求',message:[dest.title+' · '+dest.pts+' 分',...(dest.requirements||[]),dest.deliverable,
      '只复制文字，不会自动提交。请核对评分标准并重新选择附件。'].filter(Boolean).join('\n'),
      submitText:'复制到新版草稿',onConfirm:()=>{
        if(noteFor(to).trim()||!activeWork().some(t=>t.id===to))return showHwToast('新版内容有变化，请重新核对',true);
        saveNote(to,noteFor(copyNote));$('hwList').ysData='';renderHw();
        [...$('hwList').querySelectorAll('[data-note]')].find(x=>x.dataset.note===to)?.focus();
      }});
    return;
  }
  if(unstage){
    const file=workFiles(unstage)[Number(index)];
    pending=pending.filter(x=>x!==file);renderHw();
  }
  if(outline){
    const input=el.closest('details').querySelector('textarea'),task=activeWork().find(t=>t.id===outline);
    const labels=task.requirements?.length?task.requirements:['目标','做法','结果与依据','改进计划'];
    const outlineText=labels.map((s,i)=>(i+1)+'. '+s+'\n').join('\n');
    if(input.value.includes(outlineText))return showHwToast('提纲已经插入');
    if(input.value.length+outlineText.length+1>8000)return showHwToast('正文空间不足，请先精简',true);
    input.value+=(input.value?'\n':'')+outlineText;
    input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
  }
});
$('quizSubmit').addEventListener('click',async function(){
  var qz=stateData&&stateData.quiz; if(!qz||!qz.active||qz.submitted)return;
  const draftKey=QUIZPICK_KEY;
  var answers={};
  qz.questions.forEach(function(q){answers[q.id]=String(quizPick[q.id]||'').trim()});
  var empty=qz.questions.filter(function(q){return !answers[q.id]}).length;
  GTSC.confirm({title:'提交答卷',message:(empty?'还有 '+empty+' 题未作答。':'已完成全部 '+qz.questions.length+' 题。')+'交卷后无法更改。',submitText:'确认交卷',onConfirm:async function(){
    var btn=$('quizSubmit');
    if(btn.disabled)return;
    btn.disabled=true;btn.textContent='正在交卷…';
    try{
      var d=await YS.json(API+'/api/quiz/submit',{name:me.name,tail:me.tail,paperId:qz.id,answers:answers});
      try{sessionStorage.removeItem(draftKey)}catch(e){}
      if(QUIZPICK_KEY===draftKey)quizPick={};
      // A newer round (or a released result) may already have arrived through polling.
      const latest=stateData?.quiz;
      if(inClass&&latest?.id===qz.id){
        showHwToast(quizNotice(latest.submitted?latest:{...d,myScore:d.score}),false,qz.id);
      }
      await refresh();
    }finally{btn.disabled=false;btn.textContent='提交答卷'}
  }});
});
$('buzzBtn').addEventListener('click',async function(){
  if(!stateData||!stateData.buzz||!stateData.buzz.running||this.disabled)return;
  this.disabled=true;
  this.setAttribute('aria-busy','true');
  try{
    var d=await YS.json(API+'/api/buzz',{name:me.name,tail:me.tail,round:stateData.buzz.round||0});
    if(d.won)YS.pop(this);
  }catch(e){showHwToast(e.message,true)}
  finally{this.removeAttribute('aria-busy');await refresh()}
});
$('hwConfirm').addEventListener('click',function(){
  const tasks=pendingWork();
  if(!tasks.length||uploading)return;
  const before=submittedTasks();
  const revision=stateData.tasksVersion;
  const queue=tasks.map(t=>({id:t.id,title:t.title+' · 第 '+(t.versionNo||1)+' 版',prior:before[t.id]?.revision||'',files:workFiles(t.id),text:noteFor(t.id).trim()}));
  const summary=queue.map(x=>x.title+' · '+[x.text?'文字':'',x.files.length?x.files.map(f=>f.file.name).join('、'):''].filter(Boolean).join('和')).join('\n');
  const replaces=queue.some(x=>x.prior);
  GTSC.confirm({title:'提交 '+tasks.length+' 份作业',message:summary+(replaces?'\n\n重交会替换该项原有正文和全部附件，原评分将归档，新作业需重新评审。':''),submitText:'确认提交',
    onConfirm:()=>{uploadFiles(queue,revision);}});
});
// A retry can reuse a receipt only for the same text and the same selected files.
// Files with identical names, timestamps and sizes may contain different bytes.
function submissionBatch(id,text,files){
  const prior=batches.get(id);
  if(prior && prior.text===text && prior.files.length===files.length &&
    prior.files.every((file,i)=>file===files[i].file))return prior.batch;
  const batch=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
  files.forEach(f=>delete f.token);
  batches.set(id,{batch,text,files:files.map(f=>f.file)});
  return batch;
}
async function uploadFiles(queue,taskRevision){
  if(uploading)return;
  uploading=true;$('switchMe').disabled=true;renderHw();
  const failed=[];
  try{
    for(const [i,item] of queue.entries()){
      const {id,prior,text,files}=item;
      const label='正在提交第 '+(i+1)+' / '+queue.length+' 份';
      $('hwAction').textContent=label;
      const batch=submissionBatch(id,text,files);
      try{
        for(const [j,x] of files.entries()){
          if(x.token)continue;
          $('hwAction').textContent=label+' · 附件 '+(j+1)+'/'+files.length;
          const q=new URLSearchParams({name:me.name,tail:me.tail,task:id,filename:x.file.name,batch,staged:'1'});
          const r=await fetch(API+'/api/upload?'+q,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:x.file});
          const result=await r.json().catch(()=>null);
          if(!r.ok||!result?.token)throw Error(result?.error||'附件上传中断');
          x.token=result.token;
        }
        await YS.json(API+'/api/homework',{name:me.name,tail:me.tail,task:id,text,batch,tokens:files.map(x=>x.token),revision:prior,taskRevision});
        pending=pending.filter(x=>x.task!==id);
        saveNote(id,'');batches.delete(id);
      }catch(error){
        if(error.status===410)batches.delete(id);
        failed.push(error.message);
      }
    }
  }finally{
    uploading=false;$('switchMe').disabled=false;
    $('hwAction').textContent=failed.length?'重试提交':'确认提交';
    await refresh();renderHw();
  }
  const count=queue.length-failed.length;
  if(failed.length)showHwToast('已提交 '+count+' 份，另有 '+failed.length+' 份未成功。'+(failed[0]==='Failed to fetch'?'请检查网络后重试。':failed[0]),true);
  else{showHwToast('已提交 '+count+' 份作业');YS.cascade($('hwList').querySelectorAll('.work-receipt'));}
}
function classroomTime(){
  const t=YSLessonClock.read(stateData?.timer);
  const clock=$('workshopTime');
  if(!clock)return;
  clock.hidden=t.status==='idle';
  const text=t.label+' · '+t.clock;
  if(clock.textContent!==text)clock.textContent=text;
}
setInterval(classroomTime,500);
function render(){
  if(!stateData||!stateData.me)return;
  $('courseClosed').hidden=!stateData.closed;
  var m=stateData.me;
  $('mName').textContent=m.name;$('mTail').textContent='尾号 '+m.tail;
  var groupsOn=stateData.groupsEnabled!==false;
  var _groupMax=Math.max(1,Math.min(10,Number(stateData&&stateData.groupMax)||3));
  if($('groupRule'))$('groupRule').textContent='抽签每组最多 '+_groupMax+' 人，讲师可另行调整。';
  YS.change($('gScore'),Math.round(10*Number(groupsOn?(m.groupScore||m.score||0):(m.individualScore||0)))/10);
  if($('gScoreLabel'))$('gScoreLabel').textContent=groupsOn?'小组积分':'个人积分';
  var drawBtn=$('drawBtn'); if(drawBtn)drawBtn.style.display=groupsOn&&!stateData.closed?'':'none';
  var gt=$('groupTitle'); if(gt)gt.textContent=groupsOn?'我的小组':'我的计分';
  if(!groupsOn){
    $('groupNone').classList.add('hidden');$('groupGot').classList.remove('hidden');
    $('gLetter').textContent='个'; $('gText').innerHTML='<b>个人计分</b><br />已评作业 '+m.hwScore+' + 考试 '+(m.quizScore??'—')+(stateData.scope==='all'?' · 全部轮次':'');
  }else if(m.group){
    $('groupNone').classList.add('hidden');$('groupGot').classList.remove('hidden');
    YS.change($('gLetter'),m.group);
    $('gText').innerHTML='你是 <b>'+escHtml(m.group)+' 组 · '+m.groupMembers+' 人</b>'+(m.overLimit?'（抽签上限 '+_groupMax+' 人）':'')+'<br />表现 '+m.groupPerf+' + 全组作业 '+m.groupHomework+(stateData.scope==='all'?' · 全部轮次':'')+'<br />个人 '+m.individualScore+' 分 · 作业 '+m.hwScore+'，考试 '+(m.quizPending?'待阅':m.quizScore??'—');
  }else{$('groupNone').classList.remove('hidden');$('groupGot').classList.add('hidden')}
  var rl=stateData.roll||{};
  var rcard=$('rollCard');
  if(rcard){ rcard.classList.toggle('hidden',!rl.active); if(rl.active){ $('rollMsg').innerHTML=rl.selected?'<span style="color:var(--lime);font-size:24px">请回答</span>':'请关注 <b style="color:var(--lime)">'+escHtml(rl.name||'被抽中学员')+'</b>'; } }
  var mc=$('matCard');
  if(mc){
    var mshow=!!(stateData.materialOpen&&stateData.materials&&stateData.materials.length);
    mc.classList.toggle('hidden',!mshow);
    if(mshow&&updated($('matList'),stateData.materials)){ $('matCount').textContent=stateData.materials.length+' 份'; $('matList').innerHTML=stateData.materials.map(function(f){var ext=/^https?:/i.test(f.url);var href=f.url;if(!ext){try{var u=new URL(f.url,location.origin);var nm=u.searchParams.get('name'),rm=u.searchParams.get('room')||ROOM;if(nm&&rm)href='/__material_dl/'+encodeURIComponent(rm)+'/'+encodeURIComponent(nm);}catch(e){}}return '<div style="padding:4px 0"><a href="'+escHtml(href)+'" '+(ext?'target="_blank" rel="noopener"':'download="'+escHtml(f.name)+'"')+'>'+escHtml(f.name)+'</a></div>'}).join(''); }
  }
  var qz=stateData.quiz||{active:false};
  syncQuizNotice(qz);
  var showQuiz=!!(qz.active||qz.submitted);
  $('quizCard').classList.toggle('hidden',!showQuiz);
  if(!qz.active||qz.submitted)$('quizProgress').hidden=true;
  if(showQuiz&&qz.submitted){
    $('quizMeta').textContent=qz.active?'已提交':'考试已结束';
    $('quizSubmit').style.display='none';
    if(updated($('quizList'),[qz.id,qz.pending,qz.active,qz.myScore,qz.withheld,qz.feedback])){
      const mark=qz.withheld?'待公布':qz.pending?'待阅卷':`${qz.myScore}<small> / ${qz.total}</small>`;
      const feedback=qz.feedback?.length?`<details class="exam-feedback"><summary>逐题查看 · ${qz.feedback.length} 道</summary>
        ${qz.feedback.map(x=>`<section><div class="work-name"><b>${x.no}. ${escHtml(x.question)}</b><strong>${x.score} / ${x.max}</strong></div>
          <p>你的作答　${escHtml(x.answer||'未作答')}</p>${x.feedback?`<p>讲师反馈　${escHtml(x.feedback)}</p>`:''}</section>`).join('')}</details>`:'';
      $('quizList').innerHTML=`<div class="exam-receipt"><span>${qz.withheld?'统一公布成绩':qz.pending?'简答题待讲师确认':'本次考试得分'}</span><b>${mark}</b></div>${feedback}`;
      YS.reveal($('quizList'));
    }
    $('quizMsg').textContent=qz.withheld?'已收到答卷，成绩将在讲师公布后显示。':qz.pending?'答卷已提交，讲师完成复核后会显示成绩。':qz.active?'答卷已提交，收卷后可查看分项得分。':'答卷已提交，成绩已保存。';
  }else if(qz.active){
    $('quizMeta').textContent='共 '+qz.questions.length+' 题 · 满分 '+qz.total;
    loadDraft(qz);
    if(qz.recordOpen)requestAnimationFrame(()=>trackVisibleExam(qz.id));
    if(updated($('quizList'),[qz.questions,qz.submitted,QUIZPICK_KEY])){
      var qh='';
      var escH=function(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')};
      qz.questions.forEach(function(q,i){
        qh+='<div class="q-item" data-q="'+escH(q.id)+'" data-paper="'+escH(qz.id)+'"><div class="qt"><span class="qn">'+(i+1)+'</span>'+escH(q.q)+'（'+q.score+' 分）</div>';
        var pk=quizPick[q.id]||'';
        if(q.type==='choice'){
          (q.options||[]).forEach(function(o,j){
            var L=String.fromCharCode(65+j);
            qh+='<label class="q-opt"><input type="radio" name="r-'+escH(q.id)+'" value="'+L+'" '+(pk===L?'checked ':'')+(qz.submitted?'disabled':'')+' /><span>'+L+'. '+escH(o)+'</span></label>';
          });
        }else if(q.type==='judge'){
          qh+='<label class="q-opt"><input type="radio" name="r-'+escH(q.id)+'" value="对" '+(pk==='对'?'checked ':'')+(qz.submitted?'disabled':'')+' /><span>对</span></label>'
            +'<label class="q-opt"><input type="radio" name="r-'+escH(q.id)+'" value="错" '+(pk==='错'?'checked ':'')+(qz.submitted?'disabled':'')+' /><span>错</span></label>';
        }else if(q.type==='blank'){
          qh+='<p class="small">'+(q.numeric?'数字作答 · 容差 ±'+escH(q.numeric.tolerance)+(q.numeric.unit?' · 单位 '+escH(q.numeric.unit)+'（可省略）':''):'文字作答 · 请注意大小写和前导零')+'</p>';
          qh+='<input type="text" data-blank="'+escH(q.id)+'" value="'+escH(pk)+'" '+(qz.submitted?'disabled':'')+' maxlength="5000" aria-label="第 '+(i+1)+' 题答案" placeholder="填写答案" />';
        }else{
          qh+='<textarea data-short="'+escH(q.id)+'" '+(qz.submitted?'disabled':'')+' maxlength="5000" aria-label="第 '+(i+1)+' 题答案" placeholder="写出结论、依据和过程">'+escH(pk)+'</textarea>';
        }
        qh+='</div>';
      });
      // WebKit may keep edited controls when the next paper has identical markup.
      $('quizList').replaceChildren();
      $('quizList').innerHTML=qh;
      updateProgress();
    }
    $('quizSubmit').style.display=qz.submitted?'none':'block';
    $('quizMsg').textContent='提交后不可修改。客观题自动判分，已作答的简答题由讲师复核。';
  }
  var bz=stateData.buzz||{};
  $('buzzCard').classList.toggle('hidden',!bz.enabled);
  if(bz.enabled){
    var bb=$('buzzBtn');
    bb.className='buzzbtn'+(bz.winner?' done':(bz.running?' run':''));
    bb.disabled=!!bz.winner||!bz.running||bb.hasAttribute('aria-busy');
    $('buzzMsg').textContent=bz.winner?((bz.won===true)?'你抢到了！':'已被 '+bz.winner+' 抢到'):(bz.running?'点按钮抢答':'等讲师开始');
  }
  var wso=!!(stateData&&stateData.workshopOpen);
  var cd=stateData&&stateData.card;
  const ac=$('activeCard');
  if(updated(ac,cd)){
    ac.innerHTML=cd?`<div class="live-action">
      <div class="small">${escHtml(cd.type||'行动卡')}</div><b>${escHtml(cd.theme)}</b>
      <p>${escHtml(cd.content)}</p><span class="small">${escHtml(cd.attrs||'')}</span>
      ${(cd.files||[]).map(([label,name])=>`<a href="/materials/${encodeURIComponent(name)}" download>${escHtml(label)}</a>`).join('')}
      </div>`:'<p class="small">等待讲师推送行动卡或场景卡</p>';
    if(cd)YS.reveal(ac);
  }
  classroomTime();
  $('wsHeadMeta').textContent=cd?'已推送':wso?'待推送':'';
  $('wsCard').classList.toggle('hidden',!wso&&(!stateData.timer||stateData.timer.status==='idle'));
  var p=stateData.poll||{};
  $('pollCard').classList.toggle('hidden',!p.active||!!p.voted);
  if(p.active&&!p.voted){
    var signature=JSON.stringify([p.roundId,p.startedAt,p.question,p.options]);
    if(lastPollId!==signature){
      lastPollId=signature;pollChoice=-1;
      $('pollQuestion').textContent=p.question;
      $('pollOptions').innerHTML=p.options.map(function(o,i){
        return '<button class="opt" data-opt="'+i+'" aria-pressed="false"><i>'+String.fromCharCode(65+i)+'</i><span>'+escHtml(o)+'</span>'+YS.icon('check')+'</button>';
      }).join('');
      YS.cascade($('pollOptions').children);
    }
    syncVote();
  }else{lastPollId='';pollChoice=-1}
  renderHw();
  syncNav();
}
function syncNav(){
  var names={buzzCard:'抢答',rollCard:'点名',pollCard:'投票',groupCard:'积分',quizCard:'答题',matCard:'素材',wsCard:'工作坊',hwCard:'交作业'};
  var visible=Object.keys(names).filter(function(id){return $(id).getClientRects().length});
  var nav=$('quick');
  if(!updated(nav,visible)){activityChanged();return;}
  nav.hidden=visible.length<3;
  nav.innerHTML=visible.map(function(id){return '<a href="#'+id+'">'+names[id]+'</a>'}).join('');
  visible.forEach(function(id){
    if(!$(id).wasOpen)YS.reveal($(id));
    $(id).wasOpen=true;
  });
  Object.keys(names).filter(function(id){return !visible.includes(id)}).forEach(function(id){$(id).wasOpen=false});
  markActivity();
}
var activityFrame=0;
function markActivity(){
  activityFrame=0;
  var nav=$('quick');
  if(nav.hidden||!nav.firstElementChild)return;
  var current=nav.firstElementChild;
  var bottom=window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-2;
  Array.from(nav.children).forEach(function(link){
    var section=$(link.hash.slice(1));
    if(section&&(bottom||section.getBoundingClientRect().top<=Math.max(100,window.innerHeight*.24)))current=link;
  });
  if(current.getAttribute('aria-current')==='location')return;
  nav.querySelectorAll('[aria-current]').forEach(function(link){link.removeAttribute('aria-current')});
  current.setAttribute('aria-current','location');
  if(current.offsetLeft<nav.scrollLeft||current.offsetLeft+current.offsetWidth>nav.scrollLeft+nav.clientWidth)
    nav.scrollTo({left:current.offsetLeft-(nav.clientWidth-current.offsetWidth)/2,behavior:YS.reduce.matches?'auto':'smooth'});
}
function activityChanged(){if(!activityFrame)activityFrame=requestAnimationFrame(markActivity)}
addEventListener('scroll',activityChanged,{passive:true});
addEventListener('resize',activityChanged);
if(window.ResizeObserver)new ResizeObserver(activityChanged).observe($('main'));
function syncVote(){
  var busy=$('voteBtn').hasAttribute('aria-busy');
  Array.from($('pollOptions').children).forEach(function(item,i){
    item.setAttribute('aria-pressed',String(i===pollChoice));
    item.disabled=busy;
  });
  $('voteBtn').disabled=busy||pollChoice<0;
}
$('pollOptions').onclick=function(e){
  var btn=e.target.closest('[data-opt]');
  if(!btn||btn.disabled)return;
  pollChoice=Number(btn.dataset.opt);
  syncVote();
  YS.pop(btn.firstElementChild);
};
function updateProgress(){
  var qz=stateData&&stateData.quiz;
  if(!qz||qz.submitted||!qz.active)return;
  var answered=qz.questions.filter(function(q){return String(quizPick[q.id]||'').trim()}).length;
  $('quizProgress').hidden=false;
  $('quizProgress').textContent='已作答 '+answered+' / '+qz.questions.length;
  $('quizProgress').style.setProperty('--progress',(100*answered/Math.max(qz.questions.length,1))+'%');
}
function rememberPick(e){
  var t=e.target;
  const quiz=stateData?.quiz;
  // Removing a focused field may fire change after the new draft is loaded.
  if(!quiz?.active||quiz.submitted||t.closest('.q-item')?.dataset.paper!==String(quiz.id??''))return;
  var id=t.name&&t.name.indexOf('r-')===0?t.name.slice(2):t.dataset.blank||t.dataset.short;
  if(id){quizPick[id]=t.value;saveQuizPick();updateProgress()}
}
let sendingOpen=false;
function trackVisibleExam(id){
  if(document.hidden||sendingOpen||stateData?.quiz?.id!==id||!stateData.quiz.recordOpen)return;
  const q=$('quizList').querySelector('.q-item');
  if(!q)return;
  const r=$('quizList').getBoundingClientRect();
  if(!r.height||r.top>=innerHeight||r.bottom<=0)return;
  sendingOpen=true;
  YS.json(API+'/api/quiz/open',{name:me.name,tail:me.tail,paperId:id}).then(()=>{
    if(stateData?.quiz?.id===id)stateData.quiz.recordOpen=false;
  }).catch(()=>{}).finally(()=>{sendingOpen=false;});
}
$('quizList').addEventListener('change',rememberPick);
$('quizList').addEventListener('input',rememberPick);
function openMain(){
  if(inClass)return;
  inClass=true;
  $('gate').classList.add('hidden');$('main').classList.remove('hidden');
  $('mName').textContent=me.name;
  $('mTail').textContent='尾号 '+me.tail;
  YS.reveal($('main'),1);
  refresh();
  setInterval(function(){if(!document.hidden)refresh(true)},3000);
  document.addEventListener('visibilitychange',function(){if(!document.hidden)refresh()});
  window.addEventListener('online',refresh);
}
$('drawBtn').addEventListener('click',async function(){
  if(this.disabled)return;
  this.disabled=true;this.textContent='抽取中…';
  try{
    var d=await YS.json(API+'/api/draw',me);
    showHwToast('已加入 '+d.group+' 组');
    await refresh();
    YS.pop($('gLetter'));
  }catch(e){showHwToast(e.message,true)}
  finally{this.disabled=false;this.textContent='抽取我的小组'}
});
$('voteBtn').addEventListener('click',async function(){
  if(pollChoice<0||this.disabled)return;
  this.setAttribute('aria-busy','true');this.textContent='提交中…';syncVote();
  try{
    await YS.json(API+'/api/vote',{name:me.name,tail:me.tail,choice:pollChoice,roundId:stateData.poll.roundId});
    showHwToast('投票成功，结果将在大屏公布');
    $('pollCard').classList.add('hidden');
  }catch(e){
    var errors={'already voted':'本轮已经投过票了','no active poll':'本轮投票已结束','bad choice':'请重新选择投票选项'};
    showHwToast(errors[e.message]||e.message,true);
  }finally{
    this.removeAttribute('aria-busy');this.textContent='确认投票';
    syncVote();await refresh();
  }
});
$('roomCode').textContent=ROOM;
$('roomTag').hidden=!ROOM;
YS.json(API+'/api/screen').then(function(d){
  var title=d.title||'欢迎进入课堂';
  $('roomTitle').textContent=$('roomFoot').textContent=title;
  document.title=title+' · 学员课堂';
}).catch(function(){});
try{
  var raw=ROOM&&localStorage.getItem(KEY);
  var stored=JSON.parse(raw||(!ROOM&&localStorage.getItem('camp_live_v3'))||'{}');
  $('name').value=stored.name||'';$('tail').value=stored.tail||'';
  if(raw&&valid()&&!preview){me={name:$('name').value,tail:$('tail').value};openMain()}
}catch(e){}
if(preview){$('name').value='学员';$('tail').value='0000'}
checkFields();
if(preview)$('enter').click();
if(!inClass)YSWave($('wave'),true);
