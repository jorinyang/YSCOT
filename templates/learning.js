// Load only when requested. Routine classroom polling never fetches private history.
(()=>{
  'use strict';
  const {escape:e}=YS, open=document.getElementById('openLearning');
  if(preview){open.hidden=true;return;}
  const label=x=>x?.score!=null?`${x.score} / ${x.max??'—'}`:x?.status||'—';
  const when=value=>!value?'未记录':/^\d{4}-\d\d-\d\dT/.test(value)?new Date(value).toLocaleString('zh-CN',{hour12:false}):value;
  const rate=x=>!x?.max||x.score==null?null:Math.round(1000*x.score/x.max)/10;
  const attempt=x=>x?.round?'第 '+x.round+' 轮':'练习';
  function overview(data){
    const current=data.rounds.find(x=>x.current),best=data.rounds.find(x=>x.id===data.best),final=data.rounds.find(x=>x.id===data.final);
    return `<div class="study-line">${[['本轮',current],['最高得分率',best],['最终成绩',final]].map(([name,x],i)=>
      `<div><small>${name}</small><strong>${i===1&&x?rate(x)+'%':e(label(x))}</strong><small>${x?attempt(x):'暂无'}</small></div>`
    ).join('')}</div><p class="small">最终成绩取最近一轮已公布成绩。未交卷、待复核和待公布不覆盖上次结果。</p>`;
  }
  function entry(x,i){
    const exam=x.domain==='quiz',percent=rate(x),requests=x.requests||[];
    return `<article class="study-entry" data-result="${i}">
      <div class="hw-head"><b>${exam?attempt(x):e(x.title)}</b><strong>${e(label(x))}</strong></div>
      <div class="small">${exam?(x.current?'本轮':'往期'):(x.current?'最新提交':'之前提交')+(x.version?' · 第 '+x.version+' 版':' · 原版本未记录')} · ${e(when(x.at))}</div>
      ${percent!=null?`<div class="study-bar" aria-label="得分率 ${percent}%"><i style="--grade:${Math.min(percent/100,1)}"></i></div>`:''}
      ${x.score!=null?`<p class="small">确认时间　${e(when(x.confirmedAt))}</p>`:''}
      ${x.files?.length?`<p class="small">附件　${x.files.map(e).join('、')}</p>`:''}
      ${x.feedback?`<p>${e(x.feedback)}</p>`:''}
      ${x.comments?.map(c=>`<p><b>${e(c.label||('第 '+c.no+' 题'))}</b>　${e(c.text)}</p>`).join('')||''}
      ${requests.map(q=>`<div class="study-answer"><p class="small">${e(when(q.at))} · ${q.reply?'已答复':'等待讲师核对'}</p><p>${e(q.text)}</p>
        ${q.reply?`<p><b>讲师答复</b>　${e(q.reply)}</p><small>${e(when(q.answeredAt))}</small>`:''}</div>`).join('')}
      ${x.score!=null&&!requests.some(q=>!q.reply)?`<details><summary>申请更正</summary><form data-correct="${i}">
        <label>需要核对的内容<textarea required name="text" rows="3" maxlength="500" placeholder="请说明题号、评分项和依据"></textarea></label>
        <p class="small" role="status"></p><button class="btn sm" type="submit">发送给讲师</button></form></details>`:''}
    </article>`;
  }
  open.onclick=()=>{
    const identity={name:me.name,tail:me.tail};
    const api=data=>YS.json(API+'/api/learning',{...identity,...data});
    const d=document.createElement('dialog');
    d.className='study-log';d.setAttribute('aria-labelledby','studyTitle');
    d.innerHTML=`<div class="study-top hw-head"><div><span class="small">${e(ROOM)} · ${e(identity.name)}</span><h2 id="studyTitle">学习记录</h2></div>
      <button type="button" class="btn sm ghost" data-close>关闭</button></div>
      <div data-view><p class="small" role="status">正在核对本场记录…</p></div>`;
    const view=d.querySelector('[data-view]');
    d.querySelector('[data-close]').onclick=()=>d.close();
    d.addEventListener('close',()=>d.remove(),{once:true});
    document.body.appendChild(d);d.showModal();YS.reveal(d);
    async function load(data,selected,jump){
      try{
        data??=await api({action:'list'});
        if(!d.open)return;
        if(data.needsCode){
          view.innerHTML=`<p>请使用首次签到的设备，或请讲师核对身份后在「教学记录」发放一次性查看码。</p>
            <form data-claim><label>学习记录查看码<input name="code" maxlength="12" autocomplete="one-time-code" required></label>
            <p class="small">有效期 10 分钟。确认后，原设备将不能查看历史记录。</p>
            <p role="status"></p><button type="submit" class="btn primary">在本设备查看</button></form>`;
          const f=view.querySelector('form');
          f.onsubmit=async ev=>{
            ev.preventDefault();const b=f.querySelector('button');b.disabled=true;
            try{await api({action:'claim',code:f.elements.code.value});await load();}
            catch(err){f.querySelector('[role=status]').textContent=err.message;}finally{b.disabled=false;}
          };
          return;
        }
        selected??=data.rounds.length?'rounds':'works';
        const rows=data[selected];
        view.innerHTML=`<div class="study-tabs">${[['rounds','历次考试'],['works','作业记录']].map(([k,n])=>
          `<button type="button" class="btn sm ghost" data-study="${k}" aria-pressed="${k===selected}">${n} · ${data[k].length}</button>`).join('')}</div>
          ${selected==='rounds'?overview(data):''}
          ${rows.map(entry).join('')||'<div class="study-entry">暂无可核对记录</div>'}
          <p class="small">仅展示本次签到可核实的记录。历史身份或原版本不明时，请联系讲师。</p>`;
        for(const b of view.querySelectorAll('[data-study]'))b.onclick=()=>load(data,b.dataset.study);
        for(const f of view.querySelectorAll('form[data-correct]'))f.onsubmit=async ev=>{
          ev.preventDefault();const row=rows[+f.dataset.correct],b=f.querySelector('button');
          b.disabled=true;
          try{
            const result=await api({action:'correct',record:row.id,revision:row.revision,text:f.elements.text.value});
            await load(result,selected,row.id);
          }catch(err){f.querySelector('[role=status]').textContent=err.message;}finally{b.disabled=false;}
        };
        YS.cascade([...view.querySelectorAll('article')].slice(0,5));
        if(jump)view.querySelector('[data-result="'+rows.findIndex(x=>x.id===jump)+'"]')?.scrollIntoView({block:'nearest'});
      }catch(err){
        view.innerHTML=`<p role="alert">${e(err.message)}</p><button class="btn sm ghost">重新载入</button>`;
        view.querySelector('button').onclick=()=>load();
      }
    }
    load();
  };
})();
