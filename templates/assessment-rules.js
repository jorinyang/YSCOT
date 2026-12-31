// Shared by the studio, grader and Node. A draft must pass the same checks on both sides.
(function (root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.YSAssessment = rules;
})(globalThis, function () {
  'use strict';
  const names = {choice:'选择题', judge:'判断题', blank:'填空题', short:'简答题'};
  const types = Object.keys(names);
  const byType = fn => Object.fromEntries(types.map((t,i) => [t,fn(t,i)]));
  const counts = bank => byType(t => bank?.[t]?.length || 0);
  const empty = () => byType(() => []);
  const sum = values => Math.round(values.reduce((v,n) => v + Number(n || 0),0)*10)/10;
  const mean = (total,count) => count?Math.round(10*sum([total])/count)/10:null;
  const percent = (value,max) => max>0&&value!=null?Math.round(1000*value/max)/10:null;
  const text = s => ['string','number'].includes(typeof s) ? String(s).trim() : '';
  // Decimal points, unit symbols, signs, identifiers and internal punctuation
  // carry meaning. Only fold whitespace and sentence-ending punctuation.
  const norm = s => text(s).replace(/\s+/g,' ').replace(/[。?？!！]+$/u,'').replace(/(?<!\d)\.$/u,'').trim();
  const points = (v,max,zero=false) => text(v) !== '' && Number.isFinite(+v) && v <= max && (zero?v>=0:v>0) && Math.abs(v*10-Math.round(v*10)) < 1e-8;
  const rows = bank => types.flatMap(t => (bank?.[t] || []).map(q => ({...q,type:t})));
  const rubric = list => list.map(([t,pts,desc]) => ({t,pts,desc:desc||''}));
  const templates = [
    {name:'方案设计', title:'设计一场可执行的培训活动', scenario:'你是培训负责人，需要在两周内为新员工组织一次 90 分钟的实操课。预算和讲师时间都有限。',
      requirements:['明确课程对象、目标与验收指标','列出时间表、预算、分工和关键依赖','给出一项风险的触发条件与应对动作'],
      deliverable:'一份活动方案和一张执行清单，可直接写在提交框中或上传文档。',acceptance:'接手人仅凭这份方案即可执行，且能判断活动是否达标。',
      rubric:rubric([['目标与对象',4,'写明对象、约束和可度量目标'],['执行安排',8,'时间、资源、分工相互一致'],['风险预案',4,'风险有对应的负责人和动作'],['验收指标',4,'指标可从交付物中核对']])},
    {name:'数据分析', title:'从报名数据中找到改进机会',scenario:'团队希望提高课程到场率。使用课堂发放的脱敏数据，向运营同事说明下一轮应该改变什么。',
      requirements:['说明数据范围、去重和缺失值处理','按渠道或班次对比到场率，给出计算依据','提出两条建议和下一轮验证办法'],
      deliverable:'一份分析表和 200 字以内的决策摘要，隐去个人信息。',acceptance:'同事可复算指标，知道建议适用于哪些班次。',
      rubric:rubric([['数据处理',5,'缺失、重复记录有说明'],['计算准确',6,'口径一致，分子和分母可核对'],['证据与结论',5,'每个结论有数据依据'],['改进建议',4,'动作和验证时间清楚']])},
    {name:'实操复盘', title:'复现一项课堂操作并复盘',scenario:'一位缺席的同事需要用你的记录独立完成今天的练习。',
      requirements:['说明初始条件和预期结果','记录关键步骤及每一步的检查方法','展示一次失败、修正和验证的过程'],
      deliverable:'操作清单、关键结果截图和一段改进说明。',acceptance:'其他学员能复现结果，并根据记录定位常见错误。',
      rubric:rubric([['可复现性',8,'前提、步骤和预期清晰'],['结果证据',6,'产物可验证'],['复盘质量',6,'能指出原因和下一步改进']])},
    {name:'案例写作', title:'把课堂方法写成一个业务案例',scenario:'向一位没有参加课程的业务负责人介绍一次真实工作中的取舍，案例需脱敏。',
      requirements:['用事实交代矛盾和约束','比较两种可行做法并说明取舍','写出验证结果或后续验证计划'],
      deliverable:'一篇 500 至 800 字的案例，注明使用的课堂方法。',acceptance:'读者能说清为什么选择该做法，以及如何判断它有效。',
      rubric:rubric([['问题界定',20,'背景和限制清晰'],['方法运用',35,'准确应用课堂概念'],['论据与取舍',30,'用证据比较可选方案'],['表达',15,'结构清楚，便于复用']])}
  ];
  const examPresets = [
    {name:'随堂小测',focus:'核对本节课的关键概念，避免偏题和陷阱',level:'基础',n:[3,2,0,0],p:[2,2,2,10]},
    {name:'课后巩固',focus:'结合一个实际案例检查学员迁移运用的能力',level:'应用',n:[4,2,1,1],p:[3,2,4,10]},
    {name:'结课考核',focus:'覆盖核心知识、易错点和综合决策，简答题需给出分点标准',level:'综合',n:[8,4,2,2],p:[5,5,5,15]}
  ].map(x => ({...x,counts:byType((t,i)=>x.n[i]),scores:byType((t,i)=>x.p[i])}));
  const reviewStyles = {
    evidence:'逐项核对证据。指出答案中支持该分值的内容，无法核实的部分标为需要人工核对。',
    coaching:'在标准范围内评分。先指出做对的一点，再给一个具体可执行的改进动作。',
    strict:'严格按要点逐条给分。列出缺失的必要条件和对应扣分依据。'
  };
  const styleNames = {evidence:'按证据核对',coaching:'辅导式反馈',strict:'逐点核分'};

  // Keep legacy task IDs. Rubric totals, teacher and student views now agree.
  const defaults = [
    ['方案文档','提交活动策划方案，列明目标、日程、预算和分工。',[['结构完整',6],['业务场景',2],['可执行性',2],['风险预案',2],['迭代过程',2],['格式规范',2],['验证与反思',4]]],
    ['报名表清洗','提交清洗结果和校验说明。',[['去重准确',4],['校验位核对',4],['字段一致性',3],['缺失值处理',3],['分区汇总',6]]],
    ['汇报与推介','提交汇报演示文稿或可浏览的演示页面。',[['结构完整',5],['叙事清晰',3],['数据呈现',2],['视觉规范',2],['演讲提示',3]]],
    ['宣传物料包','提交视频脚本、分镜表或宣传物料包。',[['结构完整',3],['分镜信息',3],['时长控制',1],['文案传播力',3]]],
    ['项目协作','提交项目主页、成员、文档区与任务区截图。',[['项目创建',3],['成员邀请',3],['文档上传',2],['任务清单',2],['关键要素标注',5]]],
    ['对账情况报告','提交差异清单、定位依据和处理建议。',[['差异识别',10],['定位准确',3],['金额核对',3],['处理建议',4]]]
  ].map(([title,deliverable,items],i)=>({id:'T'+(i+1),title,deliverable,scenario:'',requirements:[],acceptance:'',rubric:rubric(items)}));

  function criteria(task={}, stored={}) {
    const r = stored?.[task.id] || task.rubric;
    if(Array.isArray(r) && r.length) return r.map(c=>({t:text(c.t),pts:Number(c.pts),desc:text(c.desc)}));
    const max = points(task.pts,1000) ? Math.round(task.pts*10) : 200;
    const req = (task.requirements||[]).map(text).filter(Boolean).slice(0,Math.min(max,6));
    if(!req.length) req.push(task.acceptance || task.deliverable || '完成交付要求');
    return req.map((t,i)=>({t,pts:(Math.floor(max/req.length)+(i<max%req.length?1:0))/10,desc:''}));
  }
  function taskList(d) {
    const count=d.hwCount ?? d.config?.hwCount;
    const tasks=d.tasks?.length ? d.tasks : count===0 ? [] : defaults.slice(0,Math.max(1,Math.min(6,Number(count)||6)));
    return tasks.map(t=>{
      const rubric = criteria(t,d.rubrics);
      return {...t,rubric,pts:sum(rubric.map(c=>c.pts))};
    });
  }
  // Portable shape. No room identifiers, submissions or staff assignments.
  function templateTask(raw={}){
    const t=Object.fromEntries(['title','goal','scenario','deliverable','acceptance','reference'].map(k=>[k,text(raw[k])]));
    t.requirements=Array.isArray(raw.requirements)?raw.requirements.map(text).filter(Boolean):[];
    t.rubric=criteria({...t,rubric:raw.rubric,pts:raw.pts});
    t.pts=sum(t.rubric.map(c=>c.pts));
    return t;
  }
  // A warning for the teacher, not a ban on intentionally worked examples.
  // Given values repeated in the scenario are expected in the specification.
  function disclosureRisks(task) {
    const strip=s=>text(s).normalize('NFKC').replace(/\s/g,'');
    const reference=strip(task.reference);
    if(!reference)return [];
    const given=strip(task.scenario);
    const values=s=>s.match(/\d+(?:\.\d+)?(?:%|个百分点)|(?:[01]?\d|2[0-3]):[0-5]\d/g)||[];
    const known=new Set(values(given));
    const results=new Set(values(reference).filter(x=>!known.has(x)));
    const phrases=reference.split(/[，,。；;！!？?\n]/).filter(x=>x.length>=10&&!given.includes(x));
    const fields=[['标题',task.title],['学习目标',task.goal],['任务要求',(task.requirements||[]).join('；')],
      ['交付物',task.deliverable],['验收说明',task.acceptance],['评分项名称',(task.rubric||[]).map(x=>x.t).join('；')]];
    const alerts=[];
    for(const [name,raw] of fields){
      const s=strip(raw);
      const match=values(s).find(x=>results.has(x))||phrases.find(x=>s.includes(x));
      if(match)alerts.push(name+'中出现讲师参考里的「'+match.slice(0,28)+'」');
    }
    if(given&&reference.length>=10&&given.includes(reference))alerts.push('任务背景包含完整讲师参考');
    return alerts;
  }
  function taskIssue(task) {
    if(!text(task?.title) || text(task.title).length>80) return '请填写 1 至 80 字的作业标题';
    if(text(task.goal).length>500||text(task.reference).length>4000)return '学习目标限 500 字，内部参考限 4000 字';
    if(['scenario','deliverable','acceptance'].some(k=>text(task[k]).length>1000))return '背景、交付物和验收说明各限 1000 字';
    if(!Array.isArray(task.requirements) || task.requirements.length>20 || task.requirements.some(x=>!text(x)||text(x).length>300)) return '任务要求限 20 条，每条 1 至 300 字';
    const r=task.rubric;
    if(!Array.isArray(r)||!r.length||r.length>20)return '请设置 1 至 20 项评分标准';
    if(r.some(c=> !text(c?.t) || text(c.t).length>300 || text(c.desc).length>1000 || !points(c.pts,1000)))return '每项需有名称和正分值，最多一位小数';
    if(new Set(r.map(c=>text(c.t))).size!==r.length) return '评分项名称不能重复';
    if(sum(r.map(c=>c.pts))>1000)return '总分不能超过 1000 分';
    return '';
  }
  // Compare bounded decimal strings as integers at the same scale. A numeric
  // policy is always explicit. Strict text never folds case or leading zeros.
  function fixedDecimal(value,unit=''){
    let v=text(value).normalize('NFKC').replace(/^−/,'-');
    const suffix=text(unit).normalize('NFKC');
    if(suffix&&v.endsWith(suffix))v=v.slice(0,-suffix.length).trim();
    if(!/^[+-]?(?:\d{1,24}(?:\.\d{1,12})?|\.\d{1,12})$/.test(v))return null;
    const [whole,fraction='']=v.replace(/^[+-]/,'').split('.');
    return BigInt((whole||'0')+fraction.padEnd(12,'0'))*(v.startsWith('-')?-1n:1n);
  }
  function acceptsBlank(q,value){
    const raw=text(value);
    if(!raw)return false;
    const rule=q.rule||{},answers=[q.answer,...(rule.accepted||[])];
    if(rule.mode!=='number')return answers.some(a=>text(a)===raw);
    const v=fixedDecimal(raw,rule.unit),delta=fixedDecimal(rule.tolerance||'0');
    if(v==null||delta==null||delta<0n)return false;
    return answers.some(a=>{
      const target=fixedDecimal(a,rule.unit);
      return target!=null&&v>=target-delta&&v<=target+delta;
    });
  }
  function question(input={}) {
    const type=input.type;
    const q={type,q:text(input.q),explanation:text(input.explanation)};
    const source=text(input.source),sourceId=text(input.sourceId||input.id);
    if(source)q.source=source.slice(0,220);
    if(sourceId)q.sourceId=sourceId.slice(0,120);
    if(input.keepVariant===true)q.keepVariant=true;
    for(const key of ['topic','citation','quote']){
      if(text(input[key]))q[key]=text(input[key]);
    }
    if(type==='choice') {
      q.options=Array.isArray(input.options)?input.options.map(text):[];
      while(q.options.length && !q.options.at(-1))q.options.pop();
      q.answer=text(input.answer).normalize('NFKC').toUpperCase();
    }else if(type==='short')q.ref=text(input.ref);
    else if(type==='judge'){
      const a=text(input.answer);
      q.answer=/^(true|正确|对|是|√|✓)$/i.test(a)?'对':/^(false|错误|错|否|×|✗)$/i.test(a)?'错':a;
    }else{
      q.answer=text(input.answer);
      if(type==='blank'&&input.rule!=null){
        const rule=input.rule;
        q.rule={mode:text(rule.mode)||'strict',unit:text(rule.unit),tolerance:text(rule.tolerance)||'0',
          accepted:Array.isArray(rule.accepted)?rule.accepted.map(text):rule.accepted==null?[]:null};
      }
    }
    return q;
  }
  // Teacher-only cues. These checks never modify a key or an awarded score.
  // Compare visible stems across formats, not the bare answer or broad topic.
  function draftHints(list,existing=[]){
    const notes=list.map(()=>[]),groups=new Map();
    const compact=s=>text(s).normalize('NFKC').replace(/\s/g,'');
    const words=s=>s.replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
    const numbers=s=>s.match(/\d+(?:\.\d+)?/g)||[];
    const seen=(s,a)=>/^\d+(?:\.\d+)?$/.test(a)?numbers(s).includes(a):s.includes(a);
    // A new course or class name can conceal the same inputs. Compare
    // four measured counts, not arbitrary dates, IDs or policy percentages.
    function sampleKey(stem){
      const sample=[];
      for(const [,n,u] of stem.matchAll(/([+\-−]?\d+(?:\.\d+)?)(人|名|件|套|箱|台|份|组|张|册|笔|元|单|次|辆|场|条|批|家)/g)){
        sample.push(n+(u==='名'?'人':u));
        if(sample.length===4)break;
      }
      return sample.length===4&&new Set(sample).size>=3?sample.sort().join('|'):'';
    }
    // Index all visible options, including distractors. Never look at a
    // private answer key or explanation to decide what a learner can see.
    // Compare whole values rather than substrings (e.g. 78 vs 178).
    // Separate clock times from ordinary numbers; 10:05 is not 10 or 5.
    const calendar=/\d{4}(?:年\d{1,2}月\d{1,2}日|[-/.]\d{1,2}[-/.]\d{1,2})/;
    const quantity=new RegExp(calendar.source+'|'+/\d+:\d+|[+\-−]?(?:\d+(?:\.\d+)?|\.\d+)/.source,'g');
    const unitOf=s=>s.match(/^(?:%|个百分点|小时|分钟|秒|人|名|件|套|箱|台|份|组|张|册|笔|元|单|次|辆|场|条|批|家|个|天|分|米|千米|公斤|年|月|日|[a-zA-Z]+)/)?.[0]||'';
    function numberKey(n,u){
      if(calendar.test(n))return 'date:'+n;
      if(n.includes(':'))return 'time:'+n.padStart(5,'0');
      const value=fixedDecimal(n);
      return value==null?'':value+'|'+(u==='名'?'人':u);
    }
    function visibleOptions(q){
      const options=q.options.slice(0,4).map(s=>compact(s.slice(0,500)));
      const values=new Set();
      for(const s of options)for(const m of s.matchAll(quantity)){
        values.add(numberKey(m[0],unitOf(s.slice(m.index+m[0].length))));
      }
      return {options,values};
    }
    function blankKey(q,answer,ask){
      const n=answer.match(quantity)?.[0];
      if(!n||!answer.startsWith(n))return '';
      const written=answer.slice(n.length);
      if(written&&written!==unitOf(written))return '';
      return numberKey(n,written||compact(q.rule?.unit)||unitOf(ask.split(/_{2,}/)[1]||''));
    }
    function disclosed(fill,choice){
      if(!choice.visible||fill.q.type!=='blank')return false;
      if(fill.numeric)return choice.visible.values.has(fill.numeric);
      const word=fill.answer;
      return word.length>=3&&!/\d/.test(word)&&choice.visible.options.some(s=>s.includes(word));
    }
    function body(input,i){
      const q=question(input||{});
      const lines=text(q.q).slice(0,1500).split(/\r?\n/);
      const given=lines.length>1?compact(lines.shift()):'';
      const ask=compact(lines.join('')),stem=given+ask;
      const answer=compact(q.type==='choice'?q.options?.['ABCD'.indexOf(q.answer)]:q.answer);
      const value=answer.replace(/%$/,'');
      const unit=answer.endsWith('%')||/_{2,}%/.test(ask)||q.rule?.unit==='%'?'%':'';
      const key=/^\d+(?:\.\d+)?$/.test(value)?value.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')+unit:answer;
      const group=words(given||stem).replace(/(?:需要|需|应)将/g,'将').slice(0,24);
      const keys=[];
      if(group.length>=18)keys.push(group);
      const digits=numbers(given||stem);
      if(digits.length>=3)keys.push(group.slice(0,8)+'|'+digits.slice(0,8).join('/'));
      const sample=sampleKey(stem);
      if(sample)keys.push('sample:'+sample);
      // A pasted spreadsheet cell can put the case and the question
      // on the same line. A common introduction alone is insufficient.
      const intro=given?given+compact(lines.slice(0,-1).join('')):stem.slice(0,stem.lastIndexOf('。',stem.length-2)+1);
      const context=intro.length>=10?intro.replace(/[。?!]$/,''):'';
      if(context)keys.push('case:'+context);
      const numeric=q.type==='blank'?blankKey(q,answer,ask):'';
      const visible=q.type==='choice'?visibleOptions(q):null;
      for(const k of keys){
        if(!groups.has(k))groups.set(k,[]);
        groups.get(k).push(i);
      }
      const inputs=Array.from(intro.matchAll(quantity),m=>m[0]).filter(s=>!calendar.test(s)&&!s.includes(':')).slice(0,4);
      const facts=given&&inputs.length===4&&new Set(inputs).size>=3?inputs.join('|'):'';
      return {q,given,ask,stem,answer,key,keys,facts,sample,context,numeric,visible};
    }
    // A long correct option copied almost verbatim makes a selection exercise
    // a reading cue. A phrase also repeated in distractors is weak evidence.
    function echoes({q,given,stem,answer}){
      const option=words(answer),input=words(given||stem);
      if(option.length<9||input.length<9||!Array.isArray(q.options))return false;
      if(input.includes(option))return true;
      const grams=new Set();
      for(let i=1;i<input.length;i++)grams.add(input.slice(i-1,i+1));
      function overlap(word){
        let shared=0;
        for(let i=1;i<word.length;i++)if(grams.has(word.slice(i-1,i+1)))shared++;
        return word.length<7?0:shared/(word.length-1);
      }
      const score=overlap(option);
      return score>=.72&&q.options.slice(0,4).every((s,i)=>
        i==='ABCD'.indexOf(q.answer)||score-overlap(words(compact(s)))>=.14);
    }
    // A procedural answer can appear in a choice even if both problems
    // technically have different inputs. Index long fragments once instead
    // of comparing each reference against every option in a large bank.
    function linkedSolutions(entries){
      const choices=new Map(),links=new Map(),n=18;
      entries.forEach(({q,answer},i)=>{
        if(q.type!=='choice')return;
        const option=words(answer).slice(0,512);
        for(let a=0;a<=option.length-n;a+=4){
          const fragment=option.slice(a,a+n);
          if(!choices.has(fragment))choices.set(fragment,i);
        }
      });
      if(choices.size)entries.forEach(({q},j)=>{
        if(q.type!=='short')return;
        const response=words(compact(q.ref)).slice(0,3000);
        for(let a=0;a<=response.length-n;a++){
          const fragment=response.slice(a,a+n);
          const i=choices.get(fragment);
          if(i===undefined)continue;
          links.set(i,j);
          links.set(j,i);
          break;
        }
      });
      return links;
    }
    function targetRate(s){
      const matches=Array.from(s.matchAll(/(?:目标|及格线|达标线|门槛|阈值)[^。，、；%！？\d]{0,12}(\d+(?:\.\d+)?)%/g));
      return matches.length===1?Number(matches[0][1]):null;
    }
    // Check explicit claims about a simple mean, without solving the
    // exercise or rewriting an intentionally incorrect example.
    function rateMeanIssue(given){
      const claim=given.match(/(?:直接平均|算术平均(?:值)?|简单平均)(?:[,，、]?(?:得出|得到|可得|结果|后|为|是|=|:)){1,3}(\d{1,3}(?:\.\d{1,4})?)%/);
      if(!claim)return '';
      const ratios=Array.from(given.matchAll(/(?:报名|登记|应到)(?:人数)?(?:为|共|有)?(\d{1,8})[人名]?[、,，:](?:实际到场|到场|签到|实到|到课|出席)(?:人数)?(?:为|共|有)?(\d{1,8})[人名]?/g));
      if(ratios.length!==2||ratios.some(m=>Number(m[1])===0||Number(m[2])>Number(m[1])))return '';
      const rate=ratios.reduce((n,m)=>n+Number(m[2])/Number(m[1])*50,0);
      const places=claim[1].split('.')[1]?.length||0;
      if(Math.abs(rate-Number(claim[1]))<=.5/10**places+1e-8)return '';
      return '按两组原始人数直接平均约为 '+Number(rate.toFixed(4))+'%，与题设中的 '+claim[1]+'% 不同。请核对是否故意设置的错误示例';
    }
    const entries=list.concat(existing).map(body);
    const links=linkedSolutions(entries);
    const name=i=>i<list.length?'第 '+(i+1)+' 题':'现有题库第 '+(i-list.length+1)+' 题';
    list.forEach((_,i)=>{
      const row=entries[i],{q,given,ask,answer,key,keys,stem}=row;
      if(links.has(i))notes[i].push('与'+name(links.get(i))+'的选项和简答参考有长段重合，请核对是否泄露解法');
      if(q.source?.startsWith('模型草稿')&&!q.quote)notes[i].push('模型出题缺少可追溯的材料摘录，请核对原文');
      const meanIssue=rateMeanIssue(given);
      if(meanIssue)notes[i].push(meanIssue);
      if(q.type==='blank'&&/(?:至少|最少|还需|还差).{0,18}_{2,}/.test(ask)&&
          /(?:或者|或涉及|或影响|满足其一|任一(?:条件|项)|任一即可)/.test(compact(q.quote))&&
          !/(?:其[他余]条件不变|仍(?:只|限|在|为)|仅(?:限|在|增加)|只考虑|不(?:得|能)(?:跨|新增)|不增加|保持.*不变)/.test(stem)){
        notes[i].push('规则有多种达成方式，请写清哪些条件保持不变，核对最小值是否唯一');
      }
      if(q.quote&&given){
        const original=targetRate(compact(q.quote)),current=targetRate(given);
        if(original!=null&&current!=null&&original!==current){
          notes[i].push('题设目标 '+current+'% 与材料摘录中的 '+original+'% 不同，请确认变式是否允许调整目标');
        }
      }
      if(q.type==='choice'&&echoes(row))notes[i].push('题干与正确选项高度重合，请删去直接提示做法的内容');
      if(q.type==='judge'&&q.answer==='对'&&
          /(?:高于|低于|多于|少于|差异|更高|更低|增加|下降|提高|变化|显著|只要|仅凭|相关).{0,48}(?:即可|足以|必定|就能|可直接|说明|证明|因此|一定).{0,32}(?:导致|造成|归因|引起|因果|有效|原因)/.test(stem)){
        notes[i].push('结论包含因果推断，请核实仅凭观察到的差异能否排除偶然波动等解释');
      }
      if(q.type==='blank'&&/^[-−]\d/.test(answer)&&/(?:高出|低于|超出|还差|相差|超过|少了|多了|提前|缩短).{0,10}_{2,}/.test(ask)){
        notes[i].push('答案是负数，请核对比较方向、差值和填空格式');
      }
      if(q.type==='short'&&/(?:截至|截止|观察时点|目前|当前)/.test(stem)&&
          /(?:尚未|还未|未能|仍未|没有|已经|均已|全部).{0,12}(?:完成|结束|到期|截止|超时|逾期)/.test(compact(q.ref)+compact(q.explanation))&&
          !/(?:尚未|还未|仍未|已经|均已|全部).{0,9}(?:完成|结束|到期|截止|超时|逾期)|(?:结束时间|截止时[刻间]|观察期已|签到已)/.test(stem)){
        notes[i].push('参考或评分要点推断了完成状态，请核对题面有无截止时间或其他明确依据');
      }
      const unit=ask.match(/_{2,}(小时|分钟|组|人|天|个|级)/)?.[1];
      if(q.type==='blank'&&((answer.length>=2&&(seen(given,answer)||seen(ask,answer)))||
          (answer.length===1&&unit&&given.includes(answer+unit)))){
        notes[i].push('题干中出现填空答案，请检查是否直接提示');
      }
      if(!keys.length||!['blank','choice','short'].includes(q.type))return;
      const peers=new Set();
      let crowded=false;
      for(const k of keys){
        const group=groups.get(k);
        // A very common opening must not hide a smaller exact match.
        if(group.length>100){crowded=true;continue;}
        for(const j of group)if(i!==j)peers.add(j);
      }
      if(crowded)notes[i].push('本组共用题干较多，请分批核对');
      let exposed=false,repeated=false,shared=false,optionHint=-1;
      const shown=q.type==='short'?new Set(compact(q.ref).match(/\d+(?:\.\d+)?(?:%|个百分点)/g)):null;
      for(const j of peers){
        const other=entries[j];
        const sameSample=row.sample&&row.sample===other.sample;
        const sameCase=sameSample||!row.sample&&!other.sample&&row.context&&row.context===other.context;
        if(optionHint<0&&sameCase){
          if(disclosed(row,other)){
            notes[i].push(name(j)+'的选项中出现本题的填空答案，请核对是否需要更换数据或改写选项');
            optionHint=j;
          }else if(disclosed(other,row)){
            notes[i].push('本题选项中出现'+name(j)+'的填空答案，请核对两题能否同卷使用');
            optionHint=j;
          }
        }
        if(!shared&&(sameSample||row.facts&&row.facts===other.facts)&&q.type!==other.q.type&&
           [q.type,other.q.type].includes('short')&&!links.has(i)){
          notes[i].push('与'+name(j)+'共用多项原始数据，请核对客观题会不会提示简答题的解法');
          shared=true;
        }
        if(!exposed&&q.type==='blank'&&answer.length>=2&&seen(other.ask,answer)){
          notes[i].push(name(j)+'使用相同材料且出现本题答案');
          exposed=true;
        }
        if(!repeated&&j!==optionHint&&key&&key===other.key&&['blank','choice'].includes(other.q.type)&&
           (q.type!==other.q.type||key.length>=2)&&other.stem!==stem){
          notes[i].push('与'+name(j)+'的材料和答案相同，请确认两题考查不同能力');
          repeated=true;
        }
        if(!exposed&&q.type==='short'&&other.q.type==='judge'){
          const leaks=new Set((other.ask.match(/\d+(?:\.\d+)?(?:%|个百分点)/g)||[])
            .filter(v=>shown.has(v)&&!stem.includes(v)));
          if(leaks.size>=2){
            notes[i].push(name(j)+'的判断陈述含多项参考结果，请检查跨题提示');
            exposed=true;
          }
        }
        if(exposed&&repeated&&optionHint>=0&&shared)break;
      }
    });
    return notes;
  }
  // Explicit self-corrections are not final choices. Keep the draft editable.
  function choiceConflict(q) {
    if(q.type!=='choice')return '';
    const remarks=text(q.explanation);
    if(/(?:题目|题干|本题|该题|选项设计|选项设置)(?:的)?(?:设计|设置|本身)?(?:有误|存在歧义|有多个正确|没有正确|无正确|不成立)|(?:将题干改为|改写题干|重新出题|修正后的题目|选项[ A-D]*改为)/.test(remarks)){
      return '解析中仍有改题说明或指出题目有误，请修订题干、选项和答案';
    }
    return '';
  }
  function judgeConflict(q) {
    if(q.type!=='judge')return '';
    // Only match an explicit verdict about the whole statement, not e.g.
    // "第一个前提错误", which may explain why the proposition is true.
    const marked=q.explanation?.match(/(?:结论(?:为|是|[：:])|(?:本题|该陈述|此说法|本说法)(?:判为|为|是|应为)?|应判(?:为)?)\s*[“「"]?(正确|错误|对|错)[”」"]?[。，.!！\s]*$/);
    const quoted=q.explanation?.match(/[“「"]([^“”「」"]{4,})[”」"](?:的说法|这一说法)?(?:是|为)?(错误|正确)[。.!！\s]*$/);
    const answer=marked?.[1]||(quoted&&q.q.includes(quoted[1])?quoted[2]:'');
    if(answer&&q.answer!==(/^(正确|对)$/.test(answer)?'对':'错'))return '答案与解析的判断结论相反，请核对';
    return '';
  }
  function questionIssue(q) {
    if(!types.includes(q.type)) return '题型无法识别';
    if(!norm(q.q) || q.q.length>1500)return '题干应为 1 至 1500 字';
    if(q.topic?.length>48||q.citation?.length>160||q.quote?.length>180)return '知识点限 48 字，出处限 160 字，材料摘录限 180 字';
    if(q.explanation.length>1600)return '解析或评分要点限 1600 字';
    if(q.type==='choice'){
      if(q.options.length<2 || q.options.length>4 || q.options.some(o=>!o || o.length>500))return '请从 A 开始连续填写 2 至 4 项，每项限 500 字';
      if(new Set(q.options.map(o=>o.normalize('NFKC').toLowerCase())).size!==q.options.length)return '选项不能重复';
      if(!/^[A-D]$/.test(q.answer) || !q.options[q.answer.charCodeAt(0)-65])return '正确答案必须对应已填写的选项';
      return choiceConflict(q);
    }else if(q.type==='judge'&&!['对','错'].includes(q.answer))return '判断题答案请填对或错';
    else if(q.type==='judge')return judgeConflict(q);
    else if(q.type==='short'&&(!q.ref||q.ref.length>3000))return '参考答案应为 1 至 3000 字';
    else if(q.type==='blank'){
      if(!q.answer||q.answer.length>500)return '请填写标准答案，限 500 字';
      if(q.rule){
        const {mode,unit,tolerance,accepted}=q.rule;
        if(!['strict','number'].includes(mode))return '匹配方式请选择严格或数字';
        if(!Array.isArray(accepted)||accepted.length>20||accepted.some(x=>!x||x.length>500))return '其他可接受答案最多 20 个，每个限 500 字';
        if(new Set([q.answer,...accepted]).size!==1+accepted.length)return '备选答案与标准答案或其他备选项重复';
        if(mode==='strict'&&(unit||tolerance!=='0'))return '仅数字模式可指定单位和容差';
        if(mode==='number'){
          if(unit.length>24||/^[0-9.,+\-\s]/.test(unit.normalize('NFKC')))return '请填写合法单位，如 分钟 或 %';
          const delta=fixedDecimal(tolerance);
          if(delta==null||delta<0n)return '绝对容差应为非负数字，最多 12 位小数';
          if([q.answer,...accepted].some(a=>fixedDecimal(a,unit)==null))return '请核对数字答案与单位，整数最多 24 位，小数最多 12 位';
        }
      }
    }
    return '';
  }
  function questionKey(item){
    const q=question(item),r=q.rule;
    return JSON.stringify([norm(q.q),q.type,q.options||[],q.answer||q.ref,q.explanation,q.topic,q.citation,q.quote,
      r?.mode||'strict',r?.unit||'',r?.tolerance||'0',[...(r?.accepted||[])].sort()]);
  }
  function inspect(list,existing=[]) {
    const exact=new Map(),similar=new Map();
    function register(q,i,inBank){
      const link={q,i,inBank};
      exact.set(questionKey(q),link);
      if(!similar.has(norm(q.q)))similar.set(norm(q.q),link);
    }
    existing.forEach((x,i)=>register(question(x),i,true));
    return list.map((x,i)=>{
      const q=question(x||{}),invalid=questionIssue(q);
      const match=exact.get(questionKey(q)),peer=match||similar.get(norm(q.q));
      const duplicate=!invalid&&!!match,variant=!invalid&&!match&&!!peer;
      const error=invalid||(duplicate?'完全重复，请核对来源':variant&&!q.keepVariant?'同题干，内容不同，请比较后决定':'');
      if(!invalid&&!duplicate)register(q,i,false);
      return {q,error,duplicate,variant,peer:invalid?null:peer};
    });
  }
  // Selection belongs to one room bank. A missing ID must never widen the draw.
  function selectedBank(bank,pool){
    if(pool==null)return bank||empty();
    const chosen=new Set(Array.isArray(pool)?pool:[]);
    return byType(t=>(bank?.[t]||[]).filter(q=>chosen.has(q.id)));
  }
  function paperPlan(config={},available,bank) {
    let count=0;
    const errors=[], parts=[],pool=config.pool;
    if(pool!=null){
      if(!Array.isArray(pool)||!pool.length||pool.length>200||pool.some(id=>typeof id!=='string'||!id.trim()||id.length>160)||new Set(pool).size!==pool.length){
        errors.push('请限定 1 至 200 道不同的题目');
      }else if(bank){
        available=counts(selectedBank(bank,pool));
        if(sum(Object.values(available))!==pool.length)errors.push('已选题目有变化，请重新选题');
      }
    }
    const requested=byType(t=>Number(config.counts?.[t]??0));
    const scores=byType(t=>Number(config.scores?.[t]??0));
    for(const t of types) {
      const n=requested[t], p=scores[t];
      if(!Number.isInteger(n)||n<0||n>200)errors.push(names[t]+'数量需为 0 至 200 的整数');
      else if(available && n>available[t])errors.push(names[t]+'还缺 '+(n-available[t])+' 道');
      if(n && !points(p,1000))errors.push(names[t]+'单题分值需大于 0，最多一位小数');
      if(!n && !points(p,1000,true))scores[t]=0;
      count+=n;
      parts.push(n*p);
    }
    if(!count)errors.push('请至少选择一道题');
    if(count>200)errors.push('每卷最多 200 道题');
    return {errors,count,points:sum(parts),config:{mode:config.mode==='seq'?'seq':'random',counts:requested,scores,...(config.results==='manual'?{results:'manual'}:{}),...(pool!=null?{pool}:{})}};
  }
  // Allocate whole questions by largest remainder, with a stable order for ties.
  // The author can inspect and change the allocation before any model call.
  function blueprint(raw={}){
    const plan=paperPlan(raw),errors=[...plan.errors];
    const name=text(raw.name),focus=text(raw.focus),level=text(raw.level),audience=text(raw.audience),citation=text(raw.citation);
    if(!name||name.length>64)errors.push('模板名称为 1 至 64 字');
    if(!focus||focus.length>500)errors.push('请用 1 至 500 字说明教学目标');
    if(audience.length>150||citation.length>160)errors.push('授课对象限 150 字，出处限 160 字');
    if(!['基础','应用','综合'].includes(level))errors.push('请设置难度');
    if(plan.count>20)errors.push('单次命题最多 20 道，请拆分为多个模板');
    const items=raw.topics??[], valid=Array.isArray(items)&&items.length<=10;
    if(!valid)errors.push('最多设置 10 个知识点');
    const topics=valid?items.map(x=>({label:text(x?.label),weight:Number(text(x?.weight))})):[];
    if(topics.some(x=>!x.label||x.label.length>48))errors.push('知识点名称为 1 至 48 字');
    if(new Set(topics.map(x=>x.label)).size!==topics.length)errors.push('知识点名称不能重复');
    const weight=topics.reduce((n,v)=>n+v.weight,0);
    if(topics.length&&(topics.some(x=>!Number.isInteger(x.weight)||x.weight<=0)||weight!==100))
      errors.push('占比请填正整数，合计应为 100%');
    const targets=[];
    if(!errors.length&&topics.length){
      const sorted=topics.map(({label,weight},i)=>{
        const product=plan.count*weight;
        targets.push({label,count:Math.floor(product/100)});
        return {i,remainder:product%100};
      }).sort((a,b)=>b.remainder-a.remainder);
      const left=plan.count-sum(targets.map(x=>x.count));
      for(const {i} of sorted.slice(0,left))targets[i].count++;
      if(targets.some(x=>!x.count))errors.push('有知识点分不到题，请调高其占比或增加题量');
    }
    const {counts,scores}=plan.config;
    return {errors,config:{name,level,focus,audience,citation,topics,counts,scores},count:plan.count,points:plan.points,targets};
  }
  function coverage(brief,list){
    const {config,targets,errors}=blueprint(brief);
    if(errors.length)return {errors,matches:[],points:0};
    const actual=types.map(t=>({label:names[t],target:config.counts[t],count:list.filter(q=>q.type===t).length}));
    const topics=targets.map(t=>({label:t.label,target:t.count,count:list.filter(q=>q.topic===t.label).length}));
    if(topics.length){
      const unknown=list.length-sum(topics.map(t=>t.count));
      if(unknown)topics.push({label:'未归入知识点',target:0,count:unknown});
    }
    return {errors,matches:[...actual.filter(x=>x.count||x.target),...topics],points:sum(types.map((t,i)=>actual[i].count*config.scores[t]))};
  }
  return {blueprint,coverage,selectedBank,names,types,byType,counts,empty,sum,mean,percent,text,points,rows,templates,examPresets,reviewStyles,styleNames,defaults,criteria,taskList,templateTask,taskIssue,disclosureRisks,question,questionKey,questionIssue,judgeConflict,choiceConflict,draftHints,inspect,acceptsBlank,paperPlan};
});
