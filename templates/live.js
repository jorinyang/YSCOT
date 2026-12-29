var API=(window.YSCOT_API||'');
var ROOM=(new URLSearchParams(location.search).get('room')||'').toUpperCase();
(function(){var f=window.fetch.bind(window);window.fetch=function(u,o){if(typeof u==='string'&&u.indexOf('/api/')===0&&ROOM&&u.indexOf('room=')<0)u+=(u.indexOf('?')>=0?'&':'?')+'room='+encodeURIComponent(ROOM);return f(u,o)}})();
var MAT='/materials/';
var KEY='camp_live_v4_'+ROOM;
var inClass=false,joining=false,uploading=false,refreshId=0,refreshing=false;
var preview=new URLSearchParams(location.search).get('preview')==='1';
var me={name:'',tail:''};
var stateData=null,pollChoice=-1,lastPollId='',pending=[];
var hwToastTimer=null;
function showHwToast(msg,bad){var t=document.getElementById('hwToast');if(!t)return;t.textContent=msg;t.className='show'+(bad?' fail':'');clearTimeout(hwToastTimer);hwToastTimer=setTimeout(function(){t.className=''},4200);}
var QUIZPICK_KEY='',quizPick={};
function loadDraft(qz){
  var next='camp_live_quiz_'+JSON.stringify([ROOM,me.name,me.tail,qz.questions.map(function(q){return [q.id,q.q,q.options]})]);
  if(next===QUIZPICK_KEY)return;
  QUIZPICK_KEY=next;
  try{quizPick=JSON.parse(sessionStorage.getItem(next)||'{}')||{}}catch(e){quizPick={}}
}
function saveQuizPick(){try{sessionStorage.setItem(QUIZPICK_KEY,JSON.stringify(quizPick))}catch(e){}}
var WS=[
 {t:'T1 活动策划方案',p:'20 分',inp:'需求要点 + 往期方案',act:'框架生成 / 内容填充 / 风险审查',out:'可送审方案',ok:'六要素齐全、可执行',files:[['T1 任务简报','t1-brief.md']]},
 {t:'T2 表格协作',p:'20 分',inp:'报名表 / 对账表等原始表',act:'清洗 / 校验 / 统计 / 透视',out:'干净数据 + 汇总表',ok:'数值可复核',files:[['T2 报名表示例','t2-sample.csv'],['T2 规则卡','t2-rules.md']]},
 {t:'T3 汇报与推介 PPT',p:'15 分',inp:'素材包（《目标剧目》等）',act:'结构生成 / 文案精炼 / 排版',out:'成稿 PPT',ok:'叙事线清晰、可直接讲',files:[['T3 素材包','t3-pack.md']]},
 {t:'T4 对外宣传',p:'10 分 + 加分',inp:'活动素材 + 参考片',act:'选题 / 脚本 / 分镜 /（成片）',out:'宣传物料包',ok:'符合传播逻辑',files:[['T4 任务卡','t4-brief.md'],['T4 参考素材','t4-reference.md']]},
 {t:'T5 项目协作',p:'15 分',inp:'项目信息、人员、资料',act:'建项目 / 拆任务 / 排期 / 归档',out:'项目工作台',ok:'责任到人、进度可视',files:[['T5 任务简报','t5-brief.md'],['T5 项目信息','t5-info.md']]},
 {t:'T6 对外核对',p:'20 分',inp:'多方账目与资料',act:'交叉比对 / 差异定位',out:'对账差异报告',ok:'差异全找到、口径清楚',files:[['T6 核对规则','t6-rules.md'],['T6 结算单 A','t6-settlement-a.csv'],['T6 结算单 B','t6-settlement-b.csv']]}
];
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
var HWS=[
 {id:'T1',no:1,title:'1 号作业：方案文档',hint:'方案 md / json / html 文件',accept:'.md,.json,.html,.htm'},
 {id:'T2',no:2,title:'2 号作业：结果表格',hint:'结果表格 xlsx，或 md / json / html 文件',accept:'.xlsx,.xls,.md,.json,.html,.htm'},
 {id:'T3',no:3,title:'3 号作业：汇报与推介',hint:'PPTX / HTML，或 md / json 文件',accept:'.pptx,.html,.htm,.md,.json'},
 {id:'T4',no:4,title:'4 号作业：宣传物料包',hint:'ZIP 压缩包，或 md / json / html 文件',accept:'.zip,.md,.json,.html,.htm'},
 {id:'T5',no:5,title:'5 号作业：项目截图',hint:'截图，或 md / json / html 文件',accept:'image/jpeg,image/png,.md,.json,.html,.htm',multiple:true},
 {id:'T6',no:6,title:'6 号作业：对账情况报告',hint:'对账报告 md / json / html 文件',accept:'.md,.json,.html,.htm'}
];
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
  GTSC.confirm({title:'切换学员',message:pending.length?'离开后需要重新选择未提交的文件。':'已提交的记录会保留在当前学员名下。',submitText:'切换学员',onConfirm:function(){
    try{localStorage.removeItem(KEY)}catch(e){}
    var url=new URL(location.href);
    url.searchParams.delete('preview');
    url.hash='';
    history.replaceState(null,'',url.href);
    location.reload();
  }});
};
async function refresh(background){
  if(!inClass||(background&&refreshing))return;
  refreshing=true;
  var id=++refreshId;
  try{
    var data=await YS.json(API+'/api/state?name='+encodeURIComponent(me.name)+'&tail='+encodeURIComponent(me.tail));
    if(id!==refreshId)return;
    if(!data.me)throw Error('未找到课堂身份');
    stateData=data;
    $('offline').classList.add('hidden');
  }catch(e){
    if(id===refreshId)$('offline').classList.remove('hidden');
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
function renderHw(){
  var qa=$('questsAsset');
  var key='quests_'+(stateData.room||'')+'_'+(stateData.tasksVersion||0);
  if(stateData.tasksCount&&stateData.hwOpen&&qa.dataset.quests!==key){
    qa.dataset.quests=key;
    var cached;
    try{cached=localStorage.getItem(key)}catch(e){}
    if(cached){qa.innerHTML=cached}
    else fetch('/api/room/asset?name=quests').then(function(r){return r.ok?r.text():''}).then(function(html){
      if(qa.dataset.quests!==key)return;
      try{if(html)localStorage.setItem(key,html)}catch(e){}
      qa.innerHTML=html;
    }).catch(function(){delete qa.dataset.quests});
  }else if(!stateData.tasksCount){qa.textContent='';delete qa.dataset.quests}
  if(stateData&&stateData.tasks&&stateData.tasks.length){
    HWS=stateData.tasks.map(function(t,i){return {id:t.id,no:i+1,title:(i+1)+' 号作业：'+t.title,hint:t.deliverable||'按题目要求提交',accept:'.md,.txt,.json,.html,.htm,.docx,.pdf,.pptx,.xlsx,.zip,.png,.jpg,.jpeg'}});
  }
  var subs=submittedTasks();
  var open=!!(stateData&&stateData.hwOpen);
  $('hwCard').style.display=open?'':'none';
  if(!open)return;
  var _grp=stateData&&stateData.me&&stateData.me.group;
  var _groupsOn=!(stateData&&stateData.groupsEnabled===false);
  $('hwGroup').textContent=_grp?('我的小组 '+_grp):(_groupsOn?'未分组':'个人提交');
  $('hwTitle').textContent=(_grp?(_grp+' 小组 · '):(_groupsOn?'':'个人 · '))+'作业提交';
  var _hwLimit=Math.max(1,Math.min(6,Number(stateData&&stateData.hwCount)||6));
  $('hwPendingN').textContent=pending.length;
  $('hwConfirm').disabled=uploading||!pending.length;
  if(!updated($('hwList'),[HWS,_hwLimit,subs,pending.map(function(x){return [x.task,x.file.name,x.file.size]}),uploading]))return;
  $('hwList').innerHTML=HWS.slice(0,_hwLimit).map(function(h){
    var s=subs[h.id];
    var count=s?(Array.isArray(s.files)?s.files.length:Number(s.files)||0):0;
    var p=pending.find(function(x){return x.task===h.id});
    var sc=s&&s.total>0?' · 得分 '+s.total:'';
    var stat=p?('待提交 · '+escHtml(p.file.name)):(count?'已上传 '+count+' 个'+sc:'未上传');
    return '<div class="hw"><div class="info"><b>'+escHtml(h.title)+'</b><div class="small">'+escHtml(h.hint)+'</div></div>'+
      '<span class="stat'+(p?' pending':(count?' ok':''))+'">'+stat+'</span>'+
      '<label class="pick btn sm">'+(p||count?'更换文件':'选择文件')+'<input aria-label="'+escHtml(h.title)+'" type="file" data-hw="'+escHtml(h.id)+'" accept="'+escHtml(h.accept)+'" '+(uploading?'disabled':'')+'></label>'+
      (p&&!uploading?'<button class="undo" data-unstage="'+escHtml(h.id)+'">移除待交文件</button>':'')+'</div>';
  }).join('');
  [].slice.call(document.querySelectorAll('[data-hw]')).forEach(function(inp){inp.addEventListener('change',function(){stageFiles(inp)})});
}
$('hwList').onclick=function(e){
  var target=e.target.closest('[data-unstage]');
  if(!target||uploading)return;
  pending=pending.filter(function(x){return x.task!==target.dataset.unstage});
  renderHw();
};
function stageFiles(inp){
  if(uploading)return;
  var files=inp.files;if(!files||!files.length)return;
  if(files[0].size>25*1024*1024){inp.value='';showHwToast('文件超过 25 MB，请重新选择',true);return}
  var task=inp.getAttribute('data-hw');
  pending=pending.filter(function(x){return x.task!==task});
  for(var i=0;i<files.length;i++)pending.push({task:task,file:files[i]});
  renderHw();
  YS.pop($('hwPendingN'));
}
$('quizSubmit').addEventListener('click',async function(){
  var qz=stateData&&stateData.quiz; if(!qz||!qz.active||qz.submitted)return;
  var answers={};
  qz.questions.forEach(function(q){answers[q.id]=String(quizPick[q.id]||'').trim()});
  var empty=qz.questions.filter(function(q){return !answers[q.id]}).length;
  GTSC.confirm({title:'提交答卷',message:(empty?'还有 '+empty+' 题未作答。':'已完成全部 '+qz.questions.length+' 题。')+'交卷后无法更改。',submitText:'确认交卷',onConfirm:async function(){
    var btn=$('quizSubmit');
    if(btn.disabled)return;
    btn.disabled=true;btn.textContent='正在交卷…';
    try{
      var d=await YS.json(API+'/api/quiz/submit',{name:me.name,tail:me.tail,answers:answers});
      quizPick={};
      try{sessionStorage.removeItem(QUIZPICK_KEY)}catch(e){}
      showHwToast('已交卷 · '+d.score+' / '+d.total+' 分');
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
  if(!pending.length||uploading)return;
  var names=pending.map(function(x){return x.task+' · '+x.file.name}).join('\n');
  GTSC.confirm({title:'提交 '+pending.length+' 个文件',message:names+'\n\n同一项作业将以这次提交的文件为准。',submitText:'确认提交',onConfirm:function(){uploadFiles()}});
});
async function uploadFiles(){
  if(uploading)return;
  uploading=true;
  var failed=[],batch=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  $('switchMe').disabled=true;
  renderHw();
  for(var i=0;i<pending.length;i++){
    $('hwAction').textContent='正在提交 '+(i+1)+' /';
    var x=pending[i];
    try{
      var q=new URLSearchParams({name:me.name,tail:me.tail,task:x.task,filename:x.file.name,batch:batch});
      var r=await fetch(API+'/api/upload?'+q,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:x.file});
      if(!r.ok||!(await r.json()).ok)throw Error();
    }catch(e){failed.push(x)}
  }
  var done=pending.length-failed.length;
  pending=failed;
  uploading=false;
  $('switchMe').disabled=false;
  $('hwAction').textContent='确认提交';
  renderHw();
  await refresh();
  if(failed.length)showHwToast('已提交 '+done+' 个，另有 '+failed.length+' 个未成功。请检查后重试。',true);
  else showHwToast('已提交 '+done+' 个文件');
}
function renderWs(){
  var _wsLimit=Math.max(1,Math.min(6,Number(stateData&&stateData.hwCount)||6));
  $('wsList').innerHTML=WS.slice(0,_wsLimit).map(function(w){
    return '<div class="ws"><div class="ws-h"><b>'+w.t+'</b><span class="pill">'+w.p+'</span></div>'+
      '<div class="ws-row"><b>输入</b><span>'+w.inp+'</span></div>'+
      '<div class="ws-row"><b>动作</b><span>'+w.act+'</span></div>'+
      '<div class="ws-row"><b>产物</b><span>'+w.out+'</span></div>'+
      '<div class="ws-row"><b>验收线</b><span>'+w.ok+'</span></div>'+
      (w.files&&w.files.length?('<div class="ws-files">'+w.files.map(function(f){return '<a href="'+MAT+f[1]+'" download>'+f[0]+'</a>'}).join('')+'</div>'):'')+'</div>';
  }).join('');
}
function render(){
  if(!stateData||!stateData.me)return;
  var m=stateData.me;
  $('mName').textContent=m.name;$('mTail').textContent='尾号 '+m.tail;
  var groupsOn=stateData.groupsEnabled!==false;
  var _groupMax=Math.max(1,Math.min(10,Number(stateData&&stateData.groupMax)||3));
  if($('groupRule'))$('groupRule').textContent=_groupMax+'人一组，抽到的字母就是你的组，全天不变。';
  YS.change($('gScore'),Math.round(10*Number(groupsOn?(m.groupScore||m.score||0):(m.individualScore||0)))/10);
  if($('gScoreLabel'))$('gScoreLabel').textContent=groupsOn?'小组积分':'个人积分';
  var drawBtn=$('drawBtn'); if(drawBtn)drawBtn.style.display=groupsOn?'':'none';
  var gt=$('groupTitle'); if(gt)gt.textContent=groupsOn?'我的小组':'我的计分';
  if(!groupsOn){
    $('groupNone').classList.add('hidden');$('groupGot').classList.remove('hidden');
    $('gLetter').textContent='个'; $('gText').innerHTML='<b>个人计分</b><br />答题 + 作业';
  }else if(m.group){
    $('groupNone').classList.add('hidden');$('groupGot').classList.remove('hidden');
    YS.change($('gLetter'),m.group);
    $('gText').innerHTML='你是 <b>'+escHtml(m.group)+' 组</b><br />'+_groupMax+'人一组，成果一起算分';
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
  var showQuiz=!!(qz.active||qz.submitted);
  $('quizCard').classList.toggle('hidden',!showQuiz);
  if(!qz.active||qz.submitted)$('quizProgress').hidden=true;
  if(showQuiz&&!qz.active&&qz.submitted){
    $('quizList').ysData='';
    // 考试已结束：只展示最终得分
    $('quizMeta').textContent='考试已结束';
    $('quizList').innerHTML='<div style="text-align:center;padding:18px 0">'
      +'<div style="font-size:12px;color:var(--muted);letter-spacing:.08em;margin-bottom:8px">在线考试得分</div>'
      +'<div style="font-size:40px;font-weight:700;color:var(--amber-l);line-height:1.1">'+(qz.myScore!=null?qz.myScore:0)
      +'<span style="font-size:18px;color:var(--muted);font-weight:400"> / '+qz.total+'</span></div>'
      +'</div>';
    $('quizSubmit').style.display='none';
    $('quizMsg').textContent='以上是你的最终得分，记录已保存在课程系统里。';
  } else if(qz.active){
    $('quizMeta').textContent=qz.submitted?('已提交 · 得分 '+qz.myScore+' / '+qz.total):('共 '+qz.questions.length+' 题 · 满分 '+qz.total);
    loadDraft(qz);
    if(updated($('quizList'),[qz.questions,qz.submitted,QUIZPICK_KEY])){
      var qh='';
      var escH=function(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')};
      qz.questions.forEach(function(q,i){
        qh+='<div class="q-item" data-q="'+escH(q.id)+'"><div class="qt"><span class="qn">'+(i+1)+'</span>'+escH(q.q)+'（'+q.score+' 分）</div>';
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
          qh+='<input type="text" data-blank="'+escH(q.id)+'" value="'+escH(pk)+'" '+(qz.submitted?'disabled':'')+' placeholder="填写答案" />';
        }else{
          qh+='<textarea data-short="'+escH(q.id)+'" '+(qz.submitted?'disabled':'')+' placeholder="用自己的话回答，尽量覆盖参考答案的要点">'+escH(pk)+'</textarea>';
        }
        qh+='</div>';
      });
      $('quizList').innerHTML=qh;
      updateProgress();
    }
    $('quizSubmit').style.display=qz.submitted?'none':'block';
    $('quizMsg').textContent=qz.submitted?'答卷已提交，等待讲师汇总。':'提交后不可修改；客观题自动判分，简答题按与参考答案的匹配度评分。';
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
  var ac=document.getElementById('activeCard');
  if(ac&&updated(ac,cd)){ ac.innerHTML=cd?('<div style="border:1px solid rgba(203,247,78,.4);border-radius:12px;padding:10px 12px;background:rgba(203,247,78,.06)"><div class="small" style="color:#CBF74E">'+escHtml((cd.type||'行动卡'))+'</div><b style="font-size:15px">'+escHtml(cd.theme)+'</b><div class="small" style="margin-top:6px;white-space:pre-wrap">'+escHtml((cd.content||''))+'</div>'+(cd.attrs?'<div class="small muted" style="margin-top:6px">'+escHtml(cd.attrs)+'</div>':'')+'</div>'):''; }
  var hasCard=!!cd;
  var wsh=document.getElementById('wsHeadTitle'), wsm=document.getElementById('wsHeadMeta'), wsn=document.getElementById('wsHint'), wsl=document.getElementById('wsList');
  if(wsh)wsh.textContent=hasCard?'工作坊场景':'工作坊任务卡';
  if(wsm)wsm.textContent=hasCard?'讲师已推送卡片':Math.min(6,Number(stateData.hwCount)||6)+' 项任务';
  if(wsn)wsn.style.display=hasCard?'none':'';
  if(wsl)wsl.style.display=hasCard?'none':'';
  $('wsCard').classList.toggle('hidden',!wso);
  if(wso&&!hasCard&&updated(wsl,stateData.hwCount))renderWs();
  var p=stateData.poll||{};
  $('pollCard').classList.toggle('hidden',!p.active||!!p.voted);
  if(p.active&&!p.voted){
    var signature=JSON.stringify([p.startedAt,p.question,p.options]);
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
  if(!updated(nav,visible))return;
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
  var id=t.name&&t.name.indexOf('r-')===0?t.name.slice(2):t.dataset.blank||t.dataset.short;
  if(id){quizPick[id]=t.value;saveQuizPick();updateProgress()}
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
    await YS.json(API+'/api/vote',{name:me.name,tail:me.tail,choice:pollChoice});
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
