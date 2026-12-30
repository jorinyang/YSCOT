(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const q=new URLSearchParams(location.search);
  const code=(q.get('code')||q.get('room')||'ROOM0').toUpperCase(),key=encodeURIComponent(code);
  const kinds={pptx:['pptx','ppt'], html:['html','htm']};
  let cities=[],room=null,dirty=false,activeRequests=0;
  $('roomCode').textContent=code;
  $('roomLink').href='/room?code='+key;
  $('courseLink').href='/course-screen?room='+key;
  $('opsLink').href='/ops?room='+key+'#workshop';
  function setOptions(control, choices, selected, empty){
    control.replaceChildren(new Option(empty,''));
    for(const value of choices)control.add(new Option(value,value));
    if(selected&&!choices.includes(selected))control.add(new Option(selected,selected));
    control.value=selected||'';
  }
  function fillCities(selected){
    const options=cities.find(x=>x.name===$('rp').value)?.cities||[];
    setOptions($('rc'),options,selected,'选择城市');
  }
  function title(){
    if(!room)return '';
    const auto=[room.date,room.project||'未命名客户/项目'].join(' ').trim();
    const old=[room.date,room.city||'未设城市'].join(' ').trim();
    if(room.title&&room.title!==auto&&room.title!==old)return room.title;
    return [$('rd').value,$('rpj').value.trim()||'未命名客户/项目'].filter(Boolean).join(' ');
  }
  function heading(){
    $('title').textContent=room.title||'课程内容';
    $('sub').textContent=[room.date,room.province===room.city?'':room.province,room.city].filter(Boolean).join(' · ')||'完善场次信息，上传授课内容';
    document.title=$('title').textContent+' · 课程内容';
    $('sceneTitle').textContent='';
  }
  $('rp').onchange=()=>fillCities('');
  $('roomForm').oninput=()=>{
    if(!room)return;
    dirty=true;
    $('sceneTitle').textContent='场次名称  '+title();
    $('rmsg').textContent='尚未保存';
    $('rsave').disabled=false;
  };
  $('roomForm').onsubmit=async e=>{
    e.preventDefault();
    if($('rsave').disabled||!room)return;
    $('rsave').disabled=$('roomInfo').disabled=true;
    $('rmsg').textContent='保存中…';
    try{
      const d=await YS.json('/api/rooms/update',{code,project:$('rpj').value.trim(),date:$('rd').value,province:$('rp').value,city:$('rc').value});
      const {project,date,city,province,title}=d.meta;
      Object.assign(room,{project,date,city,province,title});
      dirty=false;heading();
      $('rmsg').textContent='场次信息已保存';
      YS.pop($('rsave'));
    }catch(error){$('rmsg').textContent=error.message}
    finally{$('roomInfo').disabled=false;$('rsave').disabled=!dirty}
  };
  function size(n){return n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'}
  function renderFiles(){
    for(const [kind,exts] of Object.entries(kinds)){
      const files=room.files.filter(f=>exts.includes(f.name.split('.').pop().toLowerCase()));
      $(kind+'Count').textContent=(files.length?files.length+' 份 · ':'')+exts.join(' / ').toUpperCase();
      $(kind+'List').innerHTML=files.map(f=>`
        <div class="file">
          <div><h3>${YS.escape(f.name)}</h3><span>${size(f.size||0)} · ${f.projectable===false?'仅备课':'可投影'} · ${f.released===false?'未发放':'已选发放'}</span></div>
          <div class="buttons">
            <button class="btn sm" data-organize="${YS.escape(f.stored)}">改名与用途</button>
            ${kind==='html'?'<button class="btn sm" data-preview="'+YS.escape(f.stored)+'">预览</button>':''}
            <a class="btn sm ghost" href="${YS.escape(f.url)}" target="_blank" rel="noopener">打开</a>
            <button class="delete" data-delfile="${YS.escape(f.stored)}" aria-label="删除 ${YS.escape(f.name)}" title="删除">${YS.icon('trash')}</button>
          </div>
        </div>`).join('');
    }
  }
  function base64(f){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
      reader.onerror=reader.onabort=()=>reject(Error('文件读取失败'));
      reader.readAsDataURL(f);
    });
  }
  function picker(kind,exts){
    const input=$(kind+'File'),container=input.closest('label'),msg=$(kind+'Msg'),retry=$(kind+'Retry');
    let failed=[];
    async function upload(files){
      if(!files.length||input.disabled)return;
      input.disabled=true;activeRequests++;failed=[];
      retry.hidden=true;msg.classList.remove('fail');
      container.classList.add('busy');
      const issues=[];
      let done=0;
      try{
        for(const [index,file] of files.entries()){
          msg.textContent='上传 '+(index+1)+' / '+files.length+' · '+file.name;
          if(!exts.includes(file.name.split('.').pop().toLowerCase())){issues.push(file.name+' 格式不支持');continue}
          if(file.size===0||file.size>30*1024*1024){issues.push(file.name+(file.size?' 超过 30 MB':' 是空文件'));continue}
          try{
            const data=await base64(file);
            const saved=await YS.json('/api/room/upload?room='+key,{filename:file.name,data,projectable:$('toScreen').checked});
            room.files.unshift(saved);renderFiles();done++;
            YS.reveal($(kind+'List').firstElementChild);
          }catch(error){failed.push(file);issues.push(file.name+' '+error.message)}
        }
        msg.classList.toggle('fail',!!issues.length);
        msg.textContent='已上传 '+done+' 份'+(issues.length?'。'+issues.join('。'):'');
        retry.hidden=!failed.length;
      }finally{
        input.value='';input.disabled=false;activeRequests--;
        container.classList.remove('busy');
      }
    }
    input.onchange=()=>upload([...input.files]);
    container.ondragover=e=>{e.preventDefault();container.classList.add('over')};
    container.ondragleave=()=>container.classList.remove('over');
    container.ondrop=e=>{
      e.preventDefault();container.classList.remove('over');
      upload([...e.dataTransfer.files]);
    };
    retry.onclick=()=>upload(failed);
  }
  document.querySelector('.two').onclick=e=>{
    const btn=e.target.closest('button[data-delfile],button[data-preview],button[data-organize]');
    if(!btn||!room)return;
    const f=room.files.find(x=>x.stored===(btn.dataset.delfile||btn.dataset.preview||btn.dataset.organize));
    if(!f)return;
    if(btn.dataset.organize){
      GTSC.dialog({title:'课件名称与大屏用途',fields:[
        {name:'name',label:'文件名（保留扩展名）',value:f.name,required:true,full:true},
        {name:'projection',label:'大屏可见范围',type:'select',options:[{value:'off',label:'仅讲师备课'},{value:'on',label:'可供大屏播放'}],value:f.projectable===false?'off':'on',full:true,hint:'学员领取由工作坊独立控制，此处不会改变发放范围。'}
      ],submitText:'保存',onSubmit:async v=>{
        const projectable=v.projection==='on',name=v.name.trim();
        await YS.json('/api/room/renamefile?room='+key,{stored:f.stored,name,projectable});
        Object.assign(f,{name,projectable});renderFiles();YS.notice('已保存课件用途');
      }});return;
    }
    if(btn.dataset.preview){
      $('previewTitle').textContent=f.name;
      $('previewFrame').src=f.url;
      $('previewWrap').showModal();YS.reveal($('previewWrap'));
      return;
    }
    GTSC.confirm({title:'删除课程文件',message:f.name+'\n\n从大屏与领取清单移除该引用，原件留存。',danger:true,submitText:'删除文件',onConfirm:async()=>{
      await YS.json('/api/room/deletefile?room='+key,{stored:f.stored});
      room.files=room.files.filter(x=>x!==f);renderFiles();
      YS.notice('已删除文件');
    }});
  };
  $('closePreview').onclick=()=>$('previewWrap').close();
  $('previewWrap').onclose=()=>$('previewFrame').removeAttribute('src');
  let teamDirty=false,teamVersion='',teamBusy=false;
  async function team(save){
    if(teamBusy)return;
    const members=Array.from($('choices').querySelectorAll('input:checked'),x=>x.value);
    teamBusy=true;
    $('teamSave').disabled=$('teamReload').disabled=true;
    $('choices').querySelectorAll('input').forEach(x=>x.disabled=true);
    $('teamMsg').textContent=save?'正在保存…':'正在读取…';
    try{
      const result=await YS.json('/api/admin/team?room='+key,save?{members,revision:teamVersion}:undefined);
      teamVersion=result.revision;teamDirty=false;
      $('choices').innerHTML=result.choices.map(t=>`<label>
        <input type="checkbox" value="${YS.escape(t.id)}" ${result.members.includes(t.id)?'checked':''}>
        <span>${YS.escape(t.name)}<small>${t.role==='viewer'?'观察员':'助教'} ${YS.escape(t.dept)}</small></span>
      </label>`).join('')||'<p class="small">暂无可选成员。管理员可以在讲师管理中添加助教或观察员。</p>';
      $('memberCount').textContent=$('choices').querySelectorAll('input:checked').length+' 人';
      $('teamMsg').textContent=save?'分工已保存':'';
    }catch(e){$('teamMsg').textContent=e.message}
    finally{
      teamBusy=false;$('teamSave').disabled=!teamDirty;$('teamReload').disabled=false;
      $('choices').querySelectorAll('input').forEach(x=>x.disabled=false);
    }
  }
  $('team').ontoggle=()=>{if($('team').open&&!teamVersion)team(false)};
  $('choices').onchange=()=>{teamDirty=true;$('teamSave').disabled=false;$('teamMsg').textContent='修改尚未保存'};
  $('teamSave').onclick=()=>team(true);
  $('teamReload').onclick=()=>teamDirty?GTSC.confirm({title:'重新读取场次分工？',message:'未保存的选择会丢失。',submitText:'重新读取',onConfirm:()=>team(false)}):team(false);
  async function load(){
    $('loadError').hidden=true;
    try{
      const [data,places]=await Promise.all([YS.json('/api/rooms'),YS.json('/assets/china-cities.json').catch(()=>[])]);
      room=data.rooms.find(x=>x.code===code);
      if(!room)throw Error('没有找到场次 '+code+'，请返回工作台选择');
      room.files=room.files||[];
      $('team').hidden=room.role!=='manager'||code==='ROOM0'||room.hasMetadata===false;
      if(location.hash==='#team'&&!$('team').hidden)$('team').open=true;
      cities=places;
      heading();renderFiles();
      $('rpj').value=room.project||'';
      $('rd').value=room.date||'';
      const province=room.province||cities.find(x=>x.cities.includes(room.city))?.name||'';
      setOptions($('rp'),cities.map(x=>x.name),province,'选择省份');
      fillCities(room.city);
      $('roomInfo').disabled=code==='ROOM0'||room.hasMetadata===false;
      if(code==='ROOM0')$('rmsg').textContent='默认场次的信息不可修改';
      else if(room.hasMetadata===false)$('rmsg').textContent='此场次缺少基本信息，请先核对原记录。';
      else if(!cities.length)$('rmsg').textContent='未能加载城市列表，已保留已有地点';
      for(const key of Object.keys(kinds))$(key+'File').disabled=false;
    }catch(error){
      $('sub').textContent='暂时无法读取场次信息';
      $('loadError').firstElementChild.textContent=error.message;$('loadError').hidden=false;
    }
  }
  window.addEventListener('beforeunload',e=>{
    if(!dirty&&!activeRequests&&!teamDirty&&!teamBusy)return;
    e.preventDefault();e.returnValue='';
  });
  Object.entries(kinds).forEach(([kind,exts])=>picker(kind,exts));
  $('retry').onclick=load;
  load();
})();
