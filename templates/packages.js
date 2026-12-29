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
    const lock=[$('pkgScope'),$('pkgRetry'),$('genFile'),...tabs];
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
    GTSC.confirm({title:'删除课程包',message:'确认删除“'+item.title+'”？课程内容和相关素材将一起删除，无法撤销。',submitText:'删除',danger:true,
      onConfirm:async()=>{await YS.json('/api/packages/delete',{id:item.id});await load();YS.notice('已删除课程包')}});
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
        await action();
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
  submit('singleForm','ai','aimsg','正在生成课程页…',async()=>{
    const content=$('content').value.trim();
    if(!content)throw Error('请填写课程素材');
    const d=await generate('/api/packages/ai',{content});
    $('aimsg').textContent='已生成 '+d.title;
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
    const c=d.counts||{},q=c.quiz||{};
    $('genMsg').textContent='生成完成 · '+d.model;
    const links={course:'课程页',promo:'宣传页',quiz:'题库文件',homework:'作业文件'};
    $('genResult').innerHTML='<div class="row">'+Object.entries(links).map(([k,text])=>
      '<a href="'+esc(d.urls[k])+'" class="ys-link" target="_blank" rel="noopener">'+text+YS.icon('upRight')+'</a>').join('')+'</div>'+
      '<div>选择 '+(q.choice||0)+' 题 · 判断 '+(q.judge||0)+' 题 · 填空 '+(q.blank||0)+' 题 · 简答 '+(q.short||0)+' 题 · 素材 '+(c.materials||0)+' 份 · 作业 '+(c.homework||0)+' 项</div>'+
      '<a class="ys-link" href="/package-edit?pkg='+encodeURIComponent(d.id)+'&type=quiz">选择场次，应用题库或作业 '+YS.icon('arrow')+'</a>';
    if(d.errors?.length)$('genMsg').textContent='部分内容未生成。'+d.errors.join('。');
  });
  addEventListener('resize',()=>YS.slideMark(document.querySelector('.pkg-tabs'),document.querySelector('[data-kind][aria-pressed=true]')));
  load();
})();
