// Both teacher entry points use the same form, permissions and directory.
function teacherDirectory(root){
  const $=id=>root.querySelector('#'+id),esc=YS.escape;
  const roles={teacher:'讲师',assistant:'助教',viewer:'观察员',admin:'超级管理员'};
  let teachers=[];
  root.innerHTML=`
    <section class="card">
      <h2>添加讲师</h2>
      <form id="teacherForm">
        <label>姓名<input id="tName" placeholder="输入讲师姓名" required></label>
        <label>角色<select id="tRole">${Object.entries(roles).map(([role,label])=>'<option value="'+role+'">'+label+'</option>').join('')}</select></label>
        <label>部门<input id="tDept" placeholder="选填"></label>
        <label>钉钉 unionId<input id="tUnion" placeholder="选填，用于匹配钉钉账号"></label>
        <button class="btn primary" id="tAdd">添加讲师</button>
      </form>
      <div id="tMsg" class="small" role="status"></div>
    </section>
    <section class="card">
      <h2>讲师列表 <span class="small" id="teacherCount"></span></h2>
      <div class="directory-scroll" role="region" aria-label="讲师列表" tabindex="0"><table id="tTbl"></table></div>
      <p class="ys-empty" id="nobody" hidden>还没有添加讲师</p>
    </section>`;
  async function load(){
    try{
      const data=await YS.json('/api/teachers');
      teachers=data.teachers||[];
      $('tTbl').innerHTML='<thead><tr><th>姓名</th><th>角色</th><th>部门</th><th>钉钉 unionId</th><th>操作</th></tr></thead><tbody>'+teachers.map((t,i)=>`
        <tr><td><b>${esc(t.name)}</b></td><td>${esc(roles[t.role]||t.role)}</td><td>${esc(t.dept||'—')}</td><td>${esc(t.dingUnionId||'—')}</td>
        <td><button class="btn sm" data-tedit="${i}">编辑</button> <button class="btn sm danger" data-tdel="${i}">删除</button></td></tr>`).join('')+'</tbody>';
      $('teacherCount').textContent=teachers.length+' 位';
      $('nobody').hidden=!!teachers.length;
    }catch(error){$('tMsg').textContent=error.message}
  }
  $('teacherForm').onsubmit=async e=>{
    e.preventDefault();
    if($('tAdd').disabled)return;
    const name=$('tName').value.trim();
    if(!name){$('tMsg').textContent='请填写姓名';$('tName').focus();return}
    $('tAdd').disabled=true;
    try{
      await YS.json('/api/teachers',{name,role:$('tRole').value,dept:$('tDept').value.trim(),dingUnionId:$('tUnion').value.trim()});
      $('teacherForm').reset();
      $('tMsg').textContent='已添加 '+name;
      await load();
      YS.pop($('teacherCount'));
    }catch(error){$('tMsg').textContent=error.message}
    finally{$('tAdd').disabled=false}
  };
  $('tTbl').onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const t=teachers[b.dataset.tedit??b.dataset.tdel];
    if(!t)return;
    if(b.dataset.tdel!=null){
      GTSC.confirm({title:'删除讲师',message:'确认删除“'+t.name+'”的账号？该账号将无法再登录。',danger:true,submitText:'删除',
        onConfirm:async()=>{await YS.json('/api/teachers/delete',{id:t.id});await load();YS.notice('已删除该账号')}});
    }else{
      GTSC.dialog({title:'编辑讲师',fields:[
        {name:'name',label:'姓名',required:true,value:t.name},
        {name:'role',label:'角色',type:'select',value:t.role,options:Object.entries(roles).map(([value,label])=>({value,label}))},
        {name:'dept',label:'部门',value:t.dept||'',full:true}
      ],submitText:'保存',onSubmit:async values=>{
        await YS.json('/api/teachers/update',{id:t.id,...values});
        await load();YS.notice('讲师信息已更新');
      }});
    }
  };
  return load;
}
