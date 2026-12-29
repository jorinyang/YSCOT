(()=>{
  'use strict';
  const $=id=>document.getElementById(id), query=new URLSearchParams(location.search);
  const room=(query.get('room')||'ROOM0').toUpperCase(), key=encodeURIComponent(room);
  const embedded=query.get('embed')==='1'&&window.parent!==window;
  const ext=f=>f.name.split('.').pop().toLowerCase();
  const id=f=>f&&new URL(f.url,location.origin).searchParams.get('name');
  let current=null,files=[],deck=null,slide=0,count=0,pending=0,loadVersion=0;
  let lastFiles='',lastGroups='',command='',pptxLoader=null,controller=null;
  let standalone=true,request=0;
  document.body.classList.toggle('embedded',embedded);
  $('roomLabel').textContent=room;
  for(const [name,path] of Object.entries({Join:'join',Ops:'ops',Remote:'remote',Screen:'screen'})){
    $('entry'+name).href='/'+path+'?room='+key;
  }
  function mark(nav,attr,val){
    const items=nav.querySelectorAll('button');
    items.forEach(b=>{
      const active=b.dataset[attr]===String(val);
      b.setAttribute('aria-pressed',String(active));
      if(active){
        const box=b.getBoundingClientRect(),v=nav.getBoundingClientRect();
        if(box.left<v.left||box.right>v.right)
          nav.scrollBy({left:box.left-v.left-(nav.clientWidth-box.width)/2,behavior:YS.reduce.matches?'auto':'smooth'});
      }
    });
  }
  function renderFiles(){
    $('tabs').replaceChildren(...files.map((f,i)=>{
      const btn=document.createElement('button');
      btn.className='btn ghost';btn.dataset.index=i;
      btn.title=btn.textContent=f.name;
      btn.onclick=()=>{showFile(f,0);syncPresenter(f,0)};
      return btn;
    }));
    $('tabs').hidden=!files.length;
  }
  function scores(data){
    const bar=$('scorebar');
    bar.hidden=!data.groupsEnabled||!data.groups?.length;
    if(bar.hidden)return;
    const sig=JSON.stringify(data.groups.map(g=>g.id));
    if(lastGroups!==sig){
      lastGroups=sig;
      bar.innerHTML='<span class="label">小组表现分</span>'+data.groups.map(g=>`
        <div class="gchip">
          <b>${YS.escape(g.id)}</b><em></em>
          <button class="btn ghost" data-g="${YS.escape(g.id)}" data-d="-1" aria-label="${YS.escape(g.id)} 组减分">−</button>
          <button class="btn" data-g="${YS.escape(g.id)}" data-d="1" aria-label="${YS.escape(g.id)} 组加分">+</button>
        </div>`).join('');
    }
    bar.querySelectorAll('button').forEach(b=>b.hidden=data.canOperate===false);
    bar.querySelectorAll('em').forEach((el,i)=>YS.change(el,data.groups[i].perf||0));
  }
  $('scorebar').onclick=async e=>{
    const b=e.target.closest('[data-g]');if(!b||b.disabled)return;
    b.disabled=true;
    try{
      const d=await YS.json('/api/screen/perf?room='+key,{group:b.dataset.g,delta:Number(b.dataset.d)});
      if(d.perf!=null)YS.change(b.closest('.gchip').querySelector('em'),d.perf);
    }catch(error){YS.notice(error.message,true)}
    finally{b.disabled=false}
  };
  function hint(title,text='',file=null){
    $('empty').hidden=false;$('hintTitle').textContent=title;$('hint').textContent=text;
    $('download').hidden=!file;
    if(file)$('download').href=file.url+'&download=1&filename='+encodeURIComponent(file.name);
  }
  function ensurePptx(){
    if(window.pptxPreview?.init)return Promise.resolve(window.pptxPreview);
    if(!pptxLoader)pptxLoader=new Promise((resolve,reject)=>{
      const s=document.createElement('script');
      s.src='/assets/pptx-preview.umd.js?v=20261027';
      s.onload=()=>window.pptxPreview?.init?resolve(window.pptxPreview):reject(Error('预览组件未就绪'));
      s.onerror=()=>{pptxLoader=null;reject(Error('预览组件下载失败'))};
      document.head.appendChild(s);
    });
    return pptxLoader;
  }
  function resize(){
    if(!deck)return;
    const box=$('pptxWrap'),holder=$('pptxHolder');
    if(!box.clientWidth||!box.clientHeight)return;
    const scale=Math.min(box.clientWidth/holder.offsetWidth,box.clientHeight/holder.offsetHeight);
    holder.style.transform='scale('+scale+')';
  }
  if(window.ResizeObserver)new ResizeObserver(resize).observe($('pptxWrap'));
  window.addEventListener('resize',resize);
  // Only an authenticated, embedded projector sends manual commands. A setup preview stays local.
  const presenter=embedded?YS.json('/api/me').then(d=>!!d.teacher).catch(()=>false):Promise.resolve(false);
  let writing=false,queued=null,acceptedRevision=0,ackUntil=0;
  async function syncPresenter(file,value){
    if(!embedded||!id(file))return;
    queued={file:id(file),value};
    if(writing)return;
    writing=true;
    try{
      if(!await presenter){queued=null;return}
      while(queued){
        const next=queued;queued=null;
        try{
          const result=await YS.json('/api/admin/slide?room='+key,next);
          acceptedRevision=Number(result.courseRevision)||0;
          ackUntil=performance.now()+3500;
        }catch{
          if(!queued)YS.notice('本机已切换，遥控器暂未同步',true);
        }
      }
    }finally{writing=false}
  }
  function manualSlide(target){
    const previous=slide;
    setSlide(target);
    if(slide!==previous)syncPresenter(current,slide);
  }
  function setSlide(index,force=false){
    pending=Math.max(0,index);
    if(!deck||!count)return;
    const next=Math.min(count-1,pending),prev=slide;
    if(!force&&prev===next)return;
    try{
      deck.renderSingleSlide(next);
      slide=next;
    }catch{hint('这页暂时无法显示','可以下载原文件继续授课。',current);return}
    $('empty').hidden=true;
    $('prevSlide').disabled=slide===0;
    $('nextSlide').disabled=slide===count-1;
    $('pinfo').textContent=(slide+1)+' / '+count;
    mark($('pageBar'),'page',slide);
    YS.reveal($('pptxHolder').firstElementChild,Math.sign(next-prev));
  }
  async function showFile(file,initial=0){
    const version=++loadVersion;
    if(controller)controller.abort();
    controller=new AbortController();
    current=file;slide=0;count=0;deck=null;pending=initial;
    $('slideNav').hidden=true;$('frame').hidden=true;$('pptxWrap').hidden=true;
    $('frame').onload=null;$('frame').removeAttribute('src');
    $('pptxHolder').replaceChildren();
    mark($('tabs'),'index',files.indexOf(file));
    if(!file){hint('还没有课件','在场次入口的“课程内容”中上传 PPTX 或 HTML，即可在这里授课。');return}
    if(/^html?$/.test(ext(file))){
      hint('正在打开网页…',file.name);
      $('frame').hidden=false;
      $('frame').onload=()=>{
        if(version!==loadVersion)return;
        $('empty').hidden=true;YS.reveal($('frame'));
      };
      $('frame').src=file.url;return;
    }
    if(ext(file)==='ppt'){
      hint('请使用 PowerPoint 打开','另存为 PPTX 后即可在浏览器中逐页展示。',file);return;
    }
    hint('正在载入课件…',file.name);
    try{
      const [lib,res]=await Promise.all([ensurePptx(),fetch(file.url,{cache:'no-store',signal:controller.signal})]);
      if(!res.ok)throw Error('无法读取文件');
      const data=await res.arrayBuffer();
      if(version!==loadVersion)return;
      const mount=document.createElement('div');
      const holder=$('pptxHolder');
      holder.style.width='1440px';holder.style.height='810px';holder.replaceChildren(mount);
      $('pptxWrap').hidden=false;
      const instance=lib.init(mount,{width:1440,height:810,mode:'slide'});
      await instance.preview(data);
      if(version!==loadVersion)return;
      deck=instance;
      count=Number(deck.slideCount)||0;
      if(!count)throw Error('没有读取到幻灯片');
      $('pageBar').replaceChildren(...Array.from({length:count},(_,i)=>{
        const btn=document.createElement('button');
        btn.dataset.page=i;btn.textContent=i+1;btn.className='btn ghost';
        btn.setAttribute('aria-label','第 '+(i+1)+' 页');
        btn.onclick=()=>manualSlide(i);
        return btn;
      }));
      $('slideNav').hidden=false;
      resize();setSlide(pending,true);
    }catch(e){
      if(version!==loadVersion||e.name==='AbortError')return;
      deck=null;hint('课件预览失败',e.message||'请检查 PPTX 格式',file);
    }
  }
  function accept(d){
    $('network').hidden=true;
    $('title').textContent=d.title||'课堂 '+room;
    scores(d);
    const incoming=(d.files||[]).filter(f=>/\.(pptx?|html?)$/i.test(f.name||''));
    const signature=JSON.stringify(incoming);
    const changed=signature!==lastFiles;
    if(changed){
      lastFiles=signature;files=incoming;renderFiles();
    }
    if(writing||(performance.now()<ackUntil&&Number(d.courseRevision)<acceptedRevision))return;
    acceptedRevision=0;
    const next=JSON.stringify([d.courseRevision,d.courseFile,d.slide]);
    const requested=files.find(f=>id(f)===d.courseFile);
    const existing=files.find(f=>f.url===current?.url);
    if(!existing||command!==next){
      const file=requested||(!existing?files[0]:existing);
      const index=requested||!d.courseFile?Number(d.slide)||0:0;
      if(file?.url!==current?.url||!current&&changed)showFile(file,index);
      else if(file)setSlide(index);
      command=next;
    }else if(changed)mark($('tabs'),'index',files.indexOf(existing));
  }
  async function refresh(){
    if(!standalone||document.hidden||request)return;
    request++;
    try{
      const d=await YS.json('/api/screen?room='+key);
      if(standalone)accept(d);
    }catch{$('network').hidden=false}
    finally{request--}
  }
  $('prevSlide').onclick=()=>manualSlide(slide-1);
  $('nextSlide').onclick=()=>manualSlide(slide+1);
  function focus(on){
    document.body.classList.toggle('focus',on);
    if(embedded)window.parent.document.body.classList.toggle('focus-course',on);
    const btn=$('focusCourse');
    btn.setAttribute('aria-pressed',String(on));
    btn.setAttribute('aria-label',on?'退出专注授课':'专注授课');
    btn.title=on?'退出专注授课 (Esc)':'专注授课 (F)';
    btn.innerHTML=YS.icon(on?'contract':'expand');
    resize();
  }
  $('focusCourse').onclick=()=>focus(!document.body.classList.contains('focus'));
  function keydown(e){
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.key.toLowerCase()==='f'||e.key==='Escape'){
      if(e.key==='Escape'&&!document.body.classList.contains('focus'))return;
      e.preventDefault();focus(e.key!=='Escape'&&!document.body.classList.contains('focus'));return;
    }
    if(!deck||!count)return;
    const target={ArrowLeft:slide-1,PageUp:slide-1,ArrowRight:slide+1,PageDown:slide+1,Home:0,End:count-1}[e.key];
    if(target==null)return;
    e.preventDefault();manualSlide(target);
  }
  document.addEventListener('keydown',keydown);
  window.YSCourse={accept(d){standalone=false;accept(d)},keydown,focus};
  if(embedded){
    try{window.parent.YSProjectorReady?.()}catch{}
  }
  if(standalone){refresh();setInterval(refresh,2000)}
})();
