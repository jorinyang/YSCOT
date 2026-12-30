(()=>{
  'use strict';
  const $=id=>document.getElementById(id),esc=YS.escape;
  let available=[];
  const scope=YSModelRoom({select:$('pkgScope'),status:$('pkgModel'),refreshable:true,retry:$('pkgRetry'),
    clear(){
      $('pkgSettings').href='/home#model';
      $('aimsg').textContent=$('genMsg').textContent='';
    },
    ready(m,code){$('pkgSettings').href='/home?room='+encodeURIComponent(code)+'#model'}
  });
  async function generate(path,body){
    const route=scope.route(path),revision=scope.revision();
    const lock=[$('pkgScope'),$('pkgRetry'),$('genFile'),...tabs,...document.querySelectorAll('#builder textarea,#genTitle')];
    const flags=lock.map(x=>x.disabled);
    lock.forEach(x=>x.disabled=true);
    try{return await YS.json(route,{...body,modelRevision:revision})}
    finally{lock.forEach((x,i)=>x.disabled=flags[i])}
  }
  const tabs=Array.from(document.querySelectorAll('[data-kind]'));
  function choose(kind){
    $('modelSource').hidden=kind==='uploadForm';
    if(kind!=='uploadForm'&&!scope.current())scope.load();
    tabs.forEach(b=>{
      const active=b.dataset.kind===kind;
      b.setAttribute('aria-pressed',String(active));
      $(b.dataset.kind).hidden=!active;
      if(active){YS.reveal($(kind));YS.slideMark(b.parentElement,b)}
    });
  }
  function builder(open){
    $('newPackage').setAttribute('aria-expanded',String(open));
    $('builder').hidden=!open;
    if(open){
      choose(document.querySelector('[data-kind][aria-pressed=true]')?.dataset.kind||'uploadForm');
      YS.reveal($('builder'));
    }
  }
  tabs.forEach(b=>b.onclick=()=>choose(b.dataset.kind));
  $('newPackage').onclick=()=>builder($('builder').hidden);
  function render(){
    const q=$('pkgSearch').value.trim().toLowerCase();
    const list=available.filter(p=>(p.title+' '+p.id).toLowerCase().includes(q));
    $('pkgN').textContent=list.length+' 份';
    $('tbl').innerHTML=list.map(p=>{
      const id=encodeURIComponent(p.id);
      return `<article class="file-row">
        <div><h3>${esc(p.title)}</h3><code>${esc(p.id)}</code></div>
        <div class="row">
          <a class="btn sm" href="/pkg/${id}/index.html" target="_blank" rel="noopener">预览</a>
          <a class="btn sm ghost" href="/shell?pkg=${id}" target="_blank" rel="noopener">播放</a>
          <a class="btn sm ghost" href="/package-edit?pkg=${id}">编辑</a>
          <button class="btn sm danger" data-del="${id}">删除</button>
        </div>
      </article>`;
    }).join('')||'<div class="ys-empty">'+(q?'未找到对应课程包':'还没有课程包，可以上传 HTML 或用素材生成。')+'</div>';
  }
  async function load(){
    try{
      available=(await YS.json('/api/packages')).packages||[];
      render();
      if(!available.length)builder(true);
    }catch(error){$('tbl').textContent=error.message}
  }
  $('pkgSearch').oninput=render;
  $('tbl').onclick=e=>{
    const btn=e.target.closest('[data-del]');if(!btn)return;
    const item=available.find(x=>x.id===btn.dataset.del);if(!item)return;
    GTSC.confirm({title:'移出备课库',message:'确认移出“'+item.title+'”？原分享地址将停止访问，已复制到课堂的内容会保留。',submitText:'确认移出',danger:true,
      onConfirm:async()=>{await YS.json('/api/packages/delete',{id:item.id});await load();YS.notice('已移出备课库')}});
  };
  function submit(form,button,status,busy,action){
    $(form).onsubmit=async e=>{
      e.preventDefault();
      if($(button).disabled)return;
      $(button).disabled=true;
      $(button).setAttribute('aria-busy','true');
      $(status).textContent=busy;
      $(status).classList.remove('failure');
      try{
        if(await action()===false)return;
        $('pkgSearch').value='';
        await load();
        YS.reveal($('tbl').firstElementChild);
      }catch(error){
        $(status).classList.add('failure');
        $(status).textContent=error.message||'未能完成，请重试';
      }finally{$(button).disabled=false;$(button).removeAttribute('aria-busy')}
    };
  }
  submit('uploadForm','upload','msg','正在上传…',async()=>{
    const file=$('file').files[0];
    if(!file||!file.size||!/\.html?$/i.test(file.name))throw Error('请选择非空的 HTML 文件');
    if(file.size>20*1024*1024)throw Error('文件请控制在 20 MB 以内');
    const title=$('title').value.trim()||file.name;
    const r=await fetch('/api/packages?title='+encodeURIComponent(title),{method:'POST',headers:{'Content-Type':'text/html'},body:file});
    const d=await r.json();
    if(!r.ok||!d.ok)throw Error(d.error||'上传失败');
    $('msg').textContent='已上传 '+title;
    $('uploadForm').reset();
  });
  function showCandidate(job){
    const {series,fallback,course,errors,counts}=job;
    const status=$(series?'genMsg':'aimsg'),form=$(series?'seriesForm':'singleForm');
    const route=scope.route('/api/generate/confirm'),q=counts.quiz;
    const message=fallback?'未得到合格大纲 · 以下为原文排版':errors.length?'部分内容需核对':'大纲已通过格式检查';
    status.textContent=message+'，尚未保存';
    const dlg=YSStudio.dialog({title:job.title,kicker:scope.current()+' · '+(series?'整套课程':'课程页')+'预览',wide:true,
      html:`<div class="preview-grade" data-warning="${fallback||!!errors.length}">
        <strong>${message}</strong><p>${errors.map(esc).join('。')}</p>
        <span>${esc(job.model)} · ${course.sections.length} 页 · 预览保留 20 分钟</span>
        ${fallback?'<p>下方按你输入的文字分页，未生成有效大纲。可以重试、明确采用原文，或退出并保留输入。</p>':''}</div>
        ${series?`<div class="st-hint">题库 ${Object.values(q).reduce((a,b)=>a+b,0)} 道 · 素材 ${counts.materials} 份 · 作业 ${counts.homework} 项
        <p>宣传页　${esc(job.promo||'未生成')}</p></div>`:''}
        <div class="outline-preview">${course.sections.slice(1).map((p,i)=>`<section><small>${String(i+2).padStart(2,'0')}</small>
          <div><strong>${esc(p.title)}</strong>${p.items.map(t=>`<p>${esc(t)}</p>`).join('')}</div></section>`).join('')}</div>
        ${job.work.length?`<details><summary>核对作业与量表 · ${job.work.length} 项</summary>${job.work.map(t=>
          `<p>${esc(t.title)} · ${t.pts} 分${t.needsConfirmation?' · 待确认建议分配':''}</p>
          <p class="st-hint">${t.rubric.map(c=>esc(c.t)+' '+c.pts+' 分').join('　')}</p>`).join('')}</details>`:''}
        ${job.examples.length?`<details><summary>查看题库样例</summary>${job.examples.map(t=>`<p>${esc(t)}</p>`).join('')}</details>`:''}`,
      foot:`<button type="button" class="btn ghost" data-dismiss>放弃预览</button>
        <button type="button" class="btn" data-try-again>重新生成</button>
        <button type="button" class="btn primary" data-accept-outline>${fallback?'采用原文排版并保存':series&&errors.length?'保存已通过的部分':'确认保存到课程包'}</button>`});
    let saved=false,retry=false;
    const ok=dlg.q('[data-accept-outline]'),again=dlg.q('[data-try-again]');
    const action=name=>YS.json(route,{previewId:job.previewId,action:name,useOriginal:fallback});
    dlg.node.addEventListener('close',()=>{
      if(saved)return;
      status.textContent='预览已放弃，输入已保留';
      action('discard').catch(()=>{});
      if(retry)form.requestSubmit();
    },{once:true});
    again.onclick=()=>{retry=true;dlg.close();};
    ok.onclick=()=>dlg.act(ok,async()=>{
      again.disabled=true;
      try{
        const d=await action('save');
        saved=true;dlg.close();
        status.textContent=fallback?'已保存原文排版 · '+d.title:'生成完成 · '+d.model;
        if(series){
          const links={course:'课程页',promo:'宣传页',quiz:'题库文件',homework:'作业文件'};
          $('genResult').innerHTML='<div class="row">'+Object.entries(links).filter(([k])=>d.urls[k]).map(([k,text])=>
            '<a href="'+esc(d.urls[k])+'" class="ys-link" target="_blank" rel="noopener">'+text+YS.icon('upRight')+'</a>').join('')+'</div>'+
            '<div>选择 '+q.choice+' 题 · 判断 '+q.judge+' 题 · 填空 '+q.blank+' 题 · 简答 '+q.short+' 题 · 素材 '+counts.materials+' 份 · 作业 '+counts.homework+' 项</div>'+
            '<a class="ys-link" href="/package-edit?pkg='+encodeURIComponent(d.id)+'&amp;type=quiz&amp;room='+encodeURIComponent(scope.current())+'">核对内容并应用到课堂 '+YS.icon('arrow')+'</a>';
          if(d.errors?.length)status.textContent=(fallback?'已采用原文排版。':'部分内容未生成。')+d.errors.join('。');
        }
        $('pkgSearch').value='';await load();YS.reveal($('tbl').firstElementChild);
      }finally{again.disabled=false;}
    });
  }
  submit('singleForm','ai','aimsg','正在生成课程页…',async()=>{
    const content=$('content').value.trim();
    if(!content)throw Error('请填写课程素材');
    const d=await generate('/api/packages/ai',{content});
    showCandidate(d);return false;
  });
  $('genFile').onchange=async function(){
    const file=this.files[0];if(!file)return;
    if(file.size>15*1024*1024){$('genFileMsg').textContent='文件请控制在 15 MB 以内';this.value='';return}
    this.disabled=$('genBtn').disabled=true;
    $('genFileMsg').textContent='正在提取文本…';
    try{
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=reader.onabort=()=>reject(Error('读取失败，请重新选择'));
        reader.readAsDataURL(file);
      });
      const result=await YS.json('/api/extract',{filename:file.name,data});
      $('genCourseware').value=[$('genCourseware').value,result.text].filter(Boolean).join('\n\n');
      $('genFileMsg').textContent='已提取 '+file.name+' · '+result.chars+' 字'+($('genCourseware').value.length>8000?' · 请删减到 8000 字以内':'');
    }catch(error){$('genFileMsg').textContent=error.message}
    finally{this.value='';this.disabled=$('genBtn').disabled=false}
  };
  submit('seriesForm','genBtn','genMsg','正在生成整套课程…',async()=>{
    const title=$('genTitle').value.trim()||'课程';
    const outline=$('genOutline').value.trim(),courseware=$('genCourseware').value.trim();
    if(!outline&&!courseware)throw Error('请填写课程大纲或课件内容');
    $('genResult').replaceChildren();
    if(outline.length>8000||courseware.length>8000)throw Error('大纲和课件各限 8000 字，当前为 '+outline.length+' 和 '+courseware.length+' 字，请先删减。');
    const d=await generate('/api/generate/course',{title,outline,courseware});
    showCandidate(d);return false;
  });
  addEventListener('resize',()=>YS.slideMark(document.querySelector('.pkg-tabs'),document.querySelector('[data-kind][aria-pressed=true]')));
  load();
})();
