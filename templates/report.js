(()=>{
  'use strict';
  const $=id=>document.getElementById(id),esc=YS.escape;
  const params=new URLSearchParams(location.search);
  const requested=(params.get('room')||'').toUpperCase();
  document.body.classList.toggle('embed',params.get('embed')==='1');
  const tabs=Array.from(document.querySelectorAll('[data-report]'));
  const names=tabs.map(b=>b.dataset.report);
  const headers={
    stu:['学员姓名','尾号','小组','投票次数','抢答次数','已交作业','作业累计分','在线答题','个人积分','小组积分'],
    grp:['小组','组名','人数','表现分','作业分','小组积分','交卷人数','已评均分','缺交计零均分'],
    quiz:['学员姓名','尾号','小组','得分','满分','得分率']
  };
  const notes={
    stu:'个人积分 = 已评作业 + 已评考试。小组积分 = 表现分 + 组员已评作业。未出分显示为 —。',
    grp:'已评均分只计已评答卷。收卷且全部交卷者已评后，另列缺交计零的全组均分。',
    quiz:'成绩按已评分的分数排列。待阅卷单独标注，暂不计入均分。'
  };
  const round=n=>Math.round(n*10)/10;
  let active='stu',rendered=false;
  function filter(){
    const q=$('search').value.trim().toLowerCase();
    const rows=Array.from($(active).querySelectorAll('tbody tr'));
    let n=0;
    for(const row of rows){
      row.hidden=!row.dataset.find.includes(q);
      if(!row.hidden)n++;
    }
    $('empty').hidden=n>0;
    $('empty').textContent=q?'没有匹配的记录':'暂无记录';
    $('rowCount').textContent='显示 '+n+' / '+rows.length+' 条';
  }
  function show(name){
    const next=names.indexOf(name);
    if(next<0)return;
    const prev=names.indexOf(active);
    active=name;
    tabs.forEach(btn=>{
      const on=btn.dataset.report===active;
      btn.setAttribute('aria-pressed',String(on));
      $(btn.dataset.report).hidden=!on;
    });
    YS.slideMark($('reportTabs'),tabs[next]);
    $('legend').textContent=notes[active];
    $('search').placeholder=active==='grp'?'搜索小组':'姓名、尾号或小组';
    if(next!==prev){
      $('search').value='';
      $(name).parentElement.scrollTo(0,0);
      YS.reveal($(name),Math.sign(next-prev));
    }
    filter();
  }
  function table(name,rows){
    const head='<thead><tr>'+headers[name].map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead>';
    const body=rows.map(cells=>{
      const index=cells.slice(0,name==='grp'?2:3).join(' ').toLowerCase();
      return '<tr data-find="'+esc(index)+'">'+cells.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>';
    });
    $(name).innerHTML=head+'<tbody>'+body.join('')+'</tbody>';
  }
  function content(d){
    const people=d.students||[], quiz=d.quiz||{}, answers=quiz.answers||[], subs=d.submissions?.list||[];
    const users=new Map(people.map(s=>[s.key||s.name+'|'+s.tail,s]));
    const scores=new Map(answers.map(a=>[a.key,a.pending?'待阅卷':a.score]));
    const work=new Map();
    for(const sub of subs){
      const key=sub.name+'|'+sub.tail;
      const row=work.get(key)||{count:0,scored:0,total:0,grades:[]};
      row.count++;
      if(sub.scored??(sub.total>0||sub.grade)){
        row.total+=Number(sub.total)||0;row.scored++;
        if(sub.grade)row.grades.push(sub.task+' '+sub.grade);
      }
      work.set(key,row);
    }
    const rows=people.map(s=>{
      const key=s.key||s.name+'|'+s.tail,w=work.get(key);
      const grade=w?.grades.length?'（'+w.grades.join('、')+'）':'';
      return [s.name,s.tail,s.group||'—',s.votes||0,s.buzzes||0,w?.count||0,w?.scored?round(w.total)+grade+(w.count>w.scored?' · '+(w.count-w.scored)+' 份待评':''):w?'待评':'—',scores.get(key)??'—',s.individualScore,d.groupsEnabled===false?'—':s.groupScore??'—'];
    });
    const participation=[
      ['本轮投票',Number(d.poll?.count)||0],['提交作业',rows.filter(row=>row[5]>0).length],['在线答题',answers.length]
    ];
    $('sum').hidden=$('results').hidden=false;
    $('attendanceCount').textContent=people.length;
    $('submissionCount').textContent=d.submissions?.count||0;
    $('charts').innerHTML=participation.map(([label,count])=>{
      const pct=people.length?Math.round(100*count/people.length):0;
      return `<div class="part"><span>${label}</span><div class="track"><i style="transform:scaleX(${Math.min(1,pct/100)})"></i></div><span>${count} 人</span><strong>${people.length?pct+'%':'—'}</strong></div>`;
    }).join('');
    table('stu',rows);
    const byGroup=new Map((quiz.paper?.groups||[]).map(g=>[g.id,g]));
    const groups=(d.groups||[]).filter(g=>g.count>0).map(g=>{
      const m=byGroup.get(g.id);
      return [g.id,g.name,g.count+(g.overLimit?' · 超抽签上限':''),g.perf||0,g.hwScore,g.groupScore,m?.answered??'—',m?.avg??'—',m?.avgAll??'—'];
    });
    const free=byGroup.get('');
    if(free)groups.push(['—','未分组',free.members,'—','—','—',free.answered,free.avg??'—',free.avgAll??'—']);
    table('grp',groups);
    table('quiz',answers.slice().sort((a,b)=>(b.score??-1)-(a.score??-1)).map(a=>{
      const s=users.get(a.key)||{};
      return [s.name||a.key.split('|')[0],s.tail||'—',s.group||'—',a.pending?'待阅卷':a.score??0,a.total||0,!a.pending&&a.total?round(100*(a.score||0)/a.total)+'%':'—'];
    }));
    if(!rendered){YSWave($('wave'),true);YS.cascade([$('sum'),$('results')]);rendered=true}
    $('charts').querySelectorAll('i').forEach((bar,i)=>YS.animate(bar,[{transform:'scaleX(0)'},{transform:bar.style.transform}],520,i*60));
    show(active);
  }
  function links(room){
    const key=encodeURIComponent(room),suffix='?room='+key+(YS.scope()==='all'?'&scope=all':'');
    $('roomLink').href='/room?code='+key;
    $('opsLink').href='/ops'+suffix;
    $('screenLink').href='/screen'+suffix;
    $('csv').href='/api/report.csv'+suffix;
    $('quizcsv').href='/api/quiz-export.csv'+suffix;
    $('csv').hidden=$('quizcsv').hidden=false;
  }
  let request=0;
  YS.bindScope(load);
  async function load(){
    const id=++request;
    $('reload').disabled=true;$('error').hidden=true;
    try{
      const data=await YS.json('/api/report?scope='+YS.scope()+(requested?'&room='+encodeURIComponent(requested):''));
      if(id!==request)return;
      document.title=$('title').textContent='课堂报告 · '+data.room;
      $('stamp').textContent=(data.homework.scope==='all'?'全部轮次':'当前任务')+' · 已评 '+data.homework.scored+' 份 · 待评 '+data.homework.pending+' 份 · 统计截至 '+new Date(data.generatedAt).toLocaleString('zh-CN',{hour12:false});
      links(data.room);
      $('csv').hidden=$('quizcsv').hidden=!YSAccess.can(data.role,'export');
      $('opsLink').hidden=!YSAccess.can(data.role,'operate');
      if(!YSAccess.can(data.role,'operate')){
        $('roomLink').href='/home';
        $('roomLink').textContent='场次列表';
      }
      content(data);
    }catch(error){
      if(!rendered)$('stamp').textContent='尚未读取数据';
      $('error').hidden=false;
      $('error').textContent=error.message+(rendered?'，当前仍显示上次的数据。':'');
    }finally{$('reload').disabled=false}
  }
  tabs.forEach(b=>b.onclick=()=>show(b.dataset.report));
  $('search').oninput=filter;
  $('reload').onclick=load;
  addEventListener('resize',()=>YS.slideMark($('reportTabs'),tabs[names.indexOf(active)]));
  load();
})();
