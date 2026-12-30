window.YSMaterials=(()=>{
  const $=id=>document.getElementById(id),e=YS.escape;
  function init(room,refresh,role){
    let request=0,open=false;
    const selected=new Set();
    async function load(){
      const id=++request;
      try{
        const res=await YS.json('/api/admin/state?view=materials&room='+encodeURIComponent(room));
        if(id!==request)return;
        open=res.open;
        const manager=YSAccess.can(res.role||role(),'manage');
        $('matLibrary').hidden=$('matLink').hidden=!manager;
        for(const value of selected)if(!res.items.some(x=>x.id===value))selected.delete(value);
        const pending=res.items.filter(x=>x.released).length;
        $('matScope').textContent=(open?'学员可见 '+pending+' 份':'发放已关闭，已选 '+pending+' 份')+' · 新上传默认不发给学员。确认时请核对最终清单。';
        const rows=res.items.map(f=>{
          const entry=e(f.id);
          const label=({link:'外链',course:'课件',package:'课程包',mcp:'MCP 素材'})[f.source]||'文件';
          const status=f.verify?'旧版已选 · 请核对':f.released?(open?'已发送':'已选')+(f.batch?' · 第'+f.batch+'批':''):'待发送';
          const actions=manager?`<button class="btn sm ghost" data-mrename="${entry}" aria-label="改名 ${e(f.name)}">改名</button><button class="btn sm danger mat-del" data-mdel="${entry}" aria-label="移除 ${e(f.name)}">移除</button>`:'';
          const url=f.source==='link'?(/^https?:\/\//i.test(f.url)?f.url:''):'/api/room/file?room='+encodeURIComponent(room)+'&name='+encodeURIComponent(f.id);
          const name=url?`<a class="mat-name" href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(f.name)}</a>`:e(f.name);
          const source=[f.origin,label,f.projectable&&/\.(pptx?|html?)$/i.test(f.name)?'可投影':'',status].filter(Boolean).join(' · ');
          return `<div class="mat-row"><div class="mat-check"><input type="checkbox" aria-label="选择 ${e(f.name)}" class="mat-pick" data-matpick value="${entry}" ${selected.has(f.id)?'checked':''}>${name}</div><span class="mat-status">${e(source)}</span>${actions}</div>`;
        }).join('');
        const list=$('matList');
        YSOps.html('matList',rows||'<span class="muted">还没有素材文件</span>');
        list.onchange=event=>{const el=event.target;if(!el.matches('[data-matpick]'))return;if(el.checked)selected.add(el.value);else selected.delete(el.value)};
        list.onclick=event=>{
          const btn=event.target.closest('[data-mdel],[data-mrename]');if(!btn)return;
          const id=btn.dataset.mdel||btn.dataset.mrename;
          YSAssets.manage(room,id,btn.dataset.mdel?'remove':'rename',sync);
        };
      }catch(err){$('matBatchMsg').textContent=err.message}
    }
    async function sync(){await refresh();await load();}
    $('matLibrary').onclick=()=>YSAssets.open(room,sync);
    $('matLink').onclick=()=>YSAssets.manage(room,'','link',sync);
    async function done(result){
      $('matBatchMsg').textContent=(result.count?'已更新 '+result.count+' 份 · ':'')+'学员可见 '+result.visible+' 份';
      selected.clear();$('matList').querySelectorAll('[data-matpick]').forEach(el=>el.checked=false);
      await refresh();await load();
    }
    function release(released){
      const stored=Array.from(document.querySelectorAll('[data-matpick]:checked'),x=>x.value);
      if(!stored.length){YS.notice('请先勾选素材');return}
      YSLifecycle.release(room,{stored,released},done);
    }
    $('matSend').onclick=()=>release(true);
    $('matWithdraw').onclick=()=>release(false);
    $('matToggle').onclick=async()=>{
      if(!open)return YSLifecycle.release(room,{open:true},done);
      try{await YS.json('/api/admin/material?room='+room,{open:false});await done({visible:0})}catch(err){YS.notice(err.message,true)}
    };
    return load;
  }
  return {init};
})();
