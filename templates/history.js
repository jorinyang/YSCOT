// Keep the large per-student archive outside the regular classroom poll.
window.YSHistory=(()=>{
  'use strict';
  const {R,$,e,api,icon,dialog,run,msg}=YSStudio;
  const {date,modeName}=YSExamReview;
  const root=$('historyBox'), headings={quizzes:'往期考试',submissions:'作业版本',polls:'投票记录'};
  const reasons={removed:'讲师移出',resubmit:'重新提交',text_resubmit:'重新提交',replaced:'切换活动',reset:'课堂重置',cleared:'已归档',resetbank:'已归档',student_delete:'移除学员',students_clear:'清空名册'};
  let history,tab='',query='',page=1,onlyAnswers=false,match=[],loadId=0;
  function shell(){
    root.innerHTML=`<div class="st-title"><div><div class="st-tag">本场历史 · ${e(YSStudio.room())}</div><h2>教学记录</h2></div>
      <div class="st-actions"><button class="btn sm" id="corrections">更正申请${history.toReview?' · '+history.toReview:''} / 换设备</button>
      <button class="btn sm ghost" id="reloadHistory">${icon('refresh')} 刷新</button></div></div>
      <div class="st-row"><div class="st-button-row" id="historyTabs"></div><input id="histQuery" type="search" aria-label="查找历史记录" placeholder="按日期或关键词查找"></div>
      <div class="st-row"><span class="st-hint" id="historyCount" role="status"></span>
        <label class="hist-empty"><input id="hideEmpty" type="checkbox">仅有答卷</label></div>
      <div id="historyList" class="st-stack"></div><div id="historyPages" class="st-end"></div>`;
    $('reloadHistory').onclick=load;
    $('corrections').onclick=ev=>run(ev.currentTarget,requests);
    $('histQuery').oninput=ev=>{query=ev.target.value.trim().toLowerCase();page=1;render();};
    $('hideEmpty').onchange=ev=>{onlyAnswers=ev.target.checked;page=1;render();};
    root.onclick=ev=>{
      const b=ev.target.closest('button');
      if(!b)return;
      const ds=b.dataset;
      if(ds.tabHist){
        tab=ds.tabHist;page=1;query='';$('histQuery').value='';render();YS.reveal($('historyList'));
      }
      if(ds.pageHist){page+=Number(ds.pageHist);render();root.scrollIntoView({block:'start'});}
      if(ds.historyIndex!==undefined){
        const x=match[+ds.historyIndex];
        run(b,()=>tab==='quizzes'?exam(x):submission(x));
      }
    };
  }
  function item(x,i){
    if(tab==='polls'){
      return `<details class="st-preview"><summary>${e(x.question)} · ${x.total||0} 票</summary><div class="st-hint">${e(date(x.startedAt||x.at))}</div>
        ${(x.options||[]).map((o,j)=>`<div class="st-row"><span>${e(o)}</span><b>${x.results?.[j]||0} 票</b></div>`).join('')}</details>`;
    }
    const quiz=tab==='quizzes';
    const name=quiz?modeName(x.mode)+' · '+x.questionCount+' 道 · '+x.answered+' 份答卷':x.name+' '+x.tail+' · '+x.task;
    const meta=quiz?date(x.publishedAt||x.at):date(x.archivedAt||x.at);
    const score=quiz?(x.avg==null?'暂无已评成绩':'均分 '+x.avg+(x.pending?' · '+x.pending+' 份待评':'')):
      (x.files?.length?x.files.length+' 个附件':'文字记录')+' · '+(x.score?.total==null?'未评分':x.score.total+' 分');
    return `<article class="hist-entry"><div><b>${e(name)}</b>
      <p class="st-hint">${e(meta)} · ${e(reasons[x.reason]||'归档记录')}</p></div>
      <span class="st-hint">${e(score)}</span>
      <button class="btn sm ghost" data-history-index="${i}">${quiz?'查看考试':'查看原件'} ${icon('arrow')}</button></article>`;
  }
  function render(){
    $('historyTabs').innerHTML=Object.entries(headings).map(([k,v])=>`<button data-tab-hist="${k}" aria-pressed="${k===tab}">${v} ${history[k].length}</button>`).join('');
    $('hideEmpty').parentElement.hidden=tab!=='quizzes';
    $('hideEmpty').checked=onlyAnswers;
    $('histQuery').placeholder=tab==='submissions'?'姓名、尾号、作业或日期':tab==='quizzes'?'日期或组卷方式':'题目或日期';
    match=history[tab].filter(x=>{
      if(tab==='quizzes'&&onlyAnswers&&!x.answered)return false;
      return [date(x.at),date(x.publishedAt),date(x.startedAt),x.name,x.tail,x.question,x.task,x.mode&&modeName(x.mode)].join(' ').toLowerCase().includes(query);
    }).reverse();
    const n=Math.max(1,Math.ceil(match.length/12));page=Math.min(page,n);
    $('historyCount').textContent='共 '+match.length+' 条 · 按归档时间倒序';
    const start=(page-1)*12;
    $('historyList').innerHTML=match.slice(start,start+12).map((x,i)=>item(x,start+i)).join('')||'<div class="st-empty">暂无符合条件的记录</div>';
    $('historyPages').innerHTML=n<=1?'':`<button class="btn sm" data-page-hist="-1" ${page<=1?'disabled':''}>上一页</button> ${page} / ${n} <button class="btn sm" data-page-hist="1" ${page===n?'disabled':''}>下一页</button>`;
  }
  async function requests(){
    const data=await api('learning',{action:'list'});
    const dlg=dialog({title:'成绩更正与换设备',kicker:'教学记录 · '+YSStudio.room(),wide:true,
      html:`<details class="personal-draft"><summary>换设备 · 发放学习记录查看码</summary>
        <p class="st-hint">请当面核实身份，将查看码单独交给学员。查看码 10 分钟内有效，使用一次即失效，旧设备的查看权限将同时关闭。</p>
        <div class="st-row"><select data-learner aria-label="选择学员"><option value="">请选择本场学员</option>
          ${data.roster.map(k=>`<option value="${e(k)}">${e(k.replace('|',' · '))}</option>`).join('')}</select>
          <button class="btn sm" data-issue disabled>生成查看码</button></div><p data-one-time role="status"></p></details>
        <h3>更正申请 · ${data.requests.filter(x=>!x.answeredAt).length} 条待处理</h3>
        <p class="st-hint">先核对原件，有需要时另行调整成绩。答复只会通知学员处理结果，不会自动改分。</p>
        ${data.requests.map((r,i)=>`<div class="personal-draft st-stack">
          <div class="st-row"><b>${e(r.key.replace('|',' · '))} · ${r.domain==='quiz'?'答卷':'作业 '+e(r.task)}</b><b>${r.score} / ${r.max??'—'}</b></div>
          <div class="st-hint">${e(date(r.at))} · ${r.archive?'历史记录':'当前记录'}</div>
          <p class="st-confirm">${e(r.text)}</p>
          ${r.recordKey?(r.domain==='homework'&&!r.archive?
            `<a class="btn sm" target="_blank" rel="noopener" href="${YSStudio.route('/grader?scope=all')}#review=${encodeURIComponent(r.recordKey)}">核对作业 ↗</a>`:
            `<button class="btn sm" data-check-request="${i}">核对原件</button>`):'<p class="st-hint">请在历史记录核对归档内容。</p>'}
          ${r.answeredAt?`<div>${e(r.by?.name||'讲师')} · ${e(date(r.answeredAt))}</div><p>${e(r.reply)}</p>`:
            `<label>给学员的答复<textarea maxlength="500" data-answer="${i}" rows="2"></textarea></label><button data-reply="${i}" class="btn primary sm">确认答复</button>`}
        </div>`).join('')||'<div class="st-empty">暂无更正申请</div>'}`,
      foot:'<button class="btn ghost" data-dismiss>关闭</button>'});
    const who=dlg.q('[data-learner]'),issue=dlg.q('[data-issue]'),output=dlg.q('[data-one-time]');
    who.onchange=()=>{output.textContent='';issue.disabled=!who.value;};
    issue.onclick=()=>dlg.act(issue,async()=>{
      const key=who.value;
      who.disabled=true;
      try{const result=await api('learning',{action:'issue',key});
        output.textContent=key.replace('|',' · ')+'　'+result.code+'　仅本次显示';}
      finally{who.disabled=false;}
    });
    for(const btn of dlg.node.querySelectorAll('[data-check-request]'))btn.onclick=()=>{
      const r=data.requests[+btn.dataset.checkRequest];
      run(btn,()=>r.domain==='quiz'?YSExamReview.open(r.recordKey,r.archive,null,null,dlg.node):
        submission(history.submissions.find(x=>x.id===r.archive)),dlg.status);
    };
    for(const btn of dlg.node.querySelectorAll('[data-reply]'))btn.onclick=async()=>{
      const i=+btn.dataset.reply,r=data.requests[i],reply=dlg.q('[data-answer="'+i+'"]').value.trim();
      if(!reply){msg(dlg.status,'请填写处理说明','warn');return;}
      if(!await YSStudio.confirm('答复更正申请？','将答复 '+r.key.replace('|',' · ')+'，不改变已确认成绩。','确认答复'))return;
      await dlg.act(btn,async()=>{
        await api('learning',{action:'reply',id:r.id,reply});
        const form=dlg.q('[data-answer="'+i+'"]');
        form.readOnly=true;btn.replaceWith('已答复');YS.notice('答复已写入学习记录');
        // The write is complete. A slow list refresh must not swallow Escape.
        void load();
      });
    };
  }
  function amendWork(x,data,owner){
    const dlg=dialog({title:'历史作业补评',kicker:x.name+' · '+x.task,confirmClose:()=>changed,
      html:`<p>将另行记录新成绩。原始提交、原分和现行作业分数保持不变。</p>
        ${data.rubric?.length?data.rubric.map(c=>`<p>${e(c.t)} · ${c.pts} 分　${e(c.desc||'')}</p>`).join(''):'<p class="st-hint">原量表未完整记录，请先核实评分依据。</p>'}
        <div class="st-pair"><label>补评分数<input data-amend-mark type="number" min="0" step=".1" value="${data.score?.total??''}"></label>
        <label>满分<input data-amend-max type="number" min=".1" step=".1" value="${data.max??''}" ${data.max?'readonly':''}></label></div>
        ${!data.max?'<label><input type="checkbox" data-verify-max> 已查证原满分与评分依据</label>':''}
        <label>反馈给学员<textarea data-new-note maxlength="1500">${e(data.score?.feedback)}</textarea></label>
        <label>补评依据（内部）<textarea data-amend-why maxlength="500"></textarea></label>`,
      foot:'<button class="btn ghost" data-dismiss>取消</button><button class="btn primary" data-add-note>确认补评</button>'});
    let changed=false;
    dlg.node.oninput=()=>{changed=true;};
    const btn=dlg.q('[data-add-note]');
    btn.onclick=()=>dlg.act(btn,async()=>{
      await api('history/score',{id:x.id,revision:data.revision,total:dlg.q('[data-amend-mark]').value,
        max:dlg.q('[data-amend-max]').value,confirmBasis:!!dlg.q('[data-verify-max]')?.checked,
        feedback:dlg.q('[data-new-note]').value,reason:dlg.q('[data-amend-why]').value});
      dlg.close();owner.close();await load();await submission(x);
    });
  }
  async function submission(x){
    const data=await api('history/submission',{id:x.id});
    const dlg=dialog({title:x.name+' · '+x.task,kicker:'作业原件 · '+date(x.submittedAt||x.at),
      html:`<div class="st-row"><b>${data.score?.total==null?'未评分':(data.amended?'补评 ':'')+data.score.total+' 分'}</b><span class="st-hint">${e(reasons[x.reason]||'已归档')}</span></div>
        ${data.amended?`<p class="st-hint">原始评分　${data.original?.total??'未评分'}　${e(data.original?.feedback)}</p>`:''}
        ${data.score?.feedback?`<p>讲师反馈　${e(data.score.feedback)}</p>`:''}
        ${data.files.map((f,i)=>f.available?
          `<a class="st-inline" href="/api/file?record=${encodeURIComponent(x.id)}&amp;i=${i}&amp;room=${encodeURIComponent(YSStudio.room())}" target="_blank" rel="noopener">${icon('download')} ${e(f.name)}</a>`:
          `<span class="st-danger">${e(f.name)} · 原附件未找到</span>`).join('')}
        <p class="st-confirm">${e(data.text||'没有可展示的正文，请查看附件。')}</p>`,foot:'<button class="btn" data-dismiss>关闭</button><button class="btn primary" data-amend-work>另记补评</button>'});
    dlg.q('[data-amend-work]').hidden=document.body.hasAttribute('data-ended');
    dlg.q('[data-amend-work]').onclick=()=>amendWork(x,data,dlg);
  }
  async function exam(x){
    const data=await api('history/quiz',{id:x.id});
    const dlg=dialog({title:modeName(x.mode)+' · '+x.questionCount+' 道试题',kicker:date(x.publishedAt||x.at),wide:true,
      html:`<div class="st-row">
        ${YSAccess.can(history.role,'export')&&!data.summaryOnly?`<a class="btn sm ghost" href="${YSStudio.route('/api/quiz-export.csv?archive='+encodeURIComponent(x.id))}" data-export-round>导出本轮成绩</a>`:''}
        ${!data.published?'<button class="btn sm primary" data-publish-old>公布本轮成绩</button>':''}
        </div><div class="st-row"><input type="search" data-search aria-label="查找历史答卷" placeholder="学员姓名或尾号"><span class="st-hint" data-count></span></div>
        ${data.summaryOnly?'<p class="st-feedback" data-tone="warn">仅有成绩汇总，未找到原卷文件。</p>':''}
        <div data-list></div>`,
      foot:`<button class="btn" data-inspect ${data.summaryOnly||!x.answered?'disabled':''}>逐题分析</button><button class="btn primary" data-dismiss>关闭</button>`});
    const publish=dlg.q('[data-publish-old]');
    if(publish)publish.hidden=document.body.hasAttribute('data-ended');
    if(publish)publish.onclick=async()=>{
      if(!await YSStudio.confirm('公布往期成绩？','通过历史身份核验的学员将看到本轮成绩与评语。','确认公布'))return;
      await dlg.act(publish,async()=>{await api('history/release',{id:x.id});publish.replaceWith('已公布');await load();});
    };
    const rows=Object.entries(data.answers||{}).map(([key,a])=>({key,...a}));
    function show(search=''){
      const list=rows.filter(s=>s.key.toLowerCase().includes(search.toLowerCase().trim()));
      dlg.q('[data-count]').textContent=list.length+' / '+rows.length+' 份';
      dlg.q('[data-list]').innerHTML=list.map(s=>`<div class="hist-entry"><b>${e(s.key.replace('|',' · '))}</b>
        <span>${s.pending?'未完成复核':s.score+' / '+s.total}</span><button class="btn sm ghost" data-hist-student="${e(s.key)}" ${s.available?'':'disabled'}>${s.available?'查看原卷':'只有汇总'}</button></div>`).join('')||'<div class="st-empty">没有匹配的答卷</div>';
    }
    show();
    dlg.q('[data-search]').oninput=ev=>show(ev.target.value);
    dlg.q('[data-inspect]').onclick=ev=>run(ev.currentTarget,()=>YSExamReview.insights(x.id,dlg.node),dlg.status);
    dlg.q('[data-list]').onclick=ev=>{
      const b=ev.target.closest('button');
      if(b)run(b,()=>YSExamReview.open(b.dataset.histStudent,x.id,null,async()=>{
        dlg.close();await load();await exam(x);
      },dlg.node),dlg.status);
    };
  }
  async function load(){
    const id=++loadId;
    try{
      const data=await api('history?view=index');
      if(id!==loadId)return;
      history=data;
      if(!tab){tab=Object.keys(headings).find(k=>data[k]?.length)||'quizzes';onlyAnswers=data.quizzes.some(q=>q.answered>0);}
      shell();$('histQuery').value=query;render();
    }catch(err){
      root.innerHTML='<div class="st-feedback" role="status">记录未加载。'+e(err.message)+'</div><button class="btn" id="histRetry">重试</button>';
      $('histRetry').onclick=load;
    }
  }
  return {load};
})();
