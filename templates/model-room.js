// Shared selector for settings and course generation. The selected room is always in the request.
window.YSModelRoom=function({select,status,retry,ready,clear,dirty=()=>false,refreshable=false}){
  let code='',version='',loading=false,valid=false;
  const disable=()=>{clear();valid=false;version=''};
  const missing='还没有可用场次，请在工作台新建场次。';
  async function load(refresh=false){
    if(loading)return;
    loading=true;
    select.disabled=true;
    retry.hidden=true;
    disable();
    status.textContent='正在读取场次与模型设置…';
    try{
      if(refresh||!select.options.length){
        const data=await YS.json('/api/rooms');
        const rooms=data.rooms.filter(r=>r.code==='ROOM0'||r.hasMetadata!==false);
        const requested=new URLSearchParams(location.search).get('room');
        const wanted=code||requested||data.current;
        select.replaceChildren(...rooms.map(r=>new Option(r.code+' · '+r.title+(r.date?' · '+r.date:''),r.code)));
        if(rooms.some(r=>r.code===wanted))select.value=wanted;
        else if(rooms.length&&requested){
          select.prepend(new Option('请选择可用场次',''));
          select.value='';
        }
      }
      code=select.value;
      if(!code)throw Error(select.options.length?'指定的场次不可用，请重新选择。':missing);
      const d=await YS.json('/api/admin/state?view=settings&room='+encodeURIComponent(code));
      if(d.room!==code)throw Error('场次已变更，请重新读取。');
      valid=true;version=d.model.revision;
      retry.hidden=!refreshable;
      status.textContent=code+' · '+(d.model.hasKey?'已配置 '+d.model.model:'尚未配置模型服务');
      ready(d.model,code);
    }catch(error){
      status.textContent=error.message;retry.hidden=false;
    }finally{select.disabled=!select.options.length;loading=false}
  }
  select.onchange=()=>{
    const target=select.value;
    if(loading||target===code)return;
    if(!dirty())return load();
    select.value=code;
    GTSC.confirm({title:'切换模型设置的场次？',message:'当前场次有未保存的修改，切换后会丢失。',submitText:'放弃修改并切换',
      onConfirm:()=>{select.value=target;return load()}});
  };
  retry.onclick=()=>{
    if(!dirty())return load(true);
    GTSC.confirm({title:'重新读取模型设置？',message:'未保存的配置将被替换。',submitText:'重新读取',onConfirm:()=>load(true)});
  };
  return {load:()=>load(true),current:()=>code,revision:()=>version,setRevision:v=>{version=v},
    route:path=>{
      if(!valid||!code||select.value!==code)throw Error('请先确认模型所属场次');
      return path+'?room='+encodeURIComponent(code);
    }};
};
