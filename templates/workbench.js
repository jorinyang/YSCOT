window.YSBench=(()=>{
  'use strict';
  const {$,e,api,icon,room,dialog,route,update}=YSStudio;
  const order=['design','intake','review','feedback'];
  const path={design:'tasks',intake:'hw/intake',review:'hw',feedback:'hw/feedback'};
  const titles={design:'布置',intake:'收件',review:'评审',feedback:'反馈'};
  const states={planned:'尚未发给此人',missing:'已发未交',pending:'待评',scored:'已评 · 未写评语',feedback:'已反馈'};
  const received=row=>!['planned','missing'].includes(row.status);
  const date=value=>new Date(value).toLocaleString('zh-CN',{hour12:false});
  let step='design',data,version=0,busy=false,subset=[],pendingOpen=null,loadedAt=0;
  let page=1,delay;
  const picked=new Set();
  const task=id=>data?.tasks.find(t=>t.id===id)||{};
  const nav=$('hwSteps'),list=$('workRows'),frame=$('hwFrame');
  nav.innerHTML=order.map((key,i)=>`<button data-hw-step="${key}" aria-pressed="false">
    <span><small>0${i+1}</small>${titles[key]}</span><strong data-summary>—</strong>
    <span data-remark></span><i></i></button>`).join('');
  const buttons=[...nav.querySelectorAll('button')];
  buttons.forEach(b=>b.onclick=()=>window.YSCOT_showTab(path[b.dataset.hwStep]));
  $('hwStandalone').href=route('/grader');
  $('queueFilter').innerHTML=Object.entries({all:'全部记录',mine:'分派给我',assigned:'已分派',extended:'补交中',sent:'已交',...states})
    .map(([key,name])=>`<option value="${key}">${name}</option>`).join('');
  function renderStats(d){
    const w=d.currentHomework||d.homework;
    if(!w)return;
    const sent=w.byTask.filter(t=>d.hwOpen||t.count||d.config?.openedTasks?.includes(t.id)).length;
    const details=[
      ['已发 '+sent+' 项',w.current+' 项当前任务'],
      ['已交 '+w.count+' 份',w.submitted+' 人已交'],
      ['待评 '+w.pending+' 份',w.pendingPeople+' 人待评'],
      ['已反馈 '+w.feedbackPeople+' 人',w.feedback+' 份有评语']
    ];
    buttons.forEach((btn,i)=>{
      const [value,hint]=details[i],num=btn.querySelector('[data-summary]');
      if(num.textContent!==value){
        if(num.textContent!=='—')YS.pop(num);
        num.textContent=value;
      }
      btn.querySelector('[data-remark]').textContent=hint;
      btn.setAttribute('aria-label',titles[btn.dataset.hwStep]+'，'+value+'，'+hint);
    });
    $('hwScopeHint').textContent=d.students.length+' 人签到 · '+(d.hwOpen?'全班可交 '+w.current+' 项':'仅限指定补交')+
      (d.reviewEnabled===false?' · 暂停评分':' · 含往期评审');
    if(!busy&&Date.now()-loadedAt>5400&&visible())load();
  }
  function visible(){
    return !document.hidden&&!$('pane-hw').classList.contains('hidden')&&['intake','feedback'].includes(step);
  }
  function openFrame(){
    if(!frame.getAttribute('src'))frame.src=route('/grader?embed=1&scope='+YS.scope());
    else if(frame.contentWindow.refresh)frame.contentWindow.refresh().then(focusWork);
  }
  function focusWork(){
    const w=frame.contentWindow;
    if(!pendingOpen||!w?.st||!w.YSGrading)return;
    const match=w.st.submissions.find(s=>s.key===pendingOpen.key);
    if(match)w.YSGrading.open(match.studentKey,match.key);
    else YS.notice('这份作业已变化，请核对当前任务和统计范围',true);
    pendingOpen=null;
  }
  frame.addEventListener('load',async()=>{
    if(frame.contentWindow.refresh&&pendingOpen){await frame.contentWindow.refresh();focusWork();}
  });
  function enter(name){
    const prev=step;
    step=name==='tasks'||name==='hw/design'?'design':name==='hw/intake'?'intake':name==='hw/feedback'?'feedback':'review';
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hwStep===step)));
    const box=['intake','feedback'].includes(step)?'hwQueue':step==='design'?'hwStudio':'hwFrame';
    for(const id of ['hwQueue','hwFrame','hwStudio'])$(id).hidden=id!==box;
    if(prev!==step){
      picked.clear();
      const from=buttons[order.indexOf(prev)],to=buttons[order.indexOf(step)];
      if(!YS.reduce.matches&&from.offsetWidth&&to.offsetWidth){
        const line=to.querySelector('i'),dx=from.offsetLeft-to.offsetLeft;
        YS.animate(line,[{transform:'translateX('+dx+'px) scaleX(.68)'},{transform:'translateX(0) scaleX(1)'}],310);
      }
      YS.reveal($(box),Math.sign(order.indexOf(step)-order.indexOf(prev)));
    }
    if(step==='review')openFrame();
    if(box==='hwQueue'){
      if(prev!==step){
        $('queueFilter').value=step==='feedback'?'scored':'all';
        $('queueTask').value='';$('queueQuery').value='';
      }
      $('queueTitle').textContent=step==='feedback'?'反馈核对':'收件与分派';
      $('queueInfo').textContent=step==='feedback'?'已确认的评语可在学员端查看。按「已评 · 未写评语」筛选可补充反馈。':'勾选作业后可安排补交、退回修改或分派复核。';
      const filter=new URLSearchParams(location.search).get('work');
      if(filter&&[...$('queueFilter').options].some(o=>o.value===filter)){
        $('queueFilter').value=filter;
        const url=new URL(location.href);url.searchParams.delete('work');history.replaceState(null,'',url);
      }
      switchPage(1);
    }
  }
  function receive(d,force=false){
    loadedAt=Date.now();
    if(d.unchanged||!force&&data?.revision===d.revision)return;
    data=d;page=d.page;
    const valid=new Set(data.rows.map(x=>x.token));
    for(const token of picked)if(!valid.has(token))picked.delete(token);
    const prev=$('queueTask').value;
    update($('queueTask'),'<option value="">全部当前任务</option>'+d.tasks.map(t=>`<option value="${e(t.id)}">${e(t.title)} · 第 ${t.versionNo} 版</option>`).join(''));
    if(d.tasks.some(t=>t.id===prev))$('queueTask').value=prev;
    draw();
  }
  function view(){
    return {page,filter:$('queueFilter').value||'all',task:$('queueTask').value,query:$('queueQuery').value};
  }
  function switchPage(next,wait=0){
    clearTimeout(delay);
    version++;busy=true;page=next;
    data=null;picked.clear();draw();
    if(wait)delay=setTimeout(load,wait);else load();
  }
  async function load(){
    clearTimeout(delay);
    const req=++version;busy=true;list.setAttribute('aria-busy','true');
    try{
      const d=await api('workbench/page',{...view(),known:data?.revision});
      if(req!==version)return;
      $('queueError').hidden=true;receive(d);
    }catch(err){
      if(req===version){
        $('queueError').textContent='收件状态未更新。'+err.message;
        $('queueError').hidden=false;
        if(err.status===403){data=null;picked.clear();draw();}
      }
    }finally{if(req===version){busy=false;list.setAttribute('aria-busy','false');}}
  }
  function selection(){
    const rows=subset.filter(row=>picked.has(row.token));
    const paged=data?.pages>1;
    $('chosenWork').textContent=rows.length?'选中 '+rows.length+' / '+subset.length+' 份':
      paged?'全选本页 '+subset.length+' 份 · 共 '+data.total+' 份':'全选筛选结果 · '+subset.length+' 份';
    $('allWork').closest('.work-bar').dataset.selected=String(rows.length>0);
    const all=$('allWork');
    all.disabled=!subset.length||!!data?.closed;all.checked=!!subset.length&&rows.length===subset.length;
    all.indeterminate=!!rows.length&&!all.checked;
    document.querySelectorAll('[data-handoff]').forEach(b=>{
      const mode=b.dataset.handoff;
      b.hidden=['assign','unassign'].includes(mode)&&!data?.canAssign;
      const ok=mode==='cancel'?rows.every(x=>x.extension):mode==='assign'?rows.every(received):
        mode==='unassign'?rows.every(x=>x.assignment):true;
      b.disabled=!!data?.closed||!rows.length||!ok;
      b.title=data?.closed?'本场已结束，请联系负责人重新开启':ok?'':mode==='assign'?'只可分派已交作业':mode==='cancel'?'只可取消有效补交':'只可撤回已有分派';
    });
    return rows;
  }

  function draw(){
    const filter=$('queueFilter').value;
    subset=data?.rows||[];
    $('workPager').hidden=!(data?.pages>1);
    if(data?.pages>1){
      $('workPageNumber').textContent=`第 ${page} / ${data.pages} 页`;
      $('prevWork').disabled=page===1;
      $('nextWork').disabled=page===data.pages;
    }
    const rows=subset.map(r=>{
      const t=task(r.task),a=r.assignment;
      return `<article class="work-line" data-line="${r.token}">
        <input type="checkbox" data-work-pick="${r.token}" ${data.closed?'disabled':''} aria-label="选择 ${e(r.name)} ${e(t.title)}" ${picked.has(r.token)?'checked':''}>
        <div><strong>${e(r.name)}</strong> <span class="st-hint">${e(r.tail)} ${r.group?' · '+e(r.group)+' 组':''}</span>
          <p>${e(t.title)} · 第 ${t.versionNo} 版</p></div>
        <div><b data-work-state="${r.status}">${states[r.status]}${r.points!=null?' · '+r.points+' / '+(r.max??t.points):''}</b>
          <p class="st-hint">${r.at?e(r.at)+(r.files?' · '+r.files+' 个附件':' · 文字'):'无收件记录'}</p></div>
        <div class="work-owner">${a?`<b>${a.recheck?'复核':'初评'} · ${e(a.to.name)}</b><p>${e(a.reason)}</p>`:
          r.gradedBy?'已评阅 · '+e(r.gradedBy):r.status==='pending'?'待接手':''}
          ${r.extension?`<p class="deadline">${r.extension.replace?'退回修改':'补交'}至 ${e(date(r.extension.until))} · ${e(r.extension.reason)}</p>`:''}</div>
        ${received(r)?`<button class="btn sm ghost" data-work-open="${r.token}">${r.status==='pending'?'评审':a?'复核':'查看'}</button>`:''}
        ${step==='feedback'&&r.feedback?`<p class="work-quote">${e(r.feedback)}${r.feedback.length===360?'…':''}</p>`:''}
      </article>`;
    }).join('');
    update(list,rows||`<p class="st-empty">${!data?'正在读取收件状态…':!data.tasks.length?'请先在「布置」保存作业':!data.unfiltered?'还没有学员签到':filter==='scored'?'目前没有已评但缺评语的作业。可切换至「已反馈」核对评语。':'没有匹配的作业记录'}</p>`);
    list.querySelectorAll('[data-work-pick]').forEach(el=>el.checked=picked.has(el.dataset.workPick));
    selection();
  }
  function handoff(action){
    const rows=selection();
    if(!rows.length)return;
    const title={extend:'安排补交或退回修改',cancel:'取消本次补交',assign:'分派评审',unassign:'撤回评审分派'}[action];
    const time=new Date(Date.now()+86400000);
    const iso=new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,16);
    const details=action==='extend'?`<p>每份可补交一次，已交的原稿与分数保留至重交时归档。全班提交开启时，其他学员仍可正常提交。</p>
      <label>截止时间（本机时区）<input data-deadline type="datetime-local" value="${iso}" required></label>
      <label>补交或修改要求（学员可见）<textarea data-instruction rows="3" maxlength="500" placeholder="请补充计算过程，并标注引用来源。"></textarea></label>`:
      action==='assign'?`<p>待评作业分派初评，已评作业分派复核。已有分派将更新。评阅人保存结果后完成交接。</p>
      <label>评阅人<select data-reviewer><option value="">选择负责人或助教</option>${data.team.map(t=>`<option value="${t.id}">${e(t.name)} · ${t.role}</option>`).join('')}</select></label>
      <label>核对重点（仅讲师和助教可见）<textarea data-instruction rows="2" maxlength="500"></textarea></label>`:
      action==='cancel'?'取消所选作业的额外补交期限，已有原稿和全班提交开关不受影响。':'撤回所选作业的评审安排，已确认的成绩不变。';
    const dlg=dialog({title,kicker:room()+' · '+rows.length+' 份作业',
      html:`<div class="work-verify">${rows.map(r=>`<p>${e(r.name)} · ${e(r.tail)}　${e(task(r.task).title)}　${states[r.status]}${r.assignment?' · '+e(r.assignment.to.name):''}</p>`).join('')}</div><div class="st-stack">${details}</div>`,
      foot:'<button class="btn ghost" data-dismiss>返回</button><button data-work-confirm class="btn primary">确认'+({extend:'安排',cancel:'取消补交',assign:'分派',unassign:'撤回'})[action]+'</button>'});
    const ok=dlg.q('[data-work-confirm]');
    ok.onclick=()=>dlg.act(ok,async()=>{
      const until=dlg.q('[data-deadline]')?.value;
      if(action==='extend'&&(!until||Date.parse(until)<=Date.now()))throw Error('请选择未来的截止时间');
      const d=await api('workbench',{action,view:view(),selected:rows.map(x=>x.token),
        until:until?new Date(until).toISOString():undefined,to:dlg.q('[data-reviewer]')?.value,
        reason:dlg.q('[data-instruction]')?.value.trim()});
      version++;busy=false;dlg.close();picked.clear();
      receive(d,true);YS.notice('已更新 '+rows.length+' 份作业的安排');await window.refresh();
    });
  }
  list.onclick=event=>{
    const btn=event.target.closest('[data-work-open]');
    if(!btn)return;
    pendingOpen=subset.find(x=>x.token===btn.dataset.workOpen);
    if(pendingOpen)window.YSCOT_showTab('hw');
  };
  list.onchange=event=>{
    const token=event.target.dataset.workPick;
    if(!token)return;
    if(event.target.checked)picked.add(token);else picked.delete(token);
    selection();
  };
  $('allWork').onchange=function(){
    picked.clear();
    if(this.checked)subset.forEach(x=>picked.add(x.token));
    list.querySelectorAll('[data-work-pick]').forEach(el=>el.checked=this.checked);
    selection();
  };
  document.querySelectorAll('[data-handoff]').forEach(b=>b.onclick=()=>handoff(b.dataset.handoff));
  $('queueQuery').oninput=()=>switchPage(1,180);
  $('queueFilter').onchange=$('queueTask').onchange=()=>switchPage(1);
  function turn(delta){
    const next=page+delta;
    if(!data||next<1||next>data.pages)return;
    switchPage(next);
    const bar=$('allWork').closest('.work-bar');
    bar.scrollIntoView({block:'start'});
    $('queueQuery').focus({preventScroll:true});
    if(!YS.reduce.matches)YS.reveal(list,delta);
  }
  $('prevWork').onclick=()=>turn(-1);
  $('nextWork').onclick=()=>turn(1);
  $('queueRefresh').onclick=load;
  return {enter,renderStats};
})();
