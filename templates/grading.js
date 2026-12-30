// A draft lives only in this grader tab. Refreshing classroom totals never rewrites an open form.
window.YSGrading=(()=>{
  'use strict';
  const {R,$,e,icon,api,dialog,confirm,run,msg,reviewTools,reviewParams}=YSStudio;
  const suggestions=new Map();
  let currentStudent='',work=[],saving=false,closeRequested=false;
  function tasksFor(d){
    const list=R.taskList(d), ids=new Set(list.map(t=>t.id));
    for(const sub of (d.submissions||[])){
      if(!sub.task||ids.has(sub.task))continue;
      ids.add(sub.task);
      const task=d.retiredTasks?.[sub.task]||R.defaults.find(t=>t.id===sub.task)||{id:sub.task,title:sub.task};
      list.push({...task,historical:true,title:'往期 · '+task.title+' · 第 '+(task.versionNo||1)+' 版',rubric:task.rubric||R.criteria(task,d.rubrics)});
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
  function excerpt(s,value){
    const options=(s.files||[]).map((f,i)=>f.available!==false&&/\.(txt|md|html?|docx|pptx|pdf|xlsx|json|zip)$/i.test(f.name)
      ?`<option value="${i}">${e(f.name)}</option>`:'').join('');
    return `<details class="grade-excerpt" ${!value||s.partial||value.length>20000?'open':''}>
      <summary>核对发送的摘录 <span data-length>${value.length} 字</span></summary>
      <p class="st-hint">只用于本次建议。先移除身份信息，检查提取结果是否完整。原件与学员原文保持不变。</p>
      ${options?`<div class="st-actions"><select data-doc aria-label="选择摘录来源">${options}</select>
        <button class="btn sm" data-read>读取所选附件</button></div>
        <p class="st-hint">读取会替换下方摘录。ZIP 最多读取 12 个小于等于 256 KB 的文本、Markdown 或 HTML 文档。</p>`:''}
      <textarea rows="5" data-excerpt aria-label="本次发送给模型的摘录" maxlength="20000" placeholder="核对原件后，可手动粘贴用于评分的文字">${e(value)}</textarea>
      <div class="st-row"><span data-excerpt-msg role="status" class="st-hint">${s.partial?'目前只提取到部分文字，请核对原件。':''}</span>
        <button class="btn ghost sm" data-restore>还原提交内容</button></div></details>`;
  }
  function basisFor(s){
    const t=taskOf(s.task);
    if(!s.basis?.rubric)return t;
    const b=s.basis;
    return {...t,...b,name:b.title+' · 第 '+(b.versionNo||1)+' 版',pts:R.sum(b.rubric.map(c=>c.pts))};
  }
  function card(s,i){
    const t=basisFor(s), score=savedScore(s), note=content(s);
    const existing=s.score?.items||[];
    const items=existing.length===t.rubric.length&&existing.every((x,i)=>x.t===t.rubric[i].t&&x.pts===t.rubric[i].pts)?existing:[];
    const history=(s.reviews||[]).slice(-3).reverse();
    return `<section class="st-block grade-sub" data-sub="${i}" data-mode="${items.length?'items':'total'}">
      <div class="st-row"><h3>${e(t.id)} · ${e(t.name)}</h3>
        <strong class="grade-saved">${score==null?'待评 · '+t.pts+' 分':score+' / '+(s.score.max||t.pts)+' 分'}</strong></div>
      <div class="st-hint">${e(String(s.at||"").includes("T")?new Date(s.at).toLocaleString("zh-CN"):s.at)} · ${s.score?.source==='assisted'?'模型建议经讲师确认':score!=null?'已保存成绩':'等待讲师评分'}${s.partial?' · 部分附件未完整提取，请核对原件':''}</div>
      <div class="st-actions">${files(s)}</div>
      ${t.reference?`<details class="grade-text"><summary>讲师内部参考</summary><p>${e(t.reference)}</p><label><input data-include-reference type="checkbox"> 本次助评同时发送内部参考</label></details>`:''}
      ${t.unverified?`<label class="st-feedback" data-tone="warn"><span>旧记录缺少原量表。请展开逐项评分核对，无法核实时请暂缓评分。</span><span><input type="checkbox" data-basis> 我已核对原作业的 ${t.pts} 分制及评分依据</span></label>`:t.recovered?'<p class="st-hint">评分项取自原成绩，未保留当时的说明。</p>':''}
      ${note?`<details class="grade-text" ${note.length<600?'open':''}><summary>提交内容 · ${note.length} 字</summary><p>${e(note)}</p></details>`:'<p class="st-hint">未提取到正文。请下载原件后人工评分，或在下方准备助评摘录。</p>'}
      ${s.jsonScore?.total!=null?`<p class="st-feedback">文件自带分数 ${e(s.jsonScore.total)} 分，仅供核对。</p>`:''}
      ${history.length?`<details><summary>最近的评分记录</summary>${history.map(h=>`<p class="st-hint">${e(new Date(h.at).toLocaleString('zh-CN'))} ${e(h.by?.name||'旧记录')} ${e(h.reason||'')} 调整前 · ${e(h.previous?.total)} 分　${e(h.previous?.feedback)}</p>`).join('')}</details>`:''}
      ${reviewOpen?reviewTools(st.model,'作业要求、评分标准和已核对的摘录','生成评分建议',excerpt(s,note)):''}
      <fieldset class="grade-editor st-stack" ${reviewOpen?'':'disabled'}>
        <legend class="sr-only">评分表</legend>
        <div class="grade-total"><label>讲师评分<input type="number" inputmode="decimal" placeholder="直接给总分" min="0" max="${t.pts}" step=".1" data-score-total value="${score??''}"></label>
          <span>/ ${t.pts} 分</span>
          <p class="st-hint" data-mode-note>${items.length?'按分项合计':'可直接给总分，或展开逐项评分'}</p></div>
        <details class="grade-criteria" ${items.length?'open':''}><summary>逐项评分 · ${t.rubric.length} 项</summary>${rubricRows(t,items)}</details>
        <label>给学员的反馈<textarea rows="2" data-feedback maxlength="1500" placeholder="完成情况、建议或下一步练习">${e(s.score?.feedback||'')}</textarea></label>
        ${YSReview.recorder(score!=null)}
        <div class="st-row"><span class="st-hint">${reviewOpen?'保存后学员可见成绩与反馈。':'本场作业评审已关闭。'}</span>
          <button class="btn primary" data-ovr="${e(s.key)}">${icon('check')} 确认保存</button></div>
      </fieldset>
      <div class="st-feedback" data-stale data-tone="warn" hidden>提交或评分有更新。关闭后重新打开，核对最新版再保存。</div>
      <div class="st-feedback" data-grade-msg role="status" hidden></div>
    </section>`;
  }
  function wire(el,i){
    const s=work[i],t=basisFor(s);
    const q=sel=>el.querySelector(sel), total=q('[data-score-total]'),detail=q('.grade-criteria');
    const rows=Array.from(el.querySelectorAll('[data-row-index]'));
    const status=q('[data-grade-msg]'),note=q('[data-mode-note]'),feedback=q('[data-feedback]');
    let assisted=false,proposal;
    const read=()=>rows.map(row=>({score:row.querySelector('[data-item-score]').value,reason:row.querySelector('[data-reason]').value.trim()}));
    const recorder=YSReview.mount(el,{
      kind:'homework',key:s.key,slot:s.slot,revision:s.revision,
      read:()=>({mode:el.dataset.mode,score:total.value,feedback:feedback.value,items:read(),assisted}),
      apply:data=>{
        rows.forEach((row,j)=>{
          row.querySelector('[data-item-score]').value=data.items[j]?.score??'';
          row.querySelector('[data-reason]').value=data.items[j]?.reason||'';
        });
        total.value=data.score??'';feedback.value=data.feedback||'';
        el.dataset.mode=data.mode;assisted=data.assisted;
        if(data.mode==='items'){detail.open=true;aggregate();}
      },
      changed:()=>{el.dataset.dirty='1';proposal?.sync();},park:()=>delete el.dataset.dirty
    });
    function aggregate(){
      el.dataset.mode='items';el.dataset.dirty='1';
      const entries=read();
      const complete=entries.filter((x,j)=>R.points(x.score,t.rubric[j].pts,true)).length;
      total.value=complete===entries.length?R.sum(entries.map(x=>x.score)):'';
      recorder.auto();
      note.textContent=complete===entries.length?'按分项合计':'已核对 '+complete+' / '+entries.length+' 项';
    }
    detail.oninput=aggregate;
    for(const btn of el.querySelectorAll('[data-full]'))btn.onclick=()=>{
      rows[+btn.dataset.full].querySelector('[data-item-score]').value=t.rubric[+btn.dataset.full].pts;
      aggregate();
    };
    total.oninput=()=>{
      el.dataset.mode='total';el.dataset.dirty='1';assisted=false;recorder.auto();
      note.textContent='直接给总分，不再计入分项。';
    };
    feedback.oninput=recorder.auto;
    function showDraft(result){
      proposal=YSReview.compare(el,result,{
        label:no=>t.rubric[no-1].t,
        current:no=>({score:rows[no-1].querySelector('[data-item-score]').value,feedback:rows[no-1].querySelector('[data-reason]').value}),
        write:(no,x)=>{
          rows[no-1].querySelector('[data-item-score]').value=x.score;
          rows[no-1].querySelector('[data-reason]').value=x.feedback;
        },
        complete:comment=>{
          if(comment&&!feedback.value.trim())feedback.value=comment;
          detail.open=true;assisted=proposal.audit().some(x=>x.adopted);aggregate();
        }
      });
      if(total.value!==''&&el.dataset.mode==='total'){
        q('[data-adopt]').disabled=true;
        q('[data-adopt]').textContent='保留手填总分，可逐项采纳';
      }
      const dismiss=q('[data-ignore]');
      dismiss.addEventListener('click',()=>{suggestions.delete(s.key);sync(st);});
    }
    const assist=q('[data-assist]');
    if(assist){
      const area=document.createElement('div');
      area.className='st-feedback';area.hidden=true;area.setAttribute('role','status');
      assist.closest('.st-assist').appendChild(area);
      assist.dataset.ai=s.task;
      const text=q('[data-excerpt]'),restore=q('[data-restore]'),readDoc=q('[data-read]');
      const textStatus=q('[data-excerpt-msg]');
      const resetProposal=()=>{
        if(suggestions.delete(s.key)){q('.st-recommend').hidden=true;sync(st);}
      };
      function count(){
        q('[data-length]').textContent=text.value.length+' 字';
        assist.disabled=!text.value.trim()||text.value.length>20000;
        if(text.value.length>20000)textStatus.textContent='请删减至 20000 字以内。';
      }
      text.oninput=()=>{resetProposal();textStatus.textContent='仅修改本次摘录。';count()};
      restore.onclick=()=>{text.value=content(s);text.oninput();textStatus.textContent='已还原。';count()};
      if(readDoc)readDoc.onclick=()=>run(readDoc,async()=>{
        if(text.value!==content(s)&&text.value.trim()&&!await confirm('替换当前摘录？','将读取所选附件，替换本次编辑的文字。学员原件不会改变。','替换摘录'))return;
        const controls=[text,restore,assist,q('[data-doc]')];
        controls.forEach(b=>b.disabled=true);
        try{
          const result=await api('homework/excerpt',{key:s.key,revision:s.revision,index:Number(q('[data-doc]').value)});
          text.value=result.text;resetProposal();count();
          textStatus.textContent='已读取 '+result.read+' 份'+(result.skipped?'，跳过 '+result.skipped+' 份':'')+(result.partial?' · 摘录不完整，请核对原件。':' · 尚未发送');
          text.focus({preventScroll:true});
        }finally{controls.forEach(b=>b.disabled=false);count()}
      },area,'读取中');
      count();
      assist.onclick=()=>run(assist,async()=>{
        const controls=Array.from(el.querySelectorAll('.grade-excerpt textarea,.grade-excerpt button,.grade-excerpt select,[data-style],[data-focus]'));
        controls.forEach(b=>b.disabled=true);
        try{
          const result=await api('assist',{kind:'homework-grade',key:s.key,revision:s.revision,confirmBasis:!!q('[data-basis]')?.checked,includeReference:!!q('[data-include-reference]')?.checked,excerpt:text.value.trim(),...reviewParams(el)});
          suggestions.set(s.key,{...result,excerpt:text.value});sync(st);
          if(el.isConnected)showDraft(result);
        }finally{controls.forEach(b=>b.disabled=false)}
      },area,'正在核对');
      if(suggestions.has(s.key)){
        const pending=suggestions.get(s.key);
        if(pending.excerpt!==undefined){text.value=pending.excerpt;count();}
        showDraft(pending);
      }
    }
    q('[data-ovr]').onclick=async ev=>{
      if(saving)return;
      const btn=ev.currentTarget;
      const byItem=el.dataset.mode==='items';
      if(byItem&&read().some((x,j)=>!R.points(x.score,t.rubric[j].pts,true))){
        detail.open=true;msg(status,'请逐项给分，分值不能超过对应满分。','error');return;
      }
      if(!R.points(total.value,t.pts,true)){msg(status,'请输入 0 至 '+t.pts+' 的总分，最多一位小数。','error');return;}
      if(savedScore(s)!=null&&!recorder.reason()){msg(status,'请填写本次调整理由。','warn');q('[data-change-note]').focus();return;}
      if(savedScore(s)!=null && !(await confirm('确认更新这份评分？','目前为 '+savedScore(s)+' 分，将更新到 '+total.value+' 分。上次记录将保留。','确认更新')))return;
      saving=true;closeRequested=false;
      let saved=false;
      try{
        await run(btn,async()=>{
          const score={total:Number(total.value),feedback:feedback.value.trim(),assisted:proposal?byItem&&proposal.audit().some(x=>x.adopted):assisted,items:byItem?read():[]};
          const result=await api('score',{key:s.key,revision:s.revision,...recorder.metadata(),proposals:proposal?.audit(),confirmBasis:!!q('[data-basis]')?.checked,score});
          suggestions.delete(s.key);
          recorder.clear();
          work[i]={...s,slot:result.slot,basis:result.basis,score:result.score,revision:result.revision,reviews:[...(s.reviews||[]),...(s.score?[{at:result.score.at,by:result.score.by,reason:result.score.reason,previous:s.score}]:[])]};
          // The save response is authoritative. Allow reopening immediately even on a slow list refresh.
          const index=st.submissions.findIndex(row=>row.key===s.key);
          if(index!==-1&&st.submissions[index].revision===s.revision)st.submissions[index]=work[i];
          el.outerHTML=card(work[i],i);
          const fresh=$('detailBody').querySelector('[data-sub="'+i+'"]');
          wire(fresh,i);
          msg(fresh.querySelector('[data-grade-msg]'),'评分已保存 · 学员可查看反馈','good');
          YS.pop(fresh.querySelector('.grade-saved'));
          void refresh();
          saved=true;
        },status,'保存中');
      }finally{
        saving=false;
        if(saved&&closeRequested)void close();
        closeRequested=false;
      }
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
    if(saving){closeRequested=true;return;}
    if($('detailBody').querySelector('[data-dirty]') && !await confirm('离开当前评分？','未确认的分数不会发布。暂存成功的编辑可在本标签页内恢复。','离开',true))return;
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
    const entries=st.submissions.filter(s=>!s.basis?.unverified&&savedScore(s)==null&&content(s)&&!suggestions.has(s.key));
    if(!entries.length){
      YS.notice('没有可生成建议的待评正文，请查看已有建议或核对附件。');return;
    }
    const dlg=dialog({title:'批量生成评分建议',kicker:'仅待评作业 · 每次最多 8 份',wide:true,
      html:`<p class="st-hint">仅列出量表可核对、有可读正文且尚未生成建议的作业。旧版缺少量表的作业请逐份核对。请逐份展开检查文字，移除个人信息后再发送。</p>
        <label>按作业筛选<select data-filter><option value="">所有待评</option>${TASKS.filter(t=>entries.some(s=>s.task===t.id)).map(t=>`<option value="${e(t.id)}">${e(t.name)}</option>`).join('')}</select></label>
        <div class="grade-picks">${entries.map((s,i)=>`<div class="grade-candidate"><label class="grade-pick"><input type="checkbox" data-pick="${i}" ${i<8&&!s.partial?'checked':''}><span>${e(s.name)} · ${e(taskOf(s.task).name)} ${s.partial?'（部分正文）':''}</span><small data-result></small></label>
          <details><summary>核对摘录 · ${content(s).length} 字</summary><textarea data-snippet="${i}" maxlength="20000" rows="4" aria-label="第 ${i+1} 份发送摘录">${e(content(s))}</textarea></details></div>`).join('')}</div>
        ${reviewTools(st.model,'所选作业的摘录、要求与评分标准','生成所选建议')}`,
      foot:'<span class="st-hint" data-progress></span><button class="btn ghost" data-dismiss>关闭</button><button class="btn primary" data-check hidden>查看建议</button>'});
    let running=false;
    const picks=Array.from(dlg.node.querySelectorAll('[data-pick]'));
    const chosen=()=>picks.filter(p=>p.checked&&!p.closest('.grade-candidate').hidden&&!suggestions.has(entries[+p.dataset.pick].key));
    const btn=dlg.q('[data-assist]'), progress=dlg.q('[data-progress]');
    const normal=btn.textContent,failed=new Set();
    progress.setAttribute('role','status');
    function recount(){
      const selection=chosen(),n=selection.length;
      btn.textContent=n&&selection.every(el=>failed.has(el))?'仅重试未完成的 '+n+' 份':normal;
      btn.disabled=running||n===0||n>8;
      progress.textContent=n>8?'每次最多选择 8 份':'已选择 '+n+' / 8 份';
    }
    picks.forEach(el=>el.onchange=recount);
    dlg.q('[data-filter]').onchange=ev=>{
      let count=0;
      for(const [i,el] of picks.entries()){
        const hide=ev.target.value&&ev.target.value!==entries[i].task;
        el.closest('.grade-candidate').hidden=!!hide;
        el.checked=!hide&&!el.disabled&&!entries[i].partial&&count++<8;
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
      dlg.node.querySelectorAll('select,input,textarea').forEach(n=>n.disabled=true);
      let ready=0;
      await run(btn,async()=>{
        for(const [idx,el] of picked.entries()){
          if(!dlg.node.open)break;
          progress.textContent='正在生成 '+(idx+1)+' / '+picked.length+' · 关闭可停止后续请求';
          const s=entries[+el.dataset.pick],output=el.parentElement.querySelector('[data-result]');
          try{
            const excerpt=el.closest('.grade-candidate').querySelector('textarea').value.trim();
            if(!excerpt||excerpt.length>20000)throw Error('请核对摘录长度');
            const result=await api('assist',{kind:'homework-grade',key:s.key,revision:s.revision,excerpt,...params});
            suggestions.set(s.key,{...result,excerpt});ready++;el.checked=false;failed.delete(el);
            msg(output,'建议 '+result.draft.total+' 分','good');
          }catch(err){failed.add(el);msg(output,err.message,'error');}
          sync(st);
        }
      },dlg.status,'生成中');
      dlg.node.querySelectorAll('select,input,textarea').forEach(n=>n.disabled=false);
      for(const el of picks){
        if(!suggestions.has(entries[+el.dataset.pick].key))continue;
        el.disabled=true;
        el.closest('.grade-candidate').querySelector('textarea').readOnly=true;
      }
      running=false;recount();
      dlg.q('[data-check]').hidden=!suggestions.size;
      progress.textContent='已生成 '+ready+' 份，'+(picked.length-ready)+' 份未完成。未修改任何成绩。'+
        (ready<picked.length?'已保留摘录，只勾选未完成项。确认重试会再次调用模型。':'');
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
