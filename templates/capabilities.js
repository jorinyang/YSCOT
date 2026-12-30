// One policy for HTTP and MCP handlers, workspaces, guide links and live boards.
(function(root){
  'use strict';
  const permissions=Object.freeze({
    manager:['read','operate','manage','export'],
    assistant:['read','operate'],
    viewer:['read']
  });
  Object.values(permissions).forEach(Object.freeze);
  const names={manager:'负责人',assistant:'助教',viewer:'观察员'};
  const can=(role,action)=>!!(Object.hasOwn(permissions,role)&&permissions[role].includes(action));
  const landing=(role,code)=>can(role,'operate')?'/room?code='+encodeURIComponent(code):'/report?room='+encodeURIComponent(code);
  function step(role,key,admin){
    if(!role)return '';
    if(key==='team'&&!admin)return '请联系管理员管理讲师账号';
    if(['setup','packages','model','access'].includes(key)&&!can(role,'manage'))return '请联系本场负责人配置';
    if(!can(role,'operate')&&!['screen','home','join','report','room'].includes(key))return '请由讲师或助教操作';
    return '';
  }
  // Keep the reason visible to keyboard and touch users even for disabled controls.
  function protect(role,scope=document){
    scope.querySelectorAll('[data-requires]').forEach(el=>{
      const denied=!can(role,el.dataset.requires);
      if(el.hasAttribute('data-hide-denied'))el.hidden=denied;
      else if(denied){
        el.disabled=true;el.title='请联系场次负责人处理';el.dataset.restricted='true';
      }else if(el.dataset.restricted){
        delete el.dataset.restricted;el.disabled=false;el.title='';
      }
    });
    scope.querySelectorAll('[data-restriction]').forEach(el=>el.hidden=can(role,el.dataset.restriction));
  }
  const access=Object.freeze({can,landing,step,protect,names:Object.freeze(names)});
  if(typeof module==='object'&&module.exports)module.exports=access;
  else root.YSAccess=access;
})(globalThis);
