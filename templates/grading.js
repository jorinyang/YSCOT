// A draft lives only in this grader tab. Refreshing classroom totals never rewrites an open form.
window.YSGrading=(()=>{
  'use strict';
  const {R,$,e,icon,api,dialog,confirm,run,msg,reviewTools,reviewParams,recommend}=YSStudio;
  const suggestions=new Map();
  let currentStudent='',work=[],saving=false;
  function tasksFor(d){
    const list=R.taskList(d), ids=new Set(list.map(t=>t.id));
    for(const sub of (d.submissions||[])){
      if(!sub.task||ids.has(sub.task))continue;
      ids.add(sub.task);
      const task=d.retiredTasks?.[sub.task]||R.defaults.find(t=>t.id===sub.task)||{id:sub.task,title:sub.task};
      list.push({...task,historical:true,title:'历史作业 · '+task.title,rubric:R.criteria(task,d.rubrics)});
    }
    return list.map(t=>({...t,name:t.title,pts:R.sum(t.rubric.map(c=>c.pts)),crit:t.rubric.map(c=>[c.t,c.pts,c.desc])}));
  }
  function content(s){
    return [s.note,s.text,s.q1,s.q2,s.q3].map(R.text).filter(Boolean).join('\n\n');
  }
  function files(s){
    return (s.files||[]).map((file,i)=>{
      if(file.available===false)return `<span class="st-danger">${e(file.name)}（附件未找到）</span>`;
      const q=new URLSearchParams({key:s.studentKey,task:s.task,i,room:ROOM});
      return `<a href="${e(API+'/api/file?'+q)}" class="grade-file" target="_blank" rel="noopener">${icon('download')} ${e(file.name)} <small>${Math.max(1,Math.ceil(file.size/1024))} KB</small></a>`;
    }).join('');
  }
  function sync(d){
    const list=d.submissions||[];
    const byId=new Map(list.map(x=>[x.key,x.revision]));
    for(const [key,item] of suggestions)if(byId.get(key)!==item.revision)suggestions.delete(key);
    const pending=list.filter(x=>savedScore(x)==null).length;
    YS.change($('pendingCount'),pending);
    YS.change($('confirmedCount'),list.length-pending);
    YS.change($('proposedCount'),suggestions.size);
    $('aiRescore').disabled=!pending;
    $('nextWork').disabled=!pending;
    $('withSuggestions').disabled=!suggestions.size;
    if($('detailCard').open){
      for(const [i,item] of work.entries()){
        if(byId.get(item.key)===item.revision && d.reviewEnabled!==false)continue;
        const el=$('detailBody').querySelector('[data-sub="'+i+'"]');
        if(!el)continue;
        const stale=byId.get(item.key)!==item.revision;
        el.querySelector('[data-stale]').hidden=!stale;
        el.querySelector('[data-ovr]').disabled=true;
      }
    }
  }
  function rubricRows(t,items){
    return t.rubric.map((c,i)=>`<div data-row-index="${i}" class="grade-row">
      <div><b>${i+1}. ${e(c.t)}</b><p class="st-hint">${e(c.desc||'')}</p></div>
      <div class="grade-entry"><input type="number" min="0" step=".1" max="${e(c.pts)}" inputmode="decimal" data-item-score aria-label="第 ${i+1} 项得分" value="${e(items[i]?.score??'')}"><small>/ ${e(c.pts)}</small>
      <button type="button" class="btn sm ghost" data-full="${i}">满分</button></div>
      <input data-reason aria-label="第 ${i+1} 项依据" placeholder="给分依据或改进建议（可选）" maxlength="500" value="${e(items[i]?.reason||'')}">
    </div>`).join('');
  }
  function card(s,i){
    const t=taskOf(s.task), score=savedScore(s), note=content(s);
    const existing=s.score?.items||[];
    const items=existing.length===t.rubric.length&&existing.every((x,i)=>x.t===t.rubric[i].t&&x.pts===t.rubric[i].pts)?existing:[];
    const history=(s.reviews||[]).slice(-3).reverse();
    return `<section class="st-block grade-sub" data-sub="${i}" data-mode="${items.length?'items':'total'}">
      <div class="st-row"><h3>${e(t.id)} · ${e(t.name)}</h3>
        <strong class="grade-saved">${score==null?'待评 · '+t.pts+' 分':score+' / '+(s.score.max||t.pts)+' 分'}</strong></div>
      <div class="st-hint">${e(String(s.at||"").includes("T")?new Date(s.at).toLocaleString("zh-CN"):s.at)} · ${s.score?.source==='assisted'?'模型建议经讲师确认':score!=null?'已保存成绩':'等待讲师评分'}${s.partial?' · 部分附件未完整提取，请核对原件':''}</div>
      <div class="st-actions">${files(s)}</div>
      ${note?`<details class="grade-text" ${note.length<600?'open':''}><summary>提交内容 · ${note.length} 字</summary><p>${e(note)}</p></details>`:'<p class="st-hint">没有可读正文，请下载原件后人工评分。</p>'}
      ${s.jsonScore?.total!=null?`<p class="st-feedback">文件自带分数 ${e(s.jsonScore.total)} 分，仅供核对。</p>`:''}
      ${history.length?`<details><summary>最近的评分记录</summary>${history.map(h=>`<p class="st-hint">${e(new Date(h.at).toLocaleString('zh-CN'))} 调整前 · ${e(h.previous?.total)} 分　${e(h.previous?.feedback)}</p>`).join('')}</details>`:''}
      ${reviewOpen&&note?reviewTools(st.model,'作业要求、评分标准和上方正文'):''}
      <fieldset class="grade-editor st-stack" ${reviewOpen?'':'disabled'}>
        <legend class="sr-only">评分表</legend>
        <div class="grade-total"><label>讲师评分<input type="number" inputmode="decimal" placeholder="直接给总分" min="0" max="${t.pts}" step=".1" data-score-total value="${score??''}"></label>
          <span>/ ${t.pts} 分</span>
          <p class="st-hint" data-mode-note>${items.length?'按分项合计':'可直接给总分，或展开逐项评分'}</p></div>
        <details class="grade-criteria" ${items.length?'open':''}><summary>逐项评分 · ${t.rubric.length} 项</summary>${rubricRows(t,items)}</details>
        <label>给学员的反馈<textarea rows="2" data-feedback maxlength="1500" placeholder="完成情况、建议或下一步练习">${e(s.score?.feedback||'')}</textarea></label>
        <div class="st-row"><span class="st-hint">${reviewOpen?'保存后学员可见成绩与反馈。':'本场作业评审已关闭。'}</span>
          <button class="btn primary" data-ovr="${e(s.key)}">${icon('check')} 确认保存</button></div>
      </fieldset>
      <div class="st-feedback" data-stale data-tone="warn" hidden>提交或评分有更新。关闭后重新打开，核对最新版再保存。</div>
      <div class="st-feedback" data-grade-msg role="status" hidden></div>
    </section>`;
  }
  function wire(el,i){
    const s=work[i],t=taskOf(s.task);
    const q=sel=>el.querySelector(sel), total=q('[data-score-total]'),detail=q('.grade-criteria');
    const rows=Array.from(el.querySelectorAll('[data-row-index]'));
    const status=q('[data-grade-msg]'),note=q('[data-mode-note]'),feedback=q('[data-feedback]');
    let assisted=false;
    const read=()=>rows.map(row=>({score:row.querySelector('[data-item-score]').value,reason:row.querySelector('[data-reason]').value.trim()}));
    function aggregate(){
      el.dataset.mode='items';el.dataset.dirty='1';
      const entries=read();
      const complete=entries.filter((x,j)=>R.points(x.score,t.rubric[j].pts,true)).length;
      total.value=complete===entries.length?R.sum(entries.map(x=>x.score)):'';
      note.textContent=complete===entries.length?'按分项合计':'已核对 '+complete+' / '+entries.length+' 项';
    }
    detail.oninput=aggregate;
    for(const btn of el.querySelectorAll('[data-full]'))btn.onclick=()=>{
      rows[+btn.dataset.full].querySelector('[data-item-score]').value=t.rubric[+btn.dataset.full].pts;
      aggregate();
    };
    total.oninput=()=>{
      el.dataset.mode='total';el.dataset.dirty='1';assisted=false;
      note.textContent='直接给总分，不再计入分项。';
    };
    feedback.oninput=()=>el.dataset.dirty='1';
    function showDraft(result){
      recommend(el,{...result,labels:t.rubric.map(c=>c.t)},draft=>{
        rows.forEach((row,j)=>{
          row.querySelector('[data-item-score]').value=draft.items[j].score;
          row.querySelector('[data-reason]').value=draft.items[j].reason;
        });
        feedback.value=draft.feedback;
        detail.open=true;assisted=true;aggregate();
        total.scrollIntoView({block:'center',behavior:YS.reduce.matches?'auto':'smooth'});
      });
      const dismiss=q('[data-ignore]');
      dismiss.addEventListener('click',()=>{suggestions.delete(s.key);sync(st);});
    }
    const assist=q('[data-assist]');
    if(assist){
      const area=document.createElement('div');
      area.className='st-feedback';area.hidden=true;area.setAttribute('role','status');
      assist.closest('.st-assist').appendChild(area);
      assist.dataset.ai=s.task;
      assist.onclick=()=>run(assist,async()=>{
        const result=await api('assist',{kind:'homework-grade',key:s.key,revision:s.revision,...reviewParams(el)});
        suggestions.set(s.key,result);sync(st);
        if(el.isConnected)showDraft(result);
      },area,'正在核对');
      if(suggestions.has(s.key))showDraft(suggestions.get(s.key));
    }
    q('[data-ovr]').onclick=async ev=>{
      if(saving)return;
      const btn=ev.currentTarget;
      const byItem=el.dataset.mode==='items';
      if(byItem&&read().some((x,j)=>!R.points(x.score,t.rubric[j].pts,true))){
        detail.open=true;msg(status,'请逐项给分，分值不能超过对应满分。','error');return;
      }
      if(!R.points(total.value,t.pts,true)){msg(status,'请输入 0 至 '+t.pts+' 的总分，最多一位小数。','error');return;}
      if(savedScore(s)!=null && !(await confirm('确认更新这份评分？','目前为 '+savedScore(s)+' 分，将更新到 '+total.value+' 分。上次记录将保留。','确认更新')))return;
      saving=true;
      try{
        await run(btn,async()=>{
          const score={total:Number(total.value),feedback:feedback.value.trim(),assisted,items:byItem?read():[]};
          const result=await api('score',{key:s.key,revision:s.revision,score});
          suggestions.delete(s.key);
          work[i]={...s,score:result.score,revision:result.revision,reviews:[...(s.reviews||[]),...(s.score?[{at:result.score.at,previous:s.score}]:[])]};
          el.outerHTML=card(work[i],i);
          const fresh=$('detailBody').querySelector('[data-sub="'+i+'"]');
          wire(fresh,i);
          msg(fresh.querySelector('[data-grade-msg]'),'评分已保存 · 学员可查看反馈','good');
          YS.pop(fresh.querySelector('.grade-saved'));
          await refresh();
        },status,'保存中');
      }finally{saving=false;}
    };
  }
  function open(key,preferred){
    currentStudent=key.split('||')[0];
    const student=st.students.find(x=>x.key===currentStudent);
    work=st.submissions.filter(s=>s.studentKey===currentStudent);
    if(preferred)work.sort((a,b)=>Number(b.key===preferred)-Number(a.key===preferred));
    const dlg=$('detailCard');
    $('detailBody').innerHTML=`<header class="grade-person"><div class="st-tag">作业评审 · ${e(ROOM)}</div>
      <h2 id="studentTitle">${e(student?.name||currentStudent.split('|')[0])} <small>${e(student?.tail)} · ${work.length} 份作业</small></h2></header>
      ${work.length?work.map(card).join(''):'<div class="st-empty">目前没有提交记录。</div>'}`;
    $('detailBody').querySelectorAll('[data-sub]').forEach(wire);
    if(!dlg.open)dlg.showModal();
    $('detailBody').scrollTop=0;YS.reveal(dlg);
  }
  async function close(){
    if(saving)return;
    if($('detailBody').querySelector('[data-dirty]') && !await confirm('放弃未保存的评分？','关闭后，本次没有保存的修改会丢失。','放弃',true))return;
    $('detailCard').close();
  }
  function proposals(){
    const entries=st.submissions.filter(s=>suggestions.has(s.key));
    const dlg=dialog({title:'逐份确认建议',kicker:'助评草稿 · 仅保留在本页',html:entries.map((s,i)=>{
      const draft=suggestions.get(s.key).draft;
      return `<button class="grade-choice" data-pick="${i}"><b>${e(s.name)} · ${e(taskOf(s.task).name)}</b><span>建议 ${draft.total} 分 ${icon('arrow')}</span></button>`;
    }).join('')});
    dlg.node.querySelectorAll('[data-pick]').forEach(btn=>btn.onclick=()=>{
      dlg.close();const s=entries[+btn.dataset.pick];open(s.studentKey,s.key);
    });
  }
  function batch(){
    const entries=st.submissions.filter(s=>savedScore(s)==null&&content(s)&&!suggestions.has(s.key));
    if(!entries.length){
      YS.notice('没有可生成建议的待评正文，请查看已有建议或核对附件。');return;
    }
    const dlg=dialog({title:'批量生成评分建议',kicker:'仅待评作业 · 每次最多 8 份',wide:true,
      html:`<p class="st-hint">仅列出有可读正文且尚未生成建议的作业。评分建议暂存在本页，需逐份核对并保存。</p>
        <label>按作业筛选<select data-filter><option value="">所有待评</option>${TASKS.filter(t=>entries.some(s=>s.task===t.id)).map(t=>`<option value="${e(t.id)}">${e(t.name)}</option>`).join('')}</select></label>
        <div class="grade-picks">${entries.map((s,i)=>`<label class="grade-pick"><input type="checkbox" data-pick="${i}" ${i<8?'checked':''}><span>${e(s.name)} · ${e(taskOf(s.task).name)} ${s.partial?'（部分正文）':''}</span><small data-result></small></label>`).join('')}</div>
        ${reviewTools(st.model,'所选作业的正文、要求与评分标准','生成所选建议')}`,
      foot:'<span class="st-hint" data-progress></span><button class="btn ghost" data-dismiss>关闭</button><button class="btn primary" data-check hidden>查看建议</button>'});
    let running=false;
    const picks=Array.from(dlg.node.querySelectorAll('[data-pick]'));
    const chosen=()=>picks.filter(p=>p.checked&&!p.parentElement.hidden&&!suggestions.has(entries[+p.dataset.pick].key));
    const btn=dlg.q('[data-assist]'), progress=dlg.q('[data-progress]');
    function recount(){
      const n=chosen().length;
      btn.disabled=running||n===0||n>8;
      progress.textContent=n>8?'每次最多选择 8 份':'已选择 '+n+' / 8 份';
    }
    picks.forEach(el=>el.onchange=recount);
    dlg.q('[data-filter]').onchange=ev=>{
      let count=0;
      for(const [i,el] of picks.entries()){
        const hide=ev.target.value&&ev.target.value!==entries[i].task;
        el.parentElement.hidden=!!hide;
        el.checked=!hide&&count++<8;
      }
      recount();
    };
    recount();
    dlg.q('[data-check]').onclick=()=>{dlg.close();proposals();};
    btn.onclick=async()=>{
      if(running)return;
      const picked=chosen(), params=reviewParams(dlg.node);
      if(!picked.length||picked.length>8)return;
      running=true;
      dlg.node.querySelectorAll('select,input').forEach(n=>n.disabled=true);
      let ready=0;
      await run(btn,async()=>{
        for(const [idx,el] of picked.entries()){
          if(!dlg.node.open)break;
          progress.textContent='正在生成 '+(idx+1)+' / '+picked.length+' · 关闭可停止后续请求';
          const s=entries[+el.dataset.pick],output=el.parentElement.querySelector('[data-result]');
          try{
            const result=await api('assist',{kind:'homework-grade',key:s.key,revision:s.revision,...params});
            suggestions.set(s.key,result);ready++;el.checked=false;
            msg(output,'建议 '+result.draft.total+' 分','good');
          }catch(err){msg(output,err.message,'error');}
          sync(st);
        }
      },dlg.status,'生成中');
      dlg.node.querySelectorAll('select,input').forEach(n=>n.disabled=false);
      running=false;recount();
      dlg.q('[data-check]').hidden=!suggestions.size;
      progress.textContent='已生成 '+ready+' 份，'+(picked.length-ready)+' 份未完成。未修改任何成绩。';
    };
  }
  function mount(){
    const settings=$('configureTasks');
    settings.href=YSStudio.route('/ops')+'#tasks';
    if(window.frameElement)settings.onclick=ev=>{
      if(typeof parent.YSCOT_showTab==='function'){ev.preventDefault();parent.YSCOT_showTab('tasks');}
    };
    $('aiRescore').onclick=batch;
    $('detailCard').addEventListener('cancel',ev=>{ev.preventDefault();close();});
    $('detailCard').addEventListener('close',()=>{
      if(!$('detailCard').open){$('detailBody').replaceChildren();work=[];}
    });
    $('closeDetail').onclick=close;
    $('withSuggestions').onclick=proposals;
    $('nextWork').onclick=()=>{
      const item=st.submissions.find(s=>savedScore(s)==null);
      if(item)open(item.studentKey,item.key);
    };
  }
  return {open,mount,tasksFor,sync};
})();
