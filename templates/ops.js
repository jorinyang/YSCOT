// The classroom panels share a single state request and keep in-progress fields mounted.
window.YSOps=(()=>{
  'use strict';
  const $=id=>document.getElementById(id), esc=YS.escape;
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const bound=new WeakMap();
  let currentZone='interact', lastTab='', presets=[], poll={};
  function listen(node,event,handler){
    const types=bound.get(node)||new Set();
    if(types.has(event))return;
    types.add(event);bound.set(node,types);
    node.addEventListener(event,async function(e){
      if(node.hasAttribute('aria-busy'))return;
      try{
        const action=handler.call(node,e);
        if(action&&typeof action.then==='function'){
          if(node.tagName==='BUTTON')node.setAttribute('aria-busy','true');
          await action;
        }
      }catch(error){
        YS.notice(error.message||'操作没有完成，请重试',true);
      }finally{node.removeAttribute('aria-busy')}
    });
  }
  function html(id,value){
    const el=$(id);
    if(el.ysContent===value)return false;
    el.ysContent=value;
    el.innerHTML=value;
    return true;
  }
  function title(name){
    if($('courseName').textContent===name)return;
    $('courseName').textContent=name;
    document.title=name+' · 课堂管理';
  }
  function filter(){
    const q=$('rosterFilter').value.trim().toLowerCase();
    const rows=all('#studentsBox tr[data-student],#studentsBox tr[data-row]');
    let count=0;
    for(const tr of rows){
      tr.hidden=!tr.dataset.row&&!tr.dataset.student.toLowerCase().includes(q);
      if(!tr.hidden)count++;
    }
    $('matchCount').textContent=(q?count+' / ':'')+rows.length+' 人';
    $('noMatches').hidden=count>0;
    $('noMatches').textContent=q?'没有匹配的学员':'还没有学员签到';
    $('clearStudents').disabled=!rows.length||!!$('clearStudents').dataset.restricted;
  }
  function zone(key){
    const tabs=all('[data-zone]'),index=tabs.findIndex(el=>el.dataset.zone===key);
    if(index<0)return;
    const prev=tabs.findIndex(el=>el.dataset.zone===currentZone);
    currentZone=key;
    if(window.YSCOT_showTab&&!$('pane-class').classList.contains('hidden')){
      try{history.replaceState(null,'','#'+key);}catch{}
    }
    tabs.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.zone===key)));
    all('[data-panel]').forEach(el=>{
      el.hidden=el.dataset.panel!==key;
      if(!el.hidden&&index!==prev)YS.reveal(el,Math.sign(index-prev));
    });
    const btn=tabs[index],nav=btn.parentElement;
    if(btn.offsetLeft<nav.scrollLeft||btn.offsetLeft+btn.offsetWidth>nav.clientWidth+nav.scrollLeft)
      nav.scrollTo({left:btn.offsetLeft-6,behavior:YS.reduce.matches?'auto':'smooth'});
  }
  function present(key){
    const tabs=all('[data-tab]');
    const index=tabs.findIndex(el=>el.dataset.tab===key);
    const old=tabs.findIndex(el=>el.dataset.tab===lastTab);
    tabs.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.tab===key)));
    if(lastTab!==key)YS.reveal($('pane-'+key),old<0?0:Math.sign(index-old));
    lastTab=key;
    YS.slideMark(document.querySelector('.tabs'),tabs[index]);
  }
  function results(p,count){
    const opts=p.options||[], question=p.question||'';
    $('pollStat').textContent=p.active?'进行中':question?'已结束':'未发起';
    $('pollStat').classList.toggle('inactive',!p.active);
    $('stopPoll').hidden=!p.active;
    if(!question||!opts.length){
      html('pollResults','<div class="ys-empty">'+YS.icon('chart')+'<p>从题库发起投票后，在这里查看结果。</p></div>');
      return;
    }
    const el=$('pollResults');
    const sig=JSON.stringify([question,opts,p.startedAt]);
    if(el.ysQuestion!==sig){
      el.ysContent='';
      el.ysQuestion=sig;
      el.innerHTML='<h3>'+esc(question)+'</h3>'+opts.map((o,i)=>`
        <div class="result-row">
          <div><span><b>${String.fromCharCode(65+i)}</b>${esc(o)}</span><strong></strong></div>
          <div class="result-track"><i></i></div>
        </div>`).join('');
      YS.cascade(el.querySelectorAll('.result-row'));
    }
    el.querySelectorAll('.result-row').forEach((row,i)=>{
      const votes=Number((p.results||{})[i])||0;
      const value=count?votes/count:0;
      YS.change(row.querySelector('strong'),votes+' 票 · '+Math.round(value*100)+'%');
      const bar=row.querySelector('i');
      if(bar.dataset.pct===String(value))return;
      const from=Number(bar.dataset.pct)||0;
      bar.dataset.pct=value;
      bar.style.transform='scaleX('+value+')';
      YS.animate(bar,[{transform:'scaleX('+from+')'},{transform:bar.style.transform}],420,i*32);
    });
  }
  function update(d){
    if(d.title)title(d.title);
    poll=d.poll||{};
    presets=d.votePresets||[];
    const count=Object.keys(poll.votes||{}).length;
    YS.change($('opsStudents'),(d.students||[]).length);
    YS.change($('opsVotes'),count);
    YS.change($('opsSubs'),(d.submissions||[]).length);
    YS.change($('opsAnswers'),d.quiz?.answered||0);
    results(poll,count);
    html('vpList',presets.map((v,i)=>`
      <article class="preset">
        <h3>${esc(v.question)}</h3>
        <div class="choices">${v.options.map(o=>'<span>'+esc(o)+'</span>').join('')}</div>
        <div class="rowflex">
          <button class="btn sm start" data-start="${i}">${YS.icon('bolt')}发起投票</button>
          <button class="btn sm ghost" data-vp-edit="${i}">编辑</button>
          <button class="icon-delete" title="删除题目" aria-label="删除题目 ${i+1}" data-vp-del="${i}">${YS.icon('trash')}</button>
        </div>
      </article>`).join('')||'<div class="ys-empty">还没有投票题目</div>');
  }
  const options=raw=>raw.split('\n').map(x=>x.trim()).filter(Boolean);
  async function preset(body){
    await YS.json('/api/admin/votepreset',body);
    await window.refresh();
  }
  function editPreset(item){
    GTSC.dialog({title:'编辑投票',submitText:'保存',fields:[
      {name:'question',label:'问题',value:item.question,required:true,full:true},
      {name:'options',label:'选项，每行一项',type:'textarea',value:item.options.join('\n'),required:true,full:true}
    ],onSubmit:async values=>{
      const opts=options(values.options);
      if(opts.length<2)throw Error('请填写至少两个选项');
      await preset({action:'update',id:item.id,question:values.question.trim(),options:opts});
      YS.notice('已保存题目');
    }});
  }
  function switchPoll(item){
    const start=!!item;
    GTSC.confirm({
      title:start?'发起投票':'结束本轮投票',
      message:start?item.question+(poll.active?'\n\n进行中的投票会结束，结果保存在历史记录中。':'\n\n学员将收到投票卡片。'):'本轮将停止收票，当前结果会保留。',
      submitText:start?'发起投票':'结束投票',
      onConfirm:async()=>{
        await YS.json('/api/admin/poll',start?{action:'start',question:item.question,options:item.options}:{action:'stop'});
        await window.refresh();
        YS.notice(start?'已发起投票':'投票已结束');
      }
    });
  }
  function builder(open){
    $('vpBuilder').hidden=!open;
    $('openBuilder').setAttribute('aria-expanded',String(open));
    $('vpMsg').textContent='';
    if(open){YS.reveal($('vpBuilder'));$('vpQ').focus()}
    else $('openBuilder').focus({preventScroll:true});
  }
  function init(room){
    const q='?room='+encodeURIComponent(room);
    $('opsScreen').href='/screen'+q;
    $('opsRemote').href='/remote'+q;
    $('rollLink').href='/remote'+q+'#action';
    $('opsReport').href='/report'+q;
    $('stopPoll').onclick=()=>switchPoll(null);
    $('rosterFilter').addEventListener('input',filter);
    all('[data-zone]').forEach(btn=>btn.onclick=()=>zone(btn.dataset.zone));
    all('[data-shortcut]').forEach(btn=>btn.onclick=()=>{
      const k=btn.dataset.shortcut;
      if(k==='hw'||k==='quiz')window.YSCOT_showTab(k);
      else zone(k);
    });
    zone(currentZone);
    addEventListener('resize',()=>present(lastTab));
    $('openBuilder').onclick=()=>builder($('vpBuilder').hidden);
    $('vpCancel').onclick=()=>builder(false);
    $('vpBuilder').onsubmit=async e=>{
      e.preventDefault();
      if($('vpAdd').disabled)return;
      const question=$('vpQ').value.trim(), opts=options($('vpOpts').value);
      if(!question||opts.length<2){$('vpMsg').textContent='请填写问题和至少两个选项';return}
      $('vpAdd').disabled=true;
      try{
        await preset({action:'add',question,options:opts});
        $('vpBuilder').reset();builder(false);
        YS.notice('已加入投票题库');
      }catch(error){$('vpMsg').textContent=error.message}
      finally{$('vpAdd').disabled=false}
    };
    $('vpList').onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const {start,vpEdit,vpDel}=btn.dataset;
      if(start!=null)switchPoll(presets[start]);
      if(vpEdit!=null)editPreset(presets[vpEdit]);
      if(vpDel!=null){
        const item=presets[vpDel];
        GTSC.confirm({title:'删除投票题目',message:item.question,submitText:'删除',danger:true,onConfirm:()=>preset({action:'delete',id:item.id})});
      }
    };
  }
  return {init, title, filter, listen, html, update, present};
})();
