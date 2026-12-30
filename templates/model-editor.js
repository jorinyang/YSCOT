// One editor in both workspaces. All requests carry a room and a revision.
// Never persist an unfinished connection setting in storage or the URL.
'use strict';
window.YSModelEditor=function({mount,room='',after}){
  const prefix=room?'md':'m',id=x=>prefix+x,$=x=>document.getElementById(id(x));
  const guideId=room?'modelGuide':'modelFlow',msgId=room?'mdStat':'mMsg';
  mount.innerHTML=`<div class="ys-model">
    <div class="ys-model-title"><h2>课堂模型</h2><a id="${guideId}" href="/flow#model/1" class="ys-link" target="_blank" rel="noopener">查看协作流程 ${YS.icon('upRight')}</a></div>
    <p class="small">课程生成、作业设计、命题与助评共用本场设置。保存前可以先测试，建议由讲师确认后采用。未配置也可以手工操作。</p>
    ${room?`<p class="ys-model-fixed">应用场次　<b>${YS.escape(room)}</b>　<a class="ys-link" href="/home?room=${encodeURIComponent(room)}#model">切换场次 ${YS.icon('arrow')}</a></p>`:
      '<label>应用场次<select id="mRoom" disabled></select></label>'}
    <div class="ys-model-fields">
      <label>服务地址<input id="${id('Base')}" type="url" inputmode="url" spellcheck="false" required autocomplete="off" disabled></label>
      <label>模型名称<input id="${id('Model')}" required spellcheck="false" autocomplete="off" disabled></label>
      <label>API Key<input id="${id('Key')}" type="password" autocomplete="new-password" placeholder="留空保留本场密钥" disabled></label>
    </div>
    <div class="ys-model-tools"><button class="btn" id="${id('Test')}" disabled>测试连通性</button>
      <button class="btn primary" id="${id('Save')}" disabled>保存设置</button>
      <button class="btn ghost" id="${id('Retry')}" hidden>重新读取</button></div>
    <div class="ys-model-message small" id="${msgId}" role="status">正在读取本场设置…</div>
    <p data-model-revision class="small"></p>
    <p class="small">切换服务地址时请重新填写密钥。测试只发送一条固定的连通性请求，不包含学员和课程数据。</p>
  </div>`;
  const status=document.getElementById(msgId),guide=document.getElementById(guideId);
  const tag=mount.querySelector('[data-model-revision]');
  const fields=['Base','Model','Key'].map($),buttons=[$('Test'),$('Save')];
  let dirty=false,busy=false,rev='',code=room,allowed=!room,stale=false;
  function lock(on){
    [...fields,...buttons].forEach(el=>el.disabled=on||!allowed||!rev);
    $('Retry').disabled=on;
    if(!room)$('Room').disabled=on||!$('Room').options.length;
  }
  function note(message,type=''){
    status.dataset.kind=type;
    status.textContent=(code?code+' · ':'')+message;
  }
  function clear(){
    dirty=stale=false;rev='';code=room;
    lock(true);fields.forEach(x=>x.value='');tag.textContent='';
    guide.href='/flow#model/1';
  }
  function ready(m,key){
    rev=m.revision;code=key;dirty=stale=false;
    $('Base').value=m.baseUrl||'';$('Model').value=m.model||'';$('Key').value='';
    guide.href='/flow?room='+encodeURIComponent(key)+'#model/1';
    note(m.hasKey?'已配置 '+m.model:'尚未配置模型服务');
    tag.textContent='适用场次 '+code+'　·　'+(rev==='initial'?'初始设置':'版本 '+rev.slice(0,8));
    $('Retry').hidden=false;
    lock(false);
  }
  const picker=room?null:YSModelRoom({select:$('Room'),status,retry:$('Retry'),dirty:()=>dirty,clear,ready,refreshable:true});
  function conflict(){
    stale=true;
    note('内容已更新。本页修改已保留，请先核对并重新读取，再决定如何修改。','warn');
    $('Retry').hidden=false;
  }
  function sync(data){
    if(!room||!data)return;
    allowed=YSAccess.can(data.role,'manage');
    if(!allowed){
      clear();$('Retry').hidden=true;
      note('模型设置由场次负责人管理。你仍可使用已配置的教学工具。');return;
    }
    if(busy||!data.model||rev===data.model.revision)return;
    if(dirty){conflict();return;}
    ready(data.model,room);
  }
  async function reload(){
    if(!allowed||busy)return;
    busy=true;lock(true);note('正在读取…');
    try{
      const d=await YS.json('/api/admin/state?view=settings&room='+encodeURIComponent(code));
      if(d.room!==code)throw Error('请重新核对场次');
      ready(d.model,d.room);
    }catch(e){note(e.message,'warn');}
    finally{busy=false;lock(false);}
  }
  if(room)$('Retry').onclick=()=>{
    if(!dirty)return reload();
    GTSC.confirm({title:'重新读取本场模型？',message:'本页未保存的设置将被替换。',submitText:'重新读取',onConfirm:reload});
  };
  fields.forEach(el=>el.oninput=()=>{
    dirty=true;if(stale)conflict();else note('修改尚未保存','dirty');
  });
  window.addEventListener('beforeunload',event=>{
    if(!dirty)return;
    event.preventDefault();event.returnValue='';
  });
  async function act(test){
    if(!allowed||!code||busy||!rev||fields.some(el=>!el.reportValidity()))return;
    if(stale){conflict();return;}
    const btn=$(test?'Test':'Save');
    busy=true;lock(true);btn.setAttribute('aria-busy','true');
    note(test?'正在测试连接…':'正在保存…');
    try{
      const url=picker?picker.route('/api/admin/model'):'/api/admin/model?room='+encodeURIComponent(code);
      const d=await YS.json(url,{action:test?'test':'save',revision:rev,baseUrl:$('Base').value.trim(),model:$('Model').value.trim(),apiKey:$('Key').value.trim()});
      if(test){
        note('连接正常 · '+d.model+' · '+d.ms+' 毫秒'+(dirty?' · 尚未保存':''),'good');
      }else{
        if(d.room!==code)throw Error('场次已变化，请重新核对');
        ready(d.model,code);picker?.setRevision(rev);
        note('已保存模型设置','good');YS.pop(btn);
        if(after)await after();
      }
    }catch(e){
      if(e.status===409)conflict();else note(e.message+(dirty?' · 尚未保存':''),'warn');
    }finally{busy=false;btn.removeAttribute('aria-busy');lock(false);}
  }
  $('Test').onclick=()=>act(true);$('Save').onclick=()=>act(false);
  return {load:()=>picker?picker.load():reload(),sync,dirty:()=>dirty};
};
