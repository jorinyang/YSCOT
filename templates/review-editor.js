// A personal review draft never changes the learner's grade. The record's
// server revision is checked again when a draft or final grade is committed.
window.YSReview=(()=>{
  'use strict';
  const {e,api,run,msg,storage,confirm}=YSStudio;
  const recorder=(required=false)=>`<section class="review-notes" data-recorder>
    <label>复核备注${required?' · 本次调整必填':' · 仅教学团队可见'}
      <textarea data-change-note maxlength="500" rows="2" placeholder="调整了哪项分数，依据是什么？"></textarea></label>
    <div class="st-row"><span class="st-hint" data-owner></span><button type="button" class="btn ghost sm" data-save-draft>暂存草稿</button></div>
    <div class="st-hint" data-personal></div><div role="status" data-draft-msg class="st-hint"></div>
    <div class="st-stack" data-recovery hidden></div></section>`;

  function mount(root,{kind,key,slot,revision,read,apply,changed,park,archive}){
    const el=root.querySelector('[data-recorder]'),q=s=>el.querySelector(s);
    const localKey='review/'+slot.id,area=q('[data-recovery]'),status=q('[data-draft-msg]');
    const reason=q('[data-change-note]'),store=q('[data-save-draft]');
    const snapshot=()=>({...read(),reason:reason.value});
    let saved=storage(localKey);
    if(saved&&!(saved.expires>Date.now())){storage(localKey,null);saved=null;}
    q('[data-owner]').textContent='复核人 · '+slot.by.name;
    q('[data-personal]').textContent='编辑时仅在本标签页恢复，最长 24 小时。点击暂存后，本账号可跨设备恢复 7 天。确认成绩时清除本人本稿。';
    const auto=()=>{
      const now=Date.now();
      const ok=storage(localKey,{basedOn:revision,savedAt:now,expires:now+86400000,data:snapshot()});
      msg(status,ok?'编辑内容已在本标签页暂存':'本机暂存失败，请点「暂存草稿」保存到账号',ok?'':'warn');
      changed();
    };
    reason.oninput=auto;
    async function persist(action){
      const data=snapshot();
      const result=await api('review-draft',{kind,key,archive,action,revision,draftRevision:slot.draft?.id||'',data});
      slot=result.slot;
      if(action==='save'&&JSON.stringify(snapshot())===JSON.stringify(data))park();
      if(action==='clear'||JSON.stringify(snapshot())===JSON.stringify(data)){
        storage(localKey,null);saved=null;
      }
      draw();
      msg(status,action==='save'?'已暂存到本人账号，成绩未改变':'已清除本人的暂存副本','good');
    }
    function draw(){
      const all=[{name:'本标签页',value:saved},{name:'个人暂存',value:slot.draft}].filter(r=>r.value);
      area.hidden=!all.length;
      area.innerHTML=all.map(({name,value},i)=>{
        const conflict=value.basedOn!==revision;
        const d=value.data;
        const text=[d.score!==undefined?'总分 '+(d.score||'—'):'',d.feedback,
          ...(d.items||[]).map((x,j)=>(j+1)+' · '+(x.score||'—')+' 分 '+(x.reason||x.feedback||'')),d.reason].filter(Boolean).join('\n');
        return `<div class="personal-draft"><div class="st-row">
          <b>${name} · ${e(new Date(value.savedAt).toLocaleString('zh-CN'))}</b>
          <button type="button" class="btn sm" data-resume="${i}" ${conflict?'disabled':''}>恢复到评分表</button></div>
          ${conflict?'<p class="st-hint" data-tone="warn" data-conflict>原稿或成绩已更新，不能直接恢复。请复制所需文字，核对最新记录。</p>':''}
          <details ${conflict?'open':''}><summary>查看并复制草稿</summary><textarea readonly aria-label="可复制的评审草稿" rows="4">${e(text)}</textarea></details></div>`;
      }).join('')+(all.length?'<button type="button" class="btn ghost sm" data-forget>清除暂存副本</button>':'');
      area.querySelectorAll('[data-resume]').forEach(btn=>btn.onclick=async()=>{
        const d=all[+btn.dataset.resume].value;
        if(d.basedOn!==revision)return;
        if(!await confirm('恢复个人草稿？','将覆盖当前表单中的未保存编辑，不会直接改变成绩。','恢复草稿'))return;
        apply(d.data);reason.value=d.data.reason||'';auto();msg(status,'草稿已恢复，请复核再确认。','good');
      });
      const forget=q('[data-forget]');
      if(forget)forget.onclick=async()=>{
        if(await confirm('清除本次暂存？','本标签页和账号内的这份暂存将被清除，已确认的成绩不变。','清除暂存',true))
          run(forget,()=>persist('clear'),status);
      };
    }
    draw();
    store.onclick=()=>run(store,()=>persist('save'),status,'暂存中');
    return {auto,reason:()=>reason.value.trim(),metadata:()=>({draftRevision:slot.draft?.id||'',reason:reason.value.trim()}),
      clear:()=>storage(localKey,null)};
  }

  // Keep suggestions and live marks side by side. Writing to a filled field
  // requires the button for that specific row; batch adoption only fills gaps.
  function compare(root,result,{label,current,write,complete}){
    const area=root.querySelector('.st-recommend'),{draft,model}=result;
    const adopted=new Map(),flagged=draft.items.filter(x=>x.needsReview).length;
    area.innerHTML=`<div class="st-row"><b>建议 ${e(draft.total)} 分 · ${e(model)}</b>
      <span class="st-hint">仅供复核，确认前不会公布</span></div>
      ${flagged?`<p class="st-hint" data-tone="warn" role="status">${flagged} 项待核实，批量采纳将跳过。请对照原文逐项决定。</p>`:''}
      ${draft.items.map(x=>`<div class="review-proposal" data-proposal="${x.no}" data-verify="${!!x.needsReview}">
        <strong>${e(label(x.no))}</strong><div class="proposal-pair">
          <div><span>我的评分</span><b data-manual></b><p data-manual-note></p></div>
          <div><span>模型建议</span><b>${e(x.score)} 分</b><p>${e(x.reason)}</p>
            ${x.parts?.length?`<ul class="mark-parts" aria-label="建议得分明细">${x.parts.map(p=>`<li><span>${e(p.name)}</span><strong>${e(p.earned)} / ${e(p.max)}</strong></li>`).join('')}</ul>`:''}
            ${x.evidence?`<blockquote><span>作答原文</span>${e(x.evidence)}</blockquote>`:''}
            ${x.uncertainty?`<p class="st-hint" data-tone="warn">待核实　${e(x.uncertainty)}</p>`:''}</div>
        </div><div class="st-actions"><button class="btn sm" type="button" data-use="${x.no}">采纳本项</button>
          <button class="btn sm ghost" type="button" data-undo-suggestion="${x.no}" hidden>撤销采纳</button></div></div>`).join('')}
      <p>${e(draft.feedback)}</p>${draft.feedbackWarning?`<p class="st-hint" data-tone="warn">${e(draft.feedbackWarning)}</p>`:''}
      <div class="st-actions"><button type="button" class="btn sm primary" data-adopt>只补空项</button>
      <button type="button" class="btn sm ghost" data-ignore>收起建议</button></div>`;
    const empty=x=>x.score===''&&!x.feedback.trim();
    function sync(){
      for(const x of draft.items){
        const node=area.querySelector('[data-proposal="'+x.no+'"]'),c=current(x.no);
        if(!node)continue;
        node.querySelector('[data-manual]').textContent=c.score===''?'未评分':c.score+' 分';
        node.querySelector('[data-manual-note]').textContent=c.feedback||'未写评语';
        node.querySelector('[data-use]').textContent=adopted.has(x.no)?'重新采纳':x.needsReview?'核对后采纳':empty(c)?'采纳本项':'替换本项';
        node.querySelector('[data-undo-suggestion]').hidden=!adopted.has(x.no);
      }
    }
    function adopt(x){
      if(!adopted.has(x.no))adopted.set(x.no,current(x.no));
      write(x.no,{score:x.score,feedback:x.reason,assisted:true});
    }
    area.querySelectorAll('[data-use]').forEach(btn=>btn.onclick=async()=>{
      const x=draft.items.find(v=>v.no===+btn.dataset.use);
      if(x.needsReview&&!await confirm('已核对本项依据？',x.uncertainty,'仍采纳 '+x.score+' 分'))return;
      if(!area.isConnected)return;
      adopt(x);complete();sync();
    });
    area.querySelectorAll('[data-undo-suggestion]').forEach(btn=>btn.onclick=()=>{
      const no=+btn.dataset.undoSuggestion;
      if(!adopted.has(no))return;
      write(no,adopted.get(no));adopted.delete(no);complete();sync();
    });
    area.querySelector('[data-adopt]').onclick=()=>{
      const eligible=draft.items.filter(x=>!x.needsReview&&empty(current(x.no)));
      if(!eligible.length){YS.notice(flagged?'没有可批量采纳的空项，请逐项核实':'已填写的分数和评语全部保留，可逐项替换');return;}
      eligible.forEach(adopt);complete(!draft.feedbackWarning&&eligible.length===draft.items.length?draft.feedback:'');sync();
    };
    area.querySelector('[data-ignore]').onclick=()=>{area.hidden=true;};
    area.hidden=false;sync();YS.reveal(area);
    return {sync,audit:()=>draft.items.map(x=>{
      const score=current(x.no).score;
      return {no:x.no,score:x.score,adopted:adopted.has(x.no)&&score!==''&&Number(score)===x.score};
    })};
  }
  return {recorder,mount,compare};
})();
