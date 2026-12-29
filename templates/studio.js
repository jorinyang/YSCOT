// Room-bound controls and accessible dialogs shared by the two instructor workspaces.
window.YSStudio=(()=>{
  'use strict';
  const R=YSAssessment, $=id=>document.getElementById(id), e=YS.escape, icon=YS.icon;
  const room=()=>String(window.ROOM||new URLSearchParams(location.search).get('room')||'ROOM0').toUpperCase();
  const route=path=>path+(path.includes('?')?'&':'?')+'room='+encodeURIComponent(room());
  const api=(name,data)=>YS.json((window.YSCOT_API||'')+route('/api/admin/'+name),data);
  const clone=x=>JSON.parse(JSON.stringify(x));
  function storage(key,value){
    key='yscot:'+room()+':'+key;
    try{
      if(value===null)sessionStorage.removeItem(key);
      else if(value!==undefined) sessionStorage.setItem(key,JSON.stringify(value));
      else return JSON.parse(sessionStorage.getItem(key));
      return true;
    }catch{return null;}
  }
  function update(el,html){
    if(!el||el.ysHtml===html)return;
    el.ysHtml=html;
    el.innerHTML=html;
  }
  function msg(el,message='',kind=''){
    if(!el)return;
    el.textContent=message;
    el.dataset.tone=kind;
    el.hidden=!message;
  }
  function busy(el,on,label){
    if(on){
      el.ysLabel=el.innerHTML;el.ysDisabled=el.disabled;el.disabled=true;
      el.setAttribute('aria-busy','true');
      el.innerHTML=`<i class="st-spinner" aria-hidden="true"></i>${e(label||'处理中')}`;
    }else{
      el.innerHTML=el.ysLabel;el.disabled=el.ysDisabled;el.removeAttribute('aria-busy');
    }
  }
  async function run(el,job,status,busyLabel){
    if(!el||el.getAttribute('aria-busy')==='true')return;
    busy(el,true,busyLabel);
    msg(status);
    try{return await job();}
    catch(err){
      if(status)msg(status,err.message,'error');
      else YS.notice(err.message,true);
    }finally{busy(el,false);}
  }
  let uid=0;
  function dialog({title,kicker='',html='',foot='',wide=false,fit=false,confirmClose}){
    const node=document.createElement('dialog'), id='st-dlg-'+(++uid);
    node.className='studio st-dialog'+(wide?' wide':'')+(fit?' compact':'');
    node.setAttribute('aria-labelledby',id);
    node.innerHTML=`<div class="st-dialog-head"><div>${kicker?'<div class="st-tag">'+e(kicker)+'</div>':''}<h2 id="${id}">${e(title)}</h2></div><button class="btn ghost st-icon" data-dismiss aria-label="关闭">${icon('close')}</button></div>
      <div class="st-dialog-scroll">${html}</div><div class="st-feedback" role="status" hidden></div>
      <div class="st-dialog-foot">${foot}</div>`;
    const q=selector=>node.querySelector(selector), close=()=>node.close();
    const request=async()=>{
      if(node.dataset.saving)return;
      if(confirmClose && confirmClose() && !(await confirm('离开本次编辑？','这次没有保存的修改会丢失。','离开',true)))return;
      close();
    };
    node.addEventListener('cancel',ev=>{ev.preventDefault();request();});
    node.addEventListener('click',ev=>{if(ev.target.closest('[data-dismiss]'))request();});
    node.addEventListener('close',()=>node.remove(),{once:true});
    document.body.append(node);
    node.showModal();
    YS.animate(node,[{opacity:0,transform:'translateY(16px) scale(.975)'},{opacity:1,transform:'none'}],260);
    const status=q('.st-feedback'), body=q('.st-dialog-scroll');
    const act=(button,handler,busyLabel)=>run(button,async()=>{
      node.dataset.saving='1';
      try{await handler();}finally{delete node.dataset.saving;}
    },status,busyLabel);
    return {node,q,close,body,status,act};
  }
  function confirm(title,description,label='确认',danger=false){
    return new Promise(resolve=>{
      const dlg=dialog({title,fit:true,html:`<p class="st-confirm">${e(description)}</p>`,
        foot:`<button class="btn ghost" data-dismiss>取消</button><button class="btn ${danger?'danger':'primary'}" data-proceed>${e(label)}</button>`});
      dlg.q('[data-proceed]').onclick=()=>{resolve(true);dlg.close();};
      dlg.node.addEventListener('close',()=>resolve(false),{once:true});
      dlg.q(danger?'button[data-dismiss]':'[data-proceed]').focus();
    });
  }
  function exportJson(name,value){
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download=name+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function modelLink(model){
    return `<a class="st-model" data-revision="${e(model?.revision)}" href="${route('/ops')}#model" target="_blank" rel="noopener" title="在新窗口设置本场模型">${icon('bolt')}${e(model?.hasKey?model.model:'设置课堂模型')}${icon('upRight')}</a>`;
  }
  function sourceFields(){
    return `<div class="st-pair"><label>授课对象<input data-audience maxlength="150" placeholder="例如 新入职的项目经理"></label>
      <label>难度<select data-level>${['基础','应用','综合'].map(v=>' <option>'+v+'</option>').join('')}</select></label></div>
      <label>课程素材<textarea data-source maxlength="12000" rows="5" placeholder="粘贴课程大纲、知识点或已脱敏案例" required></textarea></label>
      <label>设计重点<textarea data-focus rows="2" maxlength="500" placeholder="希望考查什么，哪些范围需要避开"></textarea></label>`;
  }
  function sourceData(dlg){
    const read=k=>dlg.q('[data-'+k+']').value.trim();
    if(!read('source')){dlg.q('[data-source]').focus();throw Error('请先填写课程素材');}
    return {modelRevision:dlg.q('.st-model')?.dataset.revision||undefined,audience:read('audience'),level:read('level'),source:read('source'),focus:read('focus')};
  }
  function reviewTools(model,what,label='生成评分建议',preview=''){
    return `<section class="st-assist"><div class="st-row"><strong>${icon('bolt')} 模型助评</strong>${modelLink(model)}</div>
      ${preview}
      <div class="st-review-settings"><label>反馈模板<select data-style>${Object.entries(R.styleNames).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>本次侧重<input data-focus maxlength="500" placeholder="可选，例如重点看证据是否充分"></label><button class="btn st-glow" data-assist>${e(label)}</button></div>
      <p class="st-hint">点击后，${e(what)}将发送到所选模型。请先确认内容适合外发。建议需讲师复核。</p>
      <div class="st-recommend" hidden></div></section>`;
  }
  function reviewParams(el){
    return {modelRevision:el.querySelector('.st-model')?.dataset.revision||undefined,style:el.querySelector('[data-style]').value,focus:el.querySelector('[data-focus]').value.trim()};
  }
  function recommend(el,result,apply){
    const area=el.querySelector('.st-recommend');
    const {draft,model}=result;
    area.innerHTML=`<div class="st-row"><strong>建议 ${e(draft.total)} 分</strong><span class="st-hint">${e(model)} · 待复核</span></div>
      ${draft.items.map(x=>`<p><b>${e(result.labels?.[x.no-1]||('第 '+x.no+' 题'))} · ${e(x.score)} 分</b> ${e(x.reason)}</p>`).join('')}
      <p>${e(draft.feedback)}</p><div class="st-actions"><button class="btn sm primary" data-adopt>填入评分表</button><button class="btn sm ghost" data-ignore>忽略建议</button></div>`;
    area.querySelector('[data-adopt]').onclick=()=>{
      apply(draft);
      area.innerHTML='<p>已填入，可继续调整。确认保存后才会更新成绩。</p>';
      YS.pop(area);
    };
    area.querySelector('[data-ignore]').onclick=()=>{area.hidden=true;};
    area.hidden=false;
    YS.reveal(area);
    if(area.closest('dialog[open]'))area.scrollIntoView({block:'nearest',behavior:YS.reduce.matches?'auto':'smooth'});
  }
  function segments(list,total,style=''){
    return `<div class="st-segments ${style}" aria-hidden="true">${list.map((x,i)=>`<span style="--i:${i};--w:${total?Math.max(0,Number(x)||0)/total*100:0}%"></span>`).join('')}</div>`;
  }
  return {R,$,e,icon,route,room,api,clone,storage,update,msg,run,dialog,confirm,exportJson,modelLink,sourceFields,sourceData,reviewTools,reviewParams,recommend,segments};
})();
