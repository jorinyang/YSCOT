window.YSAssignments=(()=>{
  'use strict';
  const {R,$,e,icon,api,clone,storage,msg,update,dialog,confirm,run,segments,modelLink,exportJson}=YSStudio;
  const root=$('hwStudio'), storageKey='assignment-draft-v1';
  let state,tasks=[],index=0,revision,dirty=false,restored=false,editing=false;
  const current=()=>tasks[index];
  const max=t=>R.sum(t.rubric.map(x=>x.pts));
  const linked=t=>t.id?state.submissions.filter(s=>s.task===t.id).length:0;
  const empty=()=>({title:'',goal:'',reference:'',scenario:'',requirements:[],deliverable:'',acceptance:'',rubric:[{t:'完成任务要求',pts:20,desc:''}]});
  function clean(raw){
    if(!raw||typeof raw!=='object')throw Error('请选择一份作业模板');
    const t=R.templateTask(raw);
    if(!Array.isArray(raw.rubric)||!raw.rubric.length||raw.needsConfirmation)t.needsConfirmation=true;
    const issue=R.taskIssue(t);
    if(issue)throw Error(issue);
    return t;
  }
  function shell(){
    root.innerHTML=`<div class="hw-grid">
        <aside class="st-block hw-rail">
          <div class="st-row"><h3>作业清单</h3><span class="st-hint" id="hwCountHint"></span></div>
          <div class="hw-new"><button class="btn" id="hwTaskAdd" data-do="add">${icon('plus')} 新建作业</button>
          <button class="btn ghost" data-do="template">${icon('grid')} 从模板开始</button>
          <button class="btn st-glow" data-do="generate">${icon('bolt')} AI 设计作业</button></div>
          <div id="hwRail"></div>
          <p class="st-hint">从模板新建或替换草稿，保存后才会同步给学员。</p>
          <a class="st-hint st-inline" href="${YSStudio.route('/flow')}#homework/1" target="_blank" rel="noopener">${icon('map')} 查看作业流程 ${icon('upRight')}</a>
        </aside>
        <div class="st-stack">
          <section id="hwEditor" class="st-block"></section>
          <div class="st-feedback" id="hwMessage" role="status" hidden></div>
          <div class="st-dock" id="hwDock"><div class="st-hint" id="hwDraftHint" role="status"></div>
            <div class="st-actions"><button class="btn ghost" data-do="restore">放弃更改</button>
            <button class="btn" data-do="preview">学员预览</button>
            <button class="btn primary" data-do="save" id="hwTaskSave">${icon('check')} 保存作业</button></div>
          </div>
        </div>
      </div>`;
    $('hwOpenBtn').onclick=ev=>toggle(ev.currentTarget,'hw',!state.hwOpen);
    $('reviewBtn').onclick=ev=>toggle(ev.currentTarget,'review',state.reviewEnabled===false);
    root.addEventListener('click',handle);
    root.addEventListener('input',input);
    window.addEventListener('resize',()=>{if(tasks.length)rail();});
  }
  async function toggle(btn,endpoint,open){
    if(endpoint==='hw'&&open&&dirty){window.YSCOT_showTab('tasks');msg($('hwMessage'),'有未保存的更改，请先保存或放弃草稿，再开放提交。','warn');$('hwDock').scrollIntoView({block:'nearest'});return;}
    const label=endpoint==='hw'?'作业提交':'作业评审';
    if(!open && !(await confirm('关闭'+label+'？',endpoint==='hw'?'已交原稿、成绩和草稿保留。全班将停止提交，有效的指定补交仍可使用。':'关闭后，讲师无法保存新成绩，已确认的评分仍保留。','确认关闭')))return;
    await run(btn,async()=>{await api(endpoint,{open,revision:state.taskRevision});YS.notice(label+(open?'已开放':'已关闭'));});
    await window.refresh();
  }
  function sync(d){
    state=d;
    if(!revision){
      shell();
      const saved=storage(storageKey);
      if(saved?.tasks?.length && saved.tasks.length<=6 && saved.tasks.every(t=>t?.rubric?.length)){
        tasks=saved.tasks;index=Math.max(0,Math.min(saved.index||0,tasks.length-1));revision=saved.revision;
        dirty=true;restored=true;
      }else reset();
      draw();
    }else if(!dirty&&!editing&&revision!==d.taskRevision){reset();draw();}
    const label=$('hwLabel');
    label.textContent=d.closed?'本场已结束 · 仅查看':(d.hwOpen?'提交中':'未开放提交')+' · '+(d.reviewEnabled===false?'评审关闭':'可评分');
    label.dataset.live=String(d.hwOpen);
    const toggle=$('hwOpenBtn'),blank=!d.hwOpen&&!R.taskList(d).length;
    toggle.textContent=d.hwOpen?'关闭提交':blank?'先保存作业':'开启提交';
    toggle.disabled=blank||!!d.closed;toggle.title=blank?'需要先保存一份作业才能开启提交':d.hwOpen?'关闭全班作业提交，指定补交仍然有效':'允许全班提交本轮作业';
    if(!$('reviewBtn').hasAttribute('aria-busy')){
      $('reviewBtn').disabled=!!d.closed;
      $('reviewBtn').textContent=d.reviewEnabled===false?'开启评审':'暂停评审';
      $('reviewBtn').title=d.reviewEnabled===false?'允许评审当前及往期作业':'暂停保存当前及往期作业评分';
    }
    for(const btn of root.querySelectorAll('[data-do=generate]'))btn.disabled=!!d.closed;
    rail();status();
  }
  function reset(){
    tasks=clone(R.taskList(state));revision=state.taskRevision;
    index=Math.max(0,Math.min(index,tasks.length-1));dirty=false;restored=false;
    storage(storageKey,null);
  }
  function rail(){
    const list=$('hwRail');
    $('hwCountHint').textContent=tasks.length+' / 6 份';
    update(list,tasks.map((t,i)=>`<button data-select="${i}" aria-pressed="${index===i}"><span>${String(i+1).padStart(2,'0')}</span>
      <span><b>${e(t.title||'新作业')}</b><small>${max(t)} 分 · ${t.id?linked(t)+' 份提交':'尚未保存'}</small></span></button>`).join(''));
    $('hwTaskAdd').disabled=tasks.length>=6;
    const tab=list.querySelector('[aria-pressed=true]');
    if(tab&&list.scrollWidth>list.clientWidth){
      const offset=tab.getBoundingClientRect().left-list.getBoundingClientRect().left;
      if(offset<0||offset+tab.offsetWidth>list.clientWidth)list.scrollLeft+=offset-4;
    }
  }
  function status(){
    const conflict=revision!==state.taskRevision;
    $('hwDock').dataset.dirty=String(dirty);
    $('hwDraftHint').dataset.tone=conflict?'error':dirty?'warn':'good';
    $('hwDraftHint').textContent=conflict?'课堂设置已变化，请导出草稿后重新载入':dirty?(restored?'已恢复本标签页草稿 · 尚未保存':'本次更改尚未保存'):'与课堂设置一致';
    $('hwDock').querySelector('[data-do=restore]').hidden=!dirty&&!conflict;
    $('hwTaskSave').disabled=!!state.closed||!dirty||conflict||editing||!tasks.length;
    $('hwDock').hidden=!tasks.length;
  }
  function change(){
    dirty=true;restored=false;
    if(!storage(storageKey,{tasks,revision,index}))msg($('hwMessage'),'本机无法暂存草稿，离开前请保存','warn');
    else msg($('hwMessage'));
    rail();status();total();
  }
  function row(c,i){
    return `<div class="hw-criterion" data-ci="${i}">
      <span class="hw-digit">${String(i+1).padStart(2,'0')}</span>
      <input aria-label="第 ${i+1} 项名称" value="${e(c.t)}" placeholder="评分项" data-criterion="t" maxlength="300">
      <input aria-label="第 ${i+1} 项评分依据" value="${e(c.desc)}" placeholder="给分依据，供讲师和模型参考" data-criterion="desc" maxlength="1000">
      <input type="number" inputmode="decimal" aria-label="第 ${i+1} 项满分" min="0.1" max="1000" step="0.1" value="${e(c.pts)}" data-criterion="pts">
      <button class="btn ghost st-icon" data-cut="${i}" aria-label="删除第 ${i+1} 项" ${current().rubric.length<=1?'disabled':''}>${icon('close')}</button>
    </div>`;
  }
  function total(){
    const t=current();
    YS.change($('hwPoints'),max(t)+' 分');
    update($('hwWeights'),segments(t.rubric.map(x=>x.pts),max(t)));
    $('hwAddCriterion').disabled=t.rubric.length>=20;
  }
  function draw(direction=0){
    if(!current()){
      $('hwEditor').innerHTML=`<div class="st-stack"><div class="st-tag">准备第一份作业</div><h3>本场还没有作业</h3>
        <p class="st-hint">可以从模板起步、手动新建，或从课程包选取作业。保存后再开启提交，学员就能看到任务与评分标准。</p>
        <div class="st-actions"><button class="btn primary" data-do="template">选择模板 ${icon('arrow')}</button>
        <a class="btn ghost" target="_top" href="${YSStudio.route('/packages')}">查看课程包</a></div></div>`;
      return;
    }
    const t=current(),cnt=linked(t);
    const name=`作业 ${String(index+1).padStart(2,'0')}`;
    $('hwEditor').innerHTML=`<div class="st-row"><span class="st-tag">${e(name)} ${t.id?' / '+e(t.id)+' · 第 '+(t.versionNo||1)+' 版':' / 草稿'}</span>
      <div class="st-actions"><button class="btn sm ghost" data-do="download">${icon('download')} 存为模板</button>
        <button class="btn sm ghost" data-do="copy" ${tasks.length>=6?'disabled':''}>${icon('copy')} 复制</button>
        <button class="btn sm ghost st-icon st-danger" data-do="remove" aria-label="移除作业" ${tasks.length<=1?'disabled':''}>${icon('trash')}</button></div></div>
      <label>作业标题<input data-field="title" data-hw-title value="${e(t.title)}" maxlength="80" placeholder="学员要解决什么问题"></label>
      ${cnt?`<p class="st-hint" data-tone="warn">已有 ${cnt} 份提交。修改要求或评分标准会建立新版。旧版按提交时的量表评分，原分数保留。布置另一项任务请点「新建作业」。</p>`:''}
      <label>学习目标<input data-field="goal" maxlength="500" placeholder="完成后，学员应能独立做什么？" value="${e(t.goal)}"></label>
      <div class="st-pair"><label>任务背景<textarea data-field="scenario" rows="3" maxlength="1000" placeholder="角色、目标和约束">${e(t.scenario)}</textarea></label>
      <label>任务要求 · 每行一条<textarea data-field="requirements" rows="3" placeholder="写出具体步骤">${e((t.requirements||[]).join('\n'))}</textarea></label></div>
      <div class="st-pair"><label>交付物<textarea rows="2" data-field="deliverable" maxlength="1000" placeholder="文件格式、篇幅或文字说明">${e(t.deliverable)}</textarea></label>
      <label>验收说明 · 学员可见<textarea rows="2" data-field="acceptance" maxlength="1000" placeholder="写核对方法，答案放在讲师内部参考">${e(t.acceptance)}</textarea></label></div>
      <label>讲师内部参考<textarea data-field="reference" maxlength="4000" rows="3" placeholder="参考解法、示例成果或常见误区，不向学员显示">${e(t.reference)}</textarea></label>
      ${t.needsConfirmation?'<label class="st-feedback" data-tone="warn"><span>待确认的建议分配，请核对下方评分标准。</span><span><input type="checkbox" data-approve-rubric> 我已确认分项与总分</span></label>':''}
      <div class="st-row st-split"><h3>评分标准</h3><b class="hw-points" id="hwPoints"></b></div>
      <div id="hwWeights"></div><div id="hwCrit">${t.rubric.map(row).join('')}</div>
      <div class="st-row"><button class="btn ghost sm" data-do="criterion" id="hwAddCriterion">${icon('plus')} 评分项</button><span class="st-hint">满分按分项相加，学员可见名称与分值。</span></div>`;
    rail();status();total();
    if(direction)YS.animate($('hwEditor'),[{opacity:0,transform:'translateX('+(direction*12)+'px)'},{opacity:1,transform:'none'}],285);
  }
  function input(ev){
    if(ev.target.hasAttribute('data-approve-rubric')){
      current().needsConfirmation=!ev.target.checked;change();return;
    }
    const el=ev.target,t=current();
    if(el.dataset.field){
      const field=el.dataset.field;
      t[field]=field==='requirements'?el.value.split('\n').map(x=>x.trim()).filter(Boolean):el.value;
    }else if(el.dataset.criterion){
      t.rubric[+el.closest('[data-ci]').dataset.ci][el.dataset.criterion]=el.value;
    }else return;
    change();
  }
  function instructorPreview(t){
    const risks=R.disclosureRisks(t);
    return `<div class="st-tag">学员看到的作业</div>${preview(t)}
      ${risks.length?`<p class="st-feedback" data-tone="warn">${e(risks.join('。'))}。请在清单中修改可能透露答案的字段。</p>`:''}
      <details class="st-preview" data-private-preview open>
        <summary>讲师参考与得分点 · 不向学员展示</summary>
        <p>${e(t.reference||'尚未填写参考')}</p>
        <ul>${t.rubric.map(c=>`<li><b>${e(c.t)} · ${e(c.pts)} 分</b>　${e(c.desc)}</li>`).join('')}</ul>
      </details>`;
  }
  function preview(t){
    return `<div class="st-preview"><div class="st-row"><h3>${e(t.title||'未命名作业')}</h3><strong class="hw-points">${max(t)} 分</strong></div>
      ${t.scenario?`<p>${e(t.scenario)}</p>`:''}
      ${t.requirements?.length?`<ol>${t.requirements.map(x=>`<li>${e(x)}</li>`).join('')}</ol>`:''}
      ${t.goal?`<p><b>学习目标　</b>${e(t.goal)}</p>`:''}
      <p><b>交付物　</b>${e(t.deliverable||'文字或附件')}</p>
      ${t.acceptance?`<p><b>验收说明　</b>${e(t.acceptance)}</p>`:''}
      ${segments(t.rubric.map(x=>x.pts),max(t),'enter')}
      <div class="st-actions">${t.rubric.map(c=>`<span class="st-chip">${e(c.t)} · ${e(c.pts)} 分</span>`).join('')}</div></div>`;
  }
  function add(t){
    if(tasks.length>=6){YS.notice('已有 6 份作业，可在选中后替换',true);return;}
    tasks.push(clone(t));index=tasks.length-1;draw(1);change();
    root.querySelector('[data-hw-title]').focus();
  }
  function useTemplate(t,replace){
    const value=clean(t);
    if(replace){tasks[index]={...value,id:tasks[index].id};draw(1);change();}
    else add(value);
  }
  function choose(ai=false){
    const full=tasks.length>=6;
    const dlg=dialog({title:ai?'根据课程设计作业':'选择作业模板',kicker:ai?'AI 助教 · 先生成，再编辑':'作业模板 · 可重复使用',wide:true,
      html:`<div class="st-button-row" id="hwPresets">${R.templates.map((t,i)=>`<button aria-pressed="${i===0}" data-tpl="${i}">${e(t.name)}</button>`).join('')}</div>
        ${ai?`<div class="st-stack" data-design>${YSStudio.sourceFields()}
          <div class="st-row"><label>满分<input type="number" data-total min="3" max="1000" value="20"></label>
          ${modelLink(state.model)}<button class="btn st-glow" data-generate>${icon('bolt')} 生成作业草稿</button></div>
          <p class="st-hint">仅向本课堂模型发送所填素材、设计要求与模板。请先移除个人信息。</p></div>`:
        `<div class="st-actions"><button class="btn ghost sm" data-import>${icon('folder')} 读取我的模板</button><input type="file" hidden accept=".json" aria-label="选择作业模板文件"><span class="st-hint">使用「存为模板」导出的 JSON 文件</span><a class="st-inline st-hint" href="/demo#practice" target="_blank" rel="noopener">下载试课样例 ${icon('upRight')}</a></div>`}
        <div data-preview></div>`,
      foot:`<span class="st-hint">${full?'已达 6 份，可替换选中的作业。':'应用后仍可修改。'}</span>
        <button class="btn" data-replace>替换选中作业</button>
        <button class="btn primary" data-add ${full?'disabled':''}>新增到清单</button>`});
    let selected=0,option=null,loading=false;
    const show=t=>{
      option=t;
      dlg.q('[data-add]').disabled=!option||full;
      dlg.q('[data-replace]').disabled=!option||!current();
      dlg.q('[data-replace]').hidden=!current();
      const panel=dlg.q('[data-preview]');
      panel.hidden=!t;
      panel.innerHTML=t?(ai?instructorPreview(t):preview(t)):'';
      if(t)YS.reveal(panel);
    };
    function select(i){
      selected=i;
      dlg.node.querySelectorAll('[data-tpl]').forEach(btn=>btn.setAttribute('aria-pressed',String(+btn.dataset.tpl===i)));
      const t=R.templates[i];
      if(ai){
        dlg.q('[data-focus]').value=t.acceptance;
        dlg.q('[data-total]').value=max(t);
        show(null);
      }else show(t);
      msg(dlg.status);
    }
    dlg.node.querySelectorAll('[data-tpl]').forEach(btn=>btn.onclick=()=>{if(!loading)select(+btn.dataset.tpl);});
    select(0);
    if(ai){
      dlg.q('[data-design]').addEventListener('input',()=>show(null));
      const button=dlg.q('[data-generate]');
      button.onclick=()=>run(button,async()=>{
        const body={kind:'assignment',...YSStudio.sourceData(dlg),template:selected,max:Number(dlg.q('[data-total]').value)};
        if(!Number.isInteger(body.max)||body.max<3||body.max>1000)throw Error('至少需要三项评分标准，请设置 3 至 1000 分的整数满分');
        loading=true;show(null);
        const fields=[...dlg.node.querySelectorAll('input,textarea,select,[data-tpl]')];
        fields.forEach(el=>el.disabled=true);
        try{
          const result=await api('assist',body);
          if(!dlg.node.open)return;
          show(result.draft);
          msg(dlg.status,'已生成草稿 · '+result.model+' · '+(result.ms<1000?result.ms+' 毫秒':(result.ms/1000).toFixed(1)+' 秒'),'good');
          dlg.q('[data-preview]').scrollIntoView({block:'nearest',behavior:YS.reduce.matches?'auto':'smooth'});
        }finally{loading=false;fields.forEach(el=>el.disabled=false);}
      },dlg.status,'正在设计');
    }else{
      const input=dlg.q('input[type=file]');
      dlg.q('[data-import]').onclick=()=>input.click();
      input.onchange=async()=>{
        const file=input.files[0];
        if(!file)return;
        input.value='';
        try{
          if(file.size>300000)throw Error('模板过大，请检查文件');
          const record=JSON.parse(await file.text());
          if(record.format!=='yscot-assignment-v1')throw Error('请选择本系统导出的作业模板');
          show(clean(record.task));
          dlg.node.querySelectorAll('[data-tpl]').forEach(btn=>btn.setAttribute('aria-pressed','false'));
          msg(dlg.status,'已载入 '+file.name,'good');
        }catch(err){show(null);msg(dlg.status,err instanceof SyntaxError?'模板不是有效 JSON':err.message,'error');}
      };
    }
    dlg.q('[data-replace]').onclick=async()=>{
      const previous=current();
      const warning=linked(previous)?'已有提交将保留在历史作业中，替换后的作业将使用新编号。':'当前所选作业的草稿将被替换。';
      if(!(await confirm('替换「'+(previous.title||'新作业')+'」？',warning+'保存作业后生效。','替换草稿')))return;
      dlg.close();useTemplate(option,true);
    };
    dlg.q('[data-add]').onclick=()=>{dlg.close();useTemplate(option,false);};
  }
  async function save(){
    for(const [i,t] of tasks.entries()){
      const issue=t.needsConfirmation?'请先核准评分标准的建议分配':R.taskIssue(t);
      if(issue){index=i;draw();msg($('hwMessage'),'第 '+(i+1)+' 份 · '+issue,'error');return;}
    }
    const previous=R.taskList(state);
    const retired=previous.filter(x=>linked(x)&&!tasks.some(t=>t.id===x.id));
    const changed=previous.filter(x=>(linked(x)||state.config?.openedTasks?.includes(x.id)||state.hwOpen)&&tasks.some(t=>t.id===x.id&&JSON.stringify(t)!==JSON.stringify(x)));
    const risks=tasks.flatMap((t,i)=>R.disclosureRisks(t).map(note=>'第 '+(i+1)+' 份 · '+note));
    if(retired.length||changed.length||state.hwOpen||risks.length){
      const lines=risks.length?['公开字段可能透露答案，请核实是否需要展示。',...risks.slice(0,5)]:[];
      if(state.hwOpen)lines.push('当前允许提交，学员会看到已保存的新要求。');
      if(retired.length)lines.push(retired.length+' 份作业将停止接收提交，已有记录保留在评分页。');
      if(changed.length)lines.push(changed.length+' 份作业将另存为新版，旧版保留原要求和评分，学员可找回旧稿。');
      if(!(await confirm(risks.length?'确认保留公开内容？':'确认更新本课堂作业？',lines.join('\n'),risks.length?'已核对，保存并同步':'保存并同步')))return;
    }
    editing=true;root.inert=true;
    try{
      await run($('hwTaskSave'),async()=>{
        const result=await api('tasks',{tasks,revision});
        state={...state,tasks:result.tasks,rubrics:Object.fromEntries(result.tasks.map(t=>[t.id,t.rubric])),taskRevision:result.revision};
        reset();draw();
        msg($('hwMessage'),'已保存 '+result.count+' 份作业。'+(state.hwOpen?'学员可继续提交。':'请在准备就绪后开启提交。'),'good');
        YS.notice('作业设置已保存');
        await window.refresh();
      },$('hwMessage'),'保存中');
    }finally{editing=false;root.inert=false;status();}
  }
  async function handle(ev){
    const btn=ev.target.closest('button');
    if(!btn||editing)return;
    const ds=btn.dataset;
    if(ds.select!==undefined){
      const old=index;index=Number(ds.select);draw(Math.sign(index-old));
      if(dirty)storage(storageKey,{tasks,revision,index});
      if(innerWidth<840)$('hwEditor').scrollIntoView({block:'start',behavior:YS.reduce.matches?'auto':'smooth'});
      return;
    }
    const t=current();
    if(ds.cut!==undefined||ds.do==='criterion'){
      if(ds.cut!==undefined)t.rubric.splice(+ds.cut,1);
      else t.rubric.push({t:'',pts:1,desc:''});
      $('hwCrit').innerHTML=t.rubric.map(row).join('');change();
      if(ds.cut===undefined)$('hwCrit').lastElementChild.querySelector('input').focus();
      return;
    }
    switch(ds.do){
      case 'add':add(empty());break;
      case 'remove':
        if(!(await confirm('从清单中移除这份作业？',linked(t)?'已提交的作业和评分仍可在评分页查看。':'保存清单前可以放弃更改。','移除',true)))return;
        tasks.splice(index,1);index=Math.min(index,tasks.length-1);draw(-1);change();break;
      case 'copy':{const copy=clone(t);delete copy.id;copy.title=t.title.slice(0,75)+'（副本）';add(copy);break;}
      case 'preview':dialog({title:'学员预览',html:preview(t),foot:'<button class="btn primary" data-dismiss>返回编辑</button>'});break;
      case 'template':choose(false);break;
      case 'generate':choose(true);break;
      case 'restore':
        if(await confirm('放弃本页作业草稿？','将重新读取课堂当前的作业清单。','放弃更改',true)){reset();draw();msg($('hwMessage'));}break;
      case 'download':
        try{exportJson('弈策-作业-'+t.title,{format:'yscot-assignment-v1',task:clean(t)});}
        catch(error){YS.notice(error.message,true);}break;
      case 'save':await save();break;
    }
  }
  return {sync};
})();
