window.YSAssets=(()=>{
  'use strict';
  const e=YS.escape;
  const query=(room,b)=>YS.json('/api/room/library?room='+encodeURIComponent(room),b);
  function usage(row){
    if(row.retired)return '已移出 · 原件留存';
    return [row.projecting?'投影中':row.projectable?'可投影':'',row.visible?'学员可领取':row.selected?'已选 · 发放已关':'未发放',
      row.batch?'第 '+row.batch+' 批':''].filter(Boolean).join(' · ');
  }
  async function manage(room,id,mode,after){
    try{
      const {rows,revision}=await query(room);
      const row=rows.find(x=>x.room===room&&x.id===id&&!x.retired);
      if(!row&&mode!=='link')throw Error('引用已变化，请刷新后重试');
      async function commit(fields){
        const saved=await query(room,{revision,action:mode,token:row?.token,...fields});
        await after(saved);
      }
      if(mode==='link'){
        GTSC.dialog({title:'登记外链',fields:[
          {name:'name',label:'学员看到的名称',required:true,full:true},
          {name:'url',label:'完整公开链接',required:true,full:true,hint:'添加后仅讲师可见。勾选并确认发放后，学员可在浏览器打开。'}
        ],submitText:'添加到本场',onSubmit:commit});return;
      }
      const uses=rows.filter(x=>x.assetId===row.assetId&&!x.retired&&x.token!==row.token);
      if(mode==='remove'){
        const details=uses.length?'\n\n以下引用保持不变\n'+uses.map(x=>x.room+' · '+x.name+' · '+usage(x)).join('\n'):'\n\n所管理场次中未发现其他有效引用。';
        GTSC.confirm({title:'移出本场引用？',message:row.name+'\n'+room+' · '+usage(row)+
          '\n停止本场展示和领取，保留原件和批次记录。'+details,submitText:'确认移出',danger:true,onConfirm:()=>commit({})});
        return;
      }
      const projection=!row.link&&/\.(html?|pptx?)$/i.test(row.name);
      GTSC.dialog({title:row.link?'修改外链名称':'改名与用途',fields:[
        {name:'name',label:row.link?'外链名称':'本场文件名（保留扩展名）',value:row.name,required:true,full:true,
          hint:usage(row)+'。仅更改本场，其他 '+uses.length+' 个引用不受影响。'},
        ...(projection?[{name:'projection',label:'大屏可见范围',type:'select',full:true,value:row.projectable?'on':'off',
          hint:'学员领取由工作坊单独控制。',options:[{value:'off',label:'仅讲师备课'},{value:'on',label:'可供大屏播放'}]}]:[])
      ],submitText:'保存',onSubmit:v=>commit({name:v.name,projectable:projection?v.projection==='on':undefined})});
    }catch(err){YS.notice(err.message,true);}
  }

  async function open(room,after){
    let data;
    try{data=await query(room);}catch(err){YS.notice(err.message,true);return;}
    const grouped=new Map(),picked=new Set(),selectedVersion=new Set();
    const current=data.rows.filter(r=>r.room===room&&!r.retired);
    const sources=new Set(current.map(r=>r.assetId+'|'+r.snapshot));
    for(const row of data.rows){
      if(!grouped.has(row.assetId))grouped.set(row.assetId,[]);
      grouped.get(row.assetId).push(row);
    }
    const library=data.rows.filter(r=>{
      const key=r.assetId+'|'+r.snapshot;
      if(r.retired||sources.has(key)||selectedVersion.has(key))return false;
      selectedVersion.add(key);return true;
    });
    const retired=data.rows.filter(r=>r.room===room&&r.retired);
    const sections={library,current,retired,batches:data.batches||[]};
    const tabs={library:'可引用',current:'本场用途',retired:'已移出',batches:'发放记录'};
    const dlg=YSStudio.dialog({title:'备课资产',kicker:'场次 '+room,wide:true,
      html:`<p class="st-hint">仅列出你负责的课堂。引用时保留来源和版本，在本场创建独立副本。以后改名、替换和撤回互不影响。</p>
        <div class="st-button-row">${Object.entries(tabs).map(([k,t])=>`<button data-library-tab="${k}">${t} · ${sections[k].length}</button>`).join('')}</div>
        <input type="search" data-asset-search placeholder="搜索内容、来源或场次" aria-label="查找备课资产">
        <div data-references class="st-stack"></div>`,
      foot:`<span class="st-hint" data-basket></span><button class="btn ghost" data-dismiss>关闭</button>
        <button class="btn primary" data-bring disabled>引用到本场</button>`});
    const q=dlg.q,apply=q('[data-bring]'),search=q('[data-asset-search]'),list=q('[data-references]');
    let tab=library.length?'library':'current';
    const update=()=>{
      apply.disabled=!picked.size||picked.size>20;
      q('[data-basket]').textContent='已选 '+picked.size+' / 20 · 仅讲师可见';
    };
    const rowItem=r=>{
      const shared=grouped.get(r.assetId).filter(x=>!x.retired);
      const canSelect=tab==='library'&&!sources.has(r.assetId+'|'+r.snapshot);
      return `<article class="asset-row">
        <label>${canSelect?`<input type="checkbox" data-reference="${r.token}" ${picked.has(r.token)?'checked':''}>`:''}
          <strong>${e(r.name)}</strong><span class="st-hint">${e(r.type?.toUpperCase()||'文件')} · ${e(r.snapshot.slice(0,6))}</span></label>
        <p class="st-hint">来源　${e(r.source)}　·　${e(r.room)} · ${e(usage(r))}</p>
        <details><summary>查看用途 · ${shared.length} 处</summary>
          ${shared.map(x=>`<p class="st-hint">${e(x.room)} · ${e(x.title)} · ${e(x.name)} · ${e(usage(x))} · ${e(x.snapshot.slice(0,6))}</p>`).join('')||'无在用引用'}
        </details></article>`;
    };
    function draw(){
      const k=search.value.trim().toLowerCase();
      dlg.node.querySelectorAll('[data-library-tab]').forEach(b=>b.setAttribute('aria-pressed',String(tab===b.dataset.libraryTab)));
      search.hidden=tab==='batches';
      if(tab==='batches'){
        const names={send:'发放',withdraw:'撤回',close:'关闭领取',open:'开启领取'};
        list.innerHTML=sections.batches.map(b=>`<article class="asset-row">
          <strong>${names[b.action]||'变更'} · ${e(b.by?.name)} · ${e(new Date(b.at).toLocaleString('zh-CN'))}</strong>
          <p>本次　${e(b.changes.map(x=>x.name).join('、')||'全部')}</p>
          <p class="st-hint">学员可见 ${b.visible.length} 份　${e(b.visible.map(x=>x.name).join('、'))}</p></article>`).join('')||
          '<p class="st-empty">暂无发放记录。历史批次不推断补记。</p>';
      }else{
        list.innerHTML=sections[tab].filter(r=>[r.name,r.room,r.source,r.title,r.type].join(' ').toLowerCase().includes(k)).map(rowItem).join('')||
          '<p class="st-empty">未找到匹配资产</p>';
      }
      update();
    }
    search.oninput=draw;
    dlg.node.querySelectorAll('[data-library-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.libraryTab;draw();YS.reveal(list);});
    list.onchange=ev=>{
      const token=ev.target.dataset.reference;
      if(token){
        if(ev.target.checked)picked.add(token);else picked.delete(token);
        update();
      }
    };
    apply.onclick=()=>dlg.act(apply,async()=>{
      const result=await query(room,{action:'reference',selected:[...picked],revision:data.revision});
      dlg.close();await after(result);YS.notice('已引用 '+picked.size+' 项，尚未投影或发放');
    });
    draw();
  }
  return {open,manage};
})();
