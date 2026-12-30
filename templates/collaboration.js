// This script is loaded only on staff pages. All shared links lead to /flow.
window.YSTeamFlow=(()=>{
  'use strict';
  const $=id=>document.getElementById(id),{icon,escape:e}=YS;
  const params=new URLSearchParams(location.search),room=(params.get('room')||params.get('code')||'ROOM0').toUpperCase();
  const code=encodeURIComponent(room),route='/api/admin/collaboration?room='+code;
  const privatePage=document.documentElement.dataset.private==='true';
  const path='/collaboration?room='+code;
  const names={signed:'已签到',absent:'应到未签到',notGrouped:'未分组',unvoted:'未投票',quizReceived:'已交卷',
    quizMissing:'已签到未交卷',quizPending:'待阅答卷',quizGraded:'已评答卷',workReceived:'已交作业',
    workMissing:'已发未交作业',workPending:'本轮待评',feedback:'已有评语',noFeedback:'尚无评语',extended:'补交中',assigned:'已分派作业',mine:'分派给我的作业'};
  const actions={assign:'分派',claim:'接手',release:'释放分派',complete:'确认交接',resume:'重新打开',
    roster:'更新应到名单',clearRoster:'移除应到名单',finish:'确认结束本场',reopen:'重新开启本场'};
  const unit=k=>['signed','absent','notGrouped','unvoted','quizMissing'].includes(k)?'人':'份';
  const stamp=at=>new Date(at).toLocaleString('zh-CN',{hour12:false});
  const link=(k,step)=>path+'&list='+k+'#'+step;
  function stats(d,compact){
    const items=[['signed','prepare/6'],['quizReceived','exam/4'],['quizMissing','exam/4'],['quizPending','exam/6'],['workPending','homework/5'],['mine','homework/5']];
    return items.map(([key,hash])=>{
      const value=!d.stats.hasExam&&key.startsWith('quiz')?'—':d.counts[key];
      const attr=compact?`a href="${link(key,hash)}"`:`button type="button"`;
      return `<${attr} data-list="${key}" data-attention="${value>0&&['quizPending','mine','workPending'].includes(key)}">
        <span>${names[key]}</span><b>${value}</b> ${icon('arrow')}</${compact?'a':'button'}>`;
    }).join('');
  }
  function update(el,html){
    if(el.lastHTML===html)return;
    const active=el.contains(document.activeElement)?document.activeElement:null;
    const index=active?[...el.querySelectorAll('button,a')].indexOf(active):-1;
    el.lastHTML=html;el.innerHTML=html;
    if(index>=0)el.querySelectorAll('button,a')[index]?.focus({preventScroll:true});
  }
  function summary(){
    const box=$('roomPulse');
    if(!box)return;
    let loading=false;
    async function refresh(){
      if(loading||document.hidden)return;
      loading=true;
      try{
        const d=await YS.json(route+'&view=summary');
        update(box,`<div class="relay-title"><h2>本场协作 <span>${d.closed?'已结束':d.stats.examPhase}</span></h2>
          <a class="ys-link" id="roomBoard" href="${path}">${d.todo?'待交接 '+d.todo+' 项 · ':''}打开协作图 ${icon('arrow')}</a></div>
          <div class="relay-stats">${stats(d,true)}</div>`);
        $('mobileInvite').disabled=$('enlarge').disabled=!!d.closed;
        $('qrHeader').querySelector('h2').textContent=d.closed?'本场已结束 · 原学员可查记录':'扫码加入课堂';
        const link=$('invite').querySelector('[data-copy=join]');
        if(link)link.hidden=!!d.closed;
        box.hidden=false;
      }catch(err){
        box.hidden=false;update(box,`<a href="${path}" class="ys-link">本场协作暂未更新，重新查看 ${icon('arrow')}</a>`);
      }finally{loading=false;}
    }
    refresh();setInterval(refresh,12000);
    document.addEventListener('visibilitychange',refresh);
  }
  if(!privatePage)return {summary};

  let data,activeKey='',story,pause=()=>{},serial=0,first=true;
  const top=document.createElement('section');
  top.id='liveBoard';top.setAttribute('aria-label','本场运营进度');
  top.innerHTML=`<div class="relay-title"><h2 id="relayTitle">本场协作　${e(room)}</h2>
    <div class="relay-tools"><span id="flowState" role="status">同步中</span>
      <button id="boardRefresh" class="btn sm ghost">${icon('refresh')} 刷新</button>
      <button id="myHandoffs" class="btn sm">我的交接</button>
      <button id="finishSession" class="btn sm ghost" hidden>核对结课</button></div></div>
    <div class="relay-stats" id="relayStats"></div><div id="liveIssues"></div>`;
  $('stories').before(top);
  const panel=document.createElement('section');
  panel.id='handoff';panel.setAttribute('aria-label','本步交接');
  $('detail').before(panel);
  const tray=document.createElement('dialog');
  tray.id='relayList';tray.setAttribute('aria-labelledby','trayHeading');
  tray.innerHTML=`<div class="relay-title"><h2 id="trayHeading"></h2><button class="btn ghost" data-tray-close aria-label="关闭清单">${icon('close')}</button></div>
    <div id="trayTools"></div><div id="trayBody"></div><div id="trayFoot"></div>`;
  document.body.append(tray);
  const ops=(key,filter='')=>'/ops?room='+code+filter+'#'+key;
  const destinations={signed:ops('students'),notGrouped:ops('groups'),unvoted:ops('interact'),
    quizReceived:ops('quiz/review'),quizMissing:ops('quiz/review','&exam=missing'),quizGraded:ops('quiz/review','&exam=graded'),
    quizPending:ops('quiz/review','&exam=pending'),workReceived:ops('hw/intake','&work=sent'),workMissing:ops('hw/intake','&work=missing'),
    workPending:ops('hw/intake','&work=pending'),feedback:ops('hw/feedback','&work=feedback'),noFeedback:ops('hw/feedback','&work=scored'),
    extended:ops('hw/intake','&work=extended'),assigned:ops('hw/intake','&work=assigned'),mine:ops('hw/intake','&work=mine')};
  const listButton=k=>`<button class="btn sm ghost" data-list="${k}">${names[k]} · ${data.counts[k]} ${unit(k)}</button>`;
  const viewerAction=(k,text)=>`<a class="btn sm primary" href="${e(destinations[k])}" target="_blank" rel="noopener">${text} ${icon('upRight')}</a>`;
  const act=(key,label)=>`<button class="btn sm ${key==='complete'?'primary':'ghost'}" data-step-action="${key}">${label||actions[key]}</button>`;

function openList(k){
    if(!data||!Object.hasOwn(names,k))return;
    pause();
    $('trayHeading').textContent=names[k]+' · '+data.counts[k]+' '+unit(k);
    $('trayTools').innerHTML='<input aria-label="筛选清单" type="search" id="listFilter" placeholder="查找姓名、尾号、小组或任务">';
    const rows=data.lists[k];
    const draw=()=>{
      const needle=$('listFilter').value.trim().toLowerCase();
      const visible=rows.filter(x=>[x.name,x.tail,x.group,x.info].join(' ').toLowerCase().includes(needle));
      $('trayBody').innerHTML=visible.map(x=>`<div class="relay-person"><strong>${e(x.name)}　<span>${e(x.tail)}</span></strong><span>${x.group?e(x.group)+' 组':''}</span><span>${e(x.info||names[k])}</span></div>`).join('')||
        `<div class="ys-empty">${!data.stats.hasExam&&k.startsWith('quiz')?'尚未发卷':needle?'没有匹配的记录':'当前没有此类记录'}</div>`;
    };
    $('listFilter').oninput=draw;draw();
    $('trayFoot').innerHTML=`<p>${k==='absent'?'应到名单与当前签到按姓名及尾号核对。未签到不代表已确认缺勤。':
      k.startsWith('quiz')?'本轮按发卷记录统计，旧场次未记录分配时按当前签到核对。':'清单按打开时的场次记录显示。'}</p>${destinations[k]?viewerAction(k,'进入处理页面'):''}`;
    showTray();
  }
  function showTray(){
    pause();if(!tray.open)tray.showModal();
    $('trayBody').scrollTop=0;YS.reveal(tray);
  }
  function myItems(){
    $('trayHeading').textContent=data.manager?'团队交接':'我的交接';
    $('trayTools').innerHTML=`<div class="relay-tools">${listButton('mine')}${data.manager?listButton('assigned'):''}</div>`;
    const pending=data.todo.map(k=>data.steps[k]);
    $('trayBody').innerHTML=`<h3>待处理步骤 · ${pending.length}</h3>${pending.map(s=>`<a class="relay-event" data-jump="${s.key}" href="#${s.key}"><b>${e(s.title)}　·　${e(s.who)}</b><span>${e(s.count)}　${e(s.note)}</span></a>`).join('')||
      '<p>暂无明确分派的步骤。可在流程图选择合适的步骤接手。</p>'}
      <h3>交接记录</h3>${data.events.map(x=>`<div class="relay-event"><b>${e(x.by.name)} · ${actions[x.action]} ${e(x.title||'')}${x.to&&x.action==='assign'?' → '+e(x.to.name):''}</b>
      <span>${e(stamp(x.at))} ${x.count!=null?' · '+e(x.count):''}</span>${x.note?`<p>${e(x.note)}</p>`:''}</div>`).join('')||'<p>暂无记录</p>'}`;
    $('trayFoot').innerHTML='<p>展示'+(data.manager?'本场':'与你相关的')+'最近 30 条交接。评阅作业后，分派清单会自动更新。</p>';
    showTray();
  }
  async function apply(body,message){
    if(sending)throw Error('请等待上一次交接完成');
    sending=true;serial++;
    try{
      const d=await YS.json(route,body);
      receive(d);
      if(message)YS.notice(message);
    }finally{sending=false;}
  }
  function editStep(action){
    pause();
    const s=data?.steps[activeKey];if(!s||!s.permitted)return;
    const options=data.team.filter(t=>!s.privateStep||t.role!=='助教').map(t=>({value:t.id,label:t.name+' · '+t.role}));
    GTSC.dialog({title:actions[action]+' · '+s.title,fields:[
      ...(action==='assign'?[{name:'to',label:'接手人',type:'select',options:[{value:'',label:'选择本场成员'},...options],required:true,full:true}]:[]),
      {name:'note',label:'交接说明',type:'textarea',full:true,placeholder:'说明已处理的内容、依据或下一步安排',
        hint:s.count+'。确认步骤只登记本次交接，收件、阅卷和结课仍按实际操作计算。'}
    ],submitText:actions[action],onSubmit:values=>apply({action,step:s.key,revision:s.revision,...values},'交接已记录')});
  }
  function roster(){
    pause();
    let preview,text,box;
    GTSC.dialog({title:'核对应到名单',fields:[{name:'text',type:'textarea',label:'每行一人，姓名和四位尾号用逗号或制表符分隔',full:true,required:true,
      hint:'可从表格直接粘贴。确认后会替换应到名单，不会代替学员签到或改动成绩。'}],submitText:'检查名单',
      onReady:el=>{
        box=el;
        const hint=document.createElement('p');hint.id='rosterPreview';hint.setAttribute('role','status');el.querySelector('.gtsc-body').append(hint);
        el.querySelector('textarea').oninput=()=>{preview=null;hint.textContent='';box.querySelector('[data-ok]').textContent='检查名单';};
      },
      onSubmit:async values=>{
        if(!preview||values.text!==text){
          text=values.text;
          const d=await YS.json(route,{action:'previewRoster',text});
          if(box.querySelector('textarea').value!==text)return false;
          const status=box.querySelector('#rosterPreview');
          status.textContent=d.errors.length?d.errors.slice(0,10).join('。'):'应到 '+d.rows.length+' 人 · 已匹配 '+d.present+' 人 · 未签到 '+(d.rows.length-d.present)+' 人';
          if(d.errors.length)return false;
          preview=d;box.querySelector('[data-ok]').textContent='确认应用名单';return false;
        }
        await apply({action:'roster',text,preview:preview.version,revision:preview.revision},'已更新应到名单');
      }});
  }
  function finish(){
    pause();
    const d=data;
    if(!d.manager)return;
    if(!d.closure&&d.blockers.length){
      $('trayHeading').textContent='先完成教学交接';
      $('trayTools').replaceChildren();
      $('trayBody').innerHTML=d.blockers.map(b=>`<a class="relay-event" href="#${b.step}" data-jump="${b.step}">${e(b.why)} ${icon('arrow')}</a>`).join('');
      $('trayFoot').innerHTML='<p>进入对应步骤处理，完成后重新核对。系统不会清空记录或自动发出催交。</p>';
      showTray();return;
    }
    const action=d.closure?'reopen':'finish',label=actions[action];
    const c=d.counts,missing=c.absent||c.workMissing||c.quizMissing,held=d.stats.heldRounds;
    GTSC.dialog({title:label+' · '+room,danger:!d.closure,fields:[
      {name:'confirm',label:'输入场次码 '+room+' 确认',required:true,full:true,hint:d.closure?'重新开放本场教学操作，仍需按需开启提交与考试。':
        '暂停新签到与教学写入，保留原记录、原件和学员查询。当前已签到 '+c.signed+' 人，未交作业 '+c.workMissing+' 份，未交卷 '+c.quizMissing+' 人，应到未签到 '+c.absent+' 人。'+(held?'另有 '+held+' 轮成绩未公布。结课后需重新开启才可公布。':'')},
      {name:'note',label:d.closure?'重新开启原因':held?'未公布成绩及其他未结事项的处理说明':missing?'未交或未签到的处理说明':'结课说明',type:'textarea',required:!!(d.closure||missing||held),full:true}
    ],submitText:label,onSubmit:v=>apply({action,revision:d.revision,...v},d.closure?'本场已重新开启':'已记录结课确认，原记录保留')});
  }

function drawStep(){
    if(!story||!data)return;
    const s=data.steps[activeKey];
    if(!s)return;
    const nodes=document.querySelectorAll('#steps .node');
    nodes.forEach((node,i)=>{
      const step=data.steps[story.id+'/'+(i+1)];
      if(!step)return;
      node.dataset.state=step.done?'done':step.mine?'mine':step.assigned?'assigned':'available';
      node.title=step.who+' · '+step.count+(step.reason?' · '+step.reason:'');
      let badge=node.querySelector('.handoff-badge');
      if(!badge){badge=document.createElement('span');badge.className='handoff-badge';node.append(badge);}
      badge.textContent=step.done?'已交接':step.mine?'待我处理':step.assigned?step.who:step.count;
    });
    const links=[s.list];
    if(s.topic==='roster'&&data.stats.hasRoster)links.push('absent');
    if(s.topic==='roster'&&data.manager)links.push('roster');
    if(s.topic==='feedback')links.push('noFeedback');
    if(s.topic==='markWork')links.push('assigned');
    if(s.topic==='missingExam')links.push('quizReceived');
    const linksHtml=links.filter(Boolean).map(k=>k==='roster'?data.closure?'':`<button class="btn sm ghost" data-roster>${data.stats.hasRoster?'更新应到名单':'导入应到名单'}</button>
      ${data.stats.hasRoster?'<button class="btn sm ghost" data-clear-roster>移除应到名单</button>':''}`:listButton(k)).join('');
    const commands=!s.permitted?'':s.done?act('resume'):(s.assigned?act('release','撤回分派'):act('claim','我来接手'))+
      (data.manager?act('assign',s.assigned?'转交':'分派'):'')+act('complete');
    update(panel,`<div class="relay-step">
      <div><span class="step-tag">${s.done?'已交接':s.mine?'待我处理':s.assigned?'已分派':'本步负责人'}</span>
      <strong>${e(s.who)}</strong> · ${e(s.count)}${s.note?`<p>${e(s.note)}</p>`:''}
      ${s.done?`<p>${e(s.last)} 已确认 · ${stamp(s.at)}</p>`:''}
      ${s.reason?`<p class="why">${e(s.reason)}</p>`:''}</div>
      <div class="relay-tools">${commands}</div></div>
      <div class="relay-tools">${linksHtml}</div>`);
  }
  function receive(d){
    const prev=data;data=d;
    $('relayTitle').textContent=d.title+' · '+d.room;
    $('flowState').textContent=d.closure?'已由 '+d.closure.by.name+' 确认结束':d.stats.examPhase+' · '+(d.manager?'负责人':'助教');
    $('finishSession').hidden=!d.manager;
    $('finishSession').textContent=d.closure?'重新开启':'核对结课'+(d.blockers.length?' · '+d.blockers.length:'');
    $('myHandoffs').textContent=(d.manager?'团队交接':'我的交接')+' · '+d.todo.length;
    update($('relayStats'),stats(d,false));
    for(const el of $('relayStats').querySelectorAll('button')){
      if(prev&&prev.counts[el.dataset.list]!==d.counts[el.dataset.list])YS.pop(el.querySelector('b'));
    }
    const items=d.todo.map(k=>({step:k,why:(d.steps[k].mine?'待我处理':d.steps[k].who+' 待处理')+' · '+d.steps[k].title})).concat(
      d.blockers.filter(b=>d.manager||d.steps[b.step]?.permitted));
    const pick=items[0];
    const summary=d.stats.hasRoster?'应到 '+d.stats.expected+' 人，未签到 '+d.counts.absent+' 人':'未交按实际分配记录统计';
    const rosterControls=d.closure?'':d.manager?'<button class="ys-link" data-roster>核对应到名单</button>':'';
    update($('liveIssues'),`<div>${pick&&!d.closure?`<a class="relay-issue" data-jump="${pick.step}" href="#${pick.step}">${icon('arrow')} ${e(pick.why)}</a>`:d.closure?'记录已保留，可继续查阅':'暂无需要交接的事项'}</div><div>${summary} ${rosterControls}</div>`);
    drawStep();
    if(first){
      first=false;YS.cascade($('relayStats').children);
      const queue=params.get('list');
      if(queue)openList(queue);
    }
  }
  function step(next,cursor,stop){
    story=next;activeKey=next.id+'/'+(cursor+1);pause=stop;
    drawStep();
  }
  function move(key){
    pause();
    if(tray.open)tray.close();
    const hash='#'+key;
    if(location.hash!==hash)location.hash=hash;
    requestAnimationFrame(()=>$('panel').scrollIntoView({block:'nearest',behavior:YS.reduce.matches?'auto':'smooth'}));
  }
  async function refresh(){
    if(document.hidden||sending)return;
    const id=++serial;
    try{
      const d=await YS.json(route);if(id!==serial)return;
      receive(d);
    }catch(err){
      if(id!==serial)return;
      $('flowState').textContent='进度未更新 · '+err.message;
      if([401,403].includes(err.status)){
        tray.close();data=null;
        $('relayStats').replaceChildren();panel.replaceChildren();$('liveIssues').replaceChildren();
        location.replace('/home');
      }
    }
  }
  document.addEventListener('click',event=>{
    const b=event.target.closest('button,a');
    if(!b||!data)return;
    if(b.dataset.list){openList(b.dataset.list);return;}
    if(b.dataset.jump){event.preventDefault();move(b.dataset.jump);return;}
    if(b.dataset.stepAction){editStep(b.dataset.stepAction);return;}
    if(b.hasAttribute('data-roster'))roster();
    if(b.hasAttribute('data-clear-roster')){
      const rev=data.rosterVersion;
      GTSC.confirm({title:'移除应到名单？',message:'保留全部签到和学习记录，后续只核对已签到学员。',submitText:'移除应到名单',
        onConfirm:()=>apply({action:'clearRoster',revision:rev},'已移除应到名单')});
    }
    if(b.hasAttribute('data-tray-close'))tray.close();
  });
  let sending=false;
  $('boardRefresh').onclick=refresh;
  $('myHandoffs').onclick=()=>data&&myItems();
  $('finishSession').onclick=()=>data&&finish();
  refresh();setInterval(refresh,8000);
  document.addEventListener('visibilitychange',refresh);
  return {step};
})();
