import test from 'node:test';
import assert from 'node:assert/strict';
import R from '../templates/assessment-rules.js';
import {assist, prepareBank, rubricParts, submissionVersion} from '../templates/assessment.mjs';

const produce = (value, check=()=>{}) => async (messages, tokens, json, purpose)=>{
  const body=JSON.parse(messages[1].content);
  assert.equal(purpose,body.kind);
  assert(json&&tokens>0);
  check(body);
  return {ok:true,content:JSON.stringify(value),ms:4,model:'isolated-test'};
};

test('staff-only answers: flag reused results in public descriptions, not given conditions',()=>{
  const task={reference:'达到78%，应在09:55前交。',scenario:'目标78%',acceptance:'核算是否达到78%'};
  assert.deepEqual(R.disclosureRisks(task),[]);
  assert.match(R.disclosureRisks({...task,acceptance:'算得09：55'})[0],/验收说明/);
  assert.equal(R.disclosureRisks({...task,scenario:'',title:'结果为78%'}).length,2);
});

test('a visible option may disclose a blank even with renamed groups, reordered cases or a different key',()=>{
  const a='假设某班报名100人、实到82人，另一班报名60人、实到45人。';
  const b='南班登记 ６０ 名、到场 ４５ 名，北班登记 １００ 名、到场 ８２ 名。';
  const pick={type:'choice',q:a+'\n以下结论哪项有误？',options:['总计80%，达标','总计７９．３７５０％，未达标'],answer:'A'};
  const fill={type:'blank',q:b+'\n总计到场率为____%（保留三位小数）。',answer:'79.375'};
  const short={type:'short',q:'两组无重复报名。'+b+'\n请算出总体到场率并解释。',ref:'为79.375%'};
  const bank=[pick,fill,short],copy=structuredClone(bank);
  const issue=R.draftHints(bank);
  assert.match(issue[0].join(),/选项.*第 2 题.*填空/);
  assert.match(issue[1].join(),/第 1 题.*选项.*填空/);
  assert.match(issue[2].join(),/共用多项原始数据/);
  assert.deepEqual(bank,copy);
  for(const existing of [pick,{...pick,answer:'B'}]){
    assert.match(R.draftHints([fill],[existing])[0].join(),/现有题库第 1 题.*选项/);
    assert.match(R.draftHints([existing],[fill])[0].join(),/选项.*现有题库第 1 题/);
  }
  const hints=(q,options=pick.options)=>R.draftHints([{...pick,q,options,explanation:'答案79.375%'},fill]).flat();
  assert.deepEqual(hints(pick.q.replace('45人','46人')),[]);
  assert.deepEqual(hints(pick.q,['179.375%','79.3751%','79.375人','-79.375%']),[]);
  assert.deepEqual(hints(pick.q,['9:00','100%']),[]);
});

test('a shared case can expose a word in any public option, without matching a generic introduction',()=>{
  const stem='资料验收时发现没有附源文件，接收人仅在聊天中回复收到。';
  const pick={type:'choice',q:stem+'\n应怎样处理？',options:['退回并写明缺失内容','直接通过'],answer:'A'};
  const fill={type:'blank',q:stem+'\n退回时需写明____。',answer:'缺失内容'};
  assert.match(R.draftHints([fill,pick])[0].join(),/第 2 题.*选项.*填空/);
  assert.deepEqual(R.draftHints([fill,{...pick,q:stem+'之后补齐了原件。\n下一步是什么？'}]),[[],[]]);
  assert.deepEqual(R.draftHints([fill,{...pick,options:['退回','通过'],explanation:'写明缺失内容'}]),[[],[]]);
});

test('large banks still check small matching sets and inline case text',()=>{
  const begin='教学服务团队本周复查活动数据，以下报名信息已去重。';
  const data='报名100人、实到82人，另一班报名60人、实到45人。';
  const pick={type:'choice',q:begin+data+'以下哪个结果符合记录？',options:['79.375%','80%'],answer:'A'};
  const fill={type:'blank',q:begin+data+'总计为____%。',answer:'79.375'};
  const others=Array.from({length:150},(_,i)=>({...pick,q:begin+'报名'+(130+i)+'人。练习。'}));
  assert.match(R.draftHints([fill],[...others,pick])[0].join(),/现有题库第 151 题.*选项/);
  const story='收件人核查时发现没有可编辑附件，上传者只发了预览。';
  const a={...pick,q:story+'下一步怎么办？',options:['退回并说明具体缺项','直接确认']};
  const b={...fill,q:story+'退回时还要说明____。',answer:'具体缺项'};
  assert.match(R.draftHints([b,a])[0].join(),/第 2 题.*选项/);
  assert.deepEqual(R.draftHints([a,{...b,q:story.replace('收件人','申请人')+'请说明____。'}]),[[],[]]);
});

test('keep spreadsheet line breaks and dates separate from the facts being compared',()=>{
  const intro='根据本周汇总的到课记录作答。\n';
  const item={type:'choice',q:intro+'春班报名100人，实到82人\n秋班报名60人，实到45人。\n合计是多少？',options:['79.375%','80%'],answer:'A'};
  const fill={type:'blank',q:intro+'东班登记60名，签到45名\n西班登记100名，签到82名。\n总体为____%。',answer:'79.375'};
  const detail=R.draftHints([item,fill]);
  assert.deepEqual(detail.map(x=>x.length),[1,1]);
  assert.ok(detail.every(x=>/选项.*填空/.test(x[0])));
  assert.deepEqual(R.draftHints([item,{...fill,q:fill.q.replace('45名','46名')}]),[[],[]]);
  const date='春季培训安排在2026年6月14日至2026年6月16日开展。限额100人。';
  const enrol={...item,q:date+'\n何时入场？',options:['2026年6月14日9:05','2026/06/15','2026-06-16']};
  const other={type:'short',q:date.replace('100人','500人')+'\n如何报名？',ref:'在手机端登记。'};
  const code={...fill,q:intro+'本场编号为____。',answer:'2026'};
  const slots={...enrol,q:intro+'何时入场？'};
  assert.doesNotMatch(R.draftHints([enrol,other]).flat().join(),/共用多项原始数据/);
  assert.deepEqual(R.draftHints([slots,code]),[[],[]]);
  assert.match(R.draftHints([{...code,answer:'09:05'},slots])[0].join(),/第 2 题.*选项/);
});

test('judge contradictions stay editable, but cannot enter the bank or replace it',async()=>{
  const judge={q:'通知和切换均未超过时限。',answer:'对',explanation:'超时。因此“均未超过时限”错误。'};
  const original={quiz:{bank:R.empty()}};
  const {draft}=await assist(original,{kind:'questions',source:'通知迟到。',counts:{judge:1}},produce({judge:[judge]}));
  assert.match(R.questionIssue(draft[0]),/结论相反/);
  assert.throws(()=>prepareBank(original,{action:'replace',bank:{judge:draft}}),/结论相反/);
  assert.deepEqual(original.quiz.bank,R.empty());
  assert.equal(R.questionIssue({...draft[0],answer:'错'}),'');
  assert.equal(R.questionIssue({...draft[0],explanation:'题干的前一个假设错误。'}),'');
  assert.match(R.questionIssue({...draft[0],explanation:'重新计算后的结论为错。'}),/结论相反/);
});

test('source quotes must resolve to original text and only approved numeric variants are added',async()=>{
  const bad={mode:'number',tolerance:'70',accepted:['0']};
  const blank=[
    {q:'填百分数 ____%',answer:'70',given:'本次训练营合计到场 70 人，报名 100 人，名单无重复。',quote:'到场70人',rule:bad},
    {q:'最晚时间 ____',answer:'09:55',quote:'这个时间是正确的'},
    {q:'应该有 ____ 组',answer:'两'},
    {q:'编号 ____',answer:'0123'},
  ].map(x=>({...x,topic:'验证',explanation:'请核对'}));
  const brief={name:'复盘',focus:'确定输入',level:'应用',topics:[{label:'验证',weight:100}],counts:{blank:4},scores:{blank:2}};
  const data={kind:'questions',brief,source:'签到记录，到场 70 人。'};
  const {draft}=await assist({},data,produce({blank},p=>{
    assert.equal(p.slots.blank.length,4);
    assert.equal(new Set(p.itemPlan.blank).size,4);
    assert.deepEqual(p.itemPlan.short,[]);
  }));
  const [percent,clock,count,id]=draft;
  assert.equal(percent.quote,'到场 70 人');
  assert(percent.q.startsWith(blank[0].given));
  assert.equal(clock.quote,undefined);
  assert(R.acceptsBlank(percent,'７０.０％')&&!R.acceptsBlank(percent,'0'));
  assert(R.acceptsBlank(clock,'9：55')&&!R.acceptsBlank(clock,'9:50'));
  assert(R.acceptsBlank(count,'2')&&R.acceptsBlank(count,'二'));
  assert(!R.acceptsBlank(id,'123'));
  const form={blank:[{q:'最迟在____上传（格式：HH:MM）。',answer:'次日10:20',explanation:'跨日计算'}]};
  const [timed]=(await assist({},{kind:'questions',source:'值班制度',counts:{blank:1}},produce(form))).draft;
  assert(R.acceptsBlank(timed,'10:20')&&R.acceptsBlank(timed,'次日10:20')&&!R.acceptsBlank(timed,'昨日10:20'));
  assert(!R.acceptsBlank({answer:'两'},'2'));
  const hints=R.draftHints([percent,{type:'judge',q:blank[0].given+'\n总体是 70%。'}]);
  assert.equal(hints[0].length,2);
});

test('map the selected passage to the submitted text without trusting proposed quotes or ids',async()=>{
  const source='本次模拟课程使用签到人数作为统计依据。\n总体到场率的目标为至少 72%。\n'+'甲'.repeat(165)+'😀记录。';
  const brief={name:'课堂门槛',focus:'练习',level:'应用',topics:[{label:'验证',weight:100}],counts:{blank:6},scores:{blank:2}};
  const blank=[2,'2',0,200.5,-1,'3.0'].map((basisId,i)=>({
    basisId,topic:'验证',quote:'擅自写入的引文',q:'第 '+(i+1)+' 题，计算 ____ 人',answer:'6',explanation:'按原文计'
  }));
  const {draft}=await assist({},{kind:'questions',source,brief},produce({blank},data=>{
    assert.equal(data.source,source);
    assert.equal(data.passages[1].id,2);
    assert.equal(data.passages[1].hint,'总体到场率的目标为至少 72%。');
    for(const p of data.passages)assert(!/[\uD800-\uDFFF]/u.test(p.hint));
  }));
  assert.deepEqual(draft.map(x=>x.quote),[...Array(2).fill('总体到场率的目标为至少 72%。'),...Array(4).fill(undefined)]);
  assert(draft.every(q=>!('basisId'in q)));
  assert.match(R.draftHints(draft)[3].join(),/缺少可追溯/);
  const noPlan=await assist({},{kind:'questions',source,counts:{blank:1}},produce({blank:[blank[0]]}));
  assert.equal(noPlan.draft[0].quote,undefined);
});

test('warn teachers about a changed percentage target and cross-format clues, including stored questions',()=>{
  const v={type:'blank',q:'假设报名 80 人，目标至少７０％。\n需签到____人。',answer:'56',quote:'总体目标至少 72.0%。'};
  assert.match(R.draftHints([v])[0].join(),/70%.*72%/);
  assert.deepEqual(R.draftHints([{...v,quote:'总体目标是 70.0%。'}]),[[]]);
  assert.deepEqual(R.draftHints([{...v,quote:'目标为 85 人，到场率 46%。'}]),[[]]);
  const text='将本期报名者随机等分为两组，一组提前一天发短信，另一组维持原样，比较同时段两组到场率。';
  const numbers='报名 150 人到场105人，另一个班报名50人到场25人。';
  const c={type:'choice',q:numbers+'\n哪种方法可行？',answer:'A',options:[text,'全部发短信']};
  const s={type:'short',q:'允许调整一个班的提醒。请说明验证方法。',ref:'先选择较低的班级。'+text};
  const flags=R.draftHints([s,c]);
  assert.match(flags[0][0],/第 2 题.*简答参考/);
  assert.match(flags[1][0],/第 1 题.*简答参考/);
  assert.match(R.draftHints([s],[c])[0][0],/现有题库第 1 题/);
  const same={...s,q:numbers+'\n请复算。',ref:'分别计算。'};
  assert.match(R.draftHints([same,c])[1][0],/原始数据/);
  assert.deepEqual(R.draftHints([same,{...c,q:c.q.replace('25人','26人')}]),[[],[]]);
});

test('detect a miscomputed mean and a minimum with alternate qualifying conditions',()=>{
  const stem='甲渠报名 50 人、签到 35 人；乙渠报名 30 人、签到 15 人。把两渠道到场率直接平均，得到 65%。\n结论是什么？';
  const q={type:'choice',q:stem,options:['总计高估','总计低估'],answer:'A'};
  assert.match(R.draftHints([q])[0][0],/60%.*65%/);
  assert.deepEqual(R.draftHints([{...q,q:stem.replace('65%', '60.0%')}]),[[]]);
  assert.deepEqual(R.draftHints([{...q,q:stem.replace('50 人','0 人')}]),[[]]);
  const v={type:'blank',answer:'4',quote:'影响至少 30 名学员或涉及两个班的故障定为红级。',
    q:'一个班 26 人受影响。\n若要按红级处理，至少还需影响 ____ 名学员。'};
  assert.match(R.draftHints([v])[0][0],/最小值/);
  assert.deepEqual(R.draftHints([{...v,q:v.q.replace('若要','仍限该班，若要')}]),[[]]);
});

test('label the unique correct option locally and carry its distractor explanations through validation',async()=>{
  const brief={kind:'questions',source:'本次至少达到六人',counts:{choice:1}};
  const choice={q:'最少几人？',explanation:'包含六人本身。',correct:'6人',
    distractors:[{option:'4人',reason:'少两人'},{option:'5人',reason:'少一人'},{option:'7人',reason:'并非最少'}]};
  const [q]=(await assist({},brief,produce({choice:[choice]}))).draft;
  assert.equal(q.options['ABCD'.indexOf(q.answer)],'6人');
  for(const d of choice.distractors)assert(q.explanation.includes('ABCD'[q.options.indexOf(d.option)]+' 项　'+d.reason));
  assert.equal(R.questionIssue(q),'');
  assert.equal(R.questionIssue({...q,explanation:'六个人恰达要求，其他选项错误。'}),'');
  await assert.rejects(assist({},brief,produce({choice:[{...choice,distractors:choice.distractors.slice(1)}]})),/三项错误依据/);
  const [bad]=(await assist({},brief,produce({choice:[{...choice,explanation:'题目设计有误。将题干改为其他数字。'}]}))).draft;
  assert.match(R.questionIssue(bad),/解析中/);
  assert.throws(()=>prepareBank({},{bank:{choice:[bad]},action:'replace'}),/解析中/);
});

test('review the entire visible paper even if the independent solver agrees',()=>{
  const given='甲登记80人到场60人，乙登记20人到场10人。按总人数计算。';
  const compare='随机等分两组，提前一天短信提醒一组，另一组维持原样，同时段比较。';
  const good={type:'choice',q:given+'\n总体到场率为多少？',options:['50%','70%','65%','75%'],answer:'B'};
  const written={type:'blank',q:given+'\n总体到场率是____％。',answer:'70.0'};
  const repeated={type:'choice',q:compare+'\n请选择提醒方案。',options:[compare,'自己选组','全员提醒','不作记录'],answer:'A'};
  const cause={type:'judge',q:compare+'\n只要一组高于另一组，即可证明短信导致提升。',answer:'对'};
  const tell={type:'judge',q:given+'\n甲为75%，乙为50%，所以总体为62.5%。',answer:'错'};
  const result={type:'short',q:given+'\n计算分别与总体的到场率。',ref:'甲 75%，乙 50%，总体 70%。'};
  const rows=[good,written,repeated,cause,tell,result];
  const copy=structuredClone(rows),hints=R.draftHints(rows);
  assert.match(hints[0].join(),/第 2 题/);
  assert.match(hints[1].join(),/第 1 题/);
  assert.match(hints[2].join(),/重合/);
  assert.match(hints[3].join(),/因果/);
  assert.match(hints[5].join(),/第 5 题/);
  assert.deepEqual(rows,copy);
  assert.match(R.draftHints([written],[good])[0].join(),/现有题库第 1 题/);
  const different={...written,q:'甲登记50人，乙登记50人，共到场70人。估计缺席率为____%。',answer:'30'};
  assert.deepEqual(R.draftHints([good,different,{...cause,answer:'错'}]),[[],[],[]]);
  assert.deepEqual(R.draftHints([good,{...written,q:'独立调查：有效样本100人，通过____%。'}]),[[],[]]);
  assert.match(R.draftHints([{type:'blank',q:'实际70%，比目标72%高出____个百分点',answer:'-2'}])[0].join(),/方向/);
  assert.match(R.draftHints([{type:'blank',q:'一组先做练习。\n先做练习有____组。',answer:'一'}])[0].join(),/答案/);
  const status={type:'short',q:'每位签到者均已报名。截至周一日终，已有14人签到。怎样复盘？',ref:'签到尚未结束。'};
  assert.match(R.draftHints([status])[0].join(),/完成状态/);
  assert.deepEqual(R.draftHints([{...status,q:'签到尚未结束。'+status.q}]),[[]]);
  assert.doesNotThrow(()=>R.draftHints([null,{type:'choice',options:[],answer:null}]));
});

test('independent attempt never includes the key or reference; excerpts are opt-in',async()=>{
  const questions=[{type:'choice',q:'哪个更合理',options:['一','二','三','四'],answer:'C',quote:'原文',ref:'仅供讲师',explanation:'讲师解析'}];
  const spec={kind:'question-check',questions};
  for(const includeQuotes of [true,false]){
    const {draft}=await assist({},{...spec,includeQuotes},produce({items:[{no:1,reason:'选择第二项',answer:'二'}]},p=>{
      assert.deepEqual(p.questions,[{no:1,type:'choice',q:'哪个更合理',options:questions[0].options,...(includeQuotes?{quote:'原文'}:{})}]);
    }));
    assert.equal(draft.items[0].answer,'B');
  }
  await assert.rejects(assist({},spec,produce({items:[{no:1,answer:'E',reason:'不能匹配'}]})),/试做选项/);
  await assert.rejects(assist({},spec,produce({items:[]})),/不完整/);
});

test('whole-source audit is opt-in, catches faulty premises and requires a basis for every verdict',async()=>{
  const spec={kind:'question-check',source:'仅能调整最低的一组',questions:[
    {type:'judge',q:'甲组最低，能否调整？',answer:'对',explanation:'解题细节'}
  ]};
  const plain={no:1,answer:'对',reason:'按题面可调整'};
  await assist({},spec,produce({items:[plain]},obj=>assert.ok(!Object.hasOwn(obj,'material'))));
  const active={...spec,compareSource:true};
  const audited=await assist({},active,produce({items:[{...plain,alignment:'冲突',basis:'乙组才是最低'}]},obj=>{
    assert.equal(obj.material,spec.source);
    assert.deepEqual(obj.questions,[{no:1,type:'judge',q:spec.questions[0].q}]);
  }));
  assert.equal(audited.draft.items[0].answer,'对');
  assert.match(audited.draft.items[0].issue,/材料冲突/);
  await assert.rejects(assist({},active,produce({items:[plain]})),/原材料核查依据/);
  await assert.rejects(assist({},{...active,source:' '},produce({})),/课程素材/);
});

test('verify arithmetic, direct evidence and new quantities without writing a grade',async()=>{
  const key='模拟|0000||HW1';
  const content='接收人在验收页确认，未完成归档。';
  const sub={text:content,taskSnapshot:{title:'验收',rubric:[{t:'处理',pts:5,desc:'验收3分、归档2分'}]}};
  const state={config:{},submissions:{[key]:sub}};
  const spec={kind:'homework-grade',key,revision:submissionVersion(state,key)};
  const example={no:1,score:5,evidence:'“接收人在验收页确认”',reason:'补做归档。',feedback:'建议改为每组40人。',
    parts:[{name:'验收确认',max:3,earned:3},{name:'归档',max:2,earned:0}],uncertainty:'无'};
  const {draft}=await assist(state,spec,produce(example));
  const item=draft.items[0];
  assert.equal(draft.total,3);
  assert.equal(item.reported,5);
  assert(item.needsReview&&item.evidence==='接收人在验收页确认');
  assert.match(draft.feedbackWarning,/40人/);
  assert.match(item.uncertainty,/重算/);
  assert.equal(sub.score,undefined);
  const check=await assist(state,{...spec,excerpt:'只发送这一句'},produce({...example,score:3}));
  assert.equal(check.draft.items[0].evidence,'');
  assert.match(check.draft.items[0].uncertainty,/未匹配/);
  const conflict=await assist(state,spec,produce({...example,score:0,parts:[{name:'接收人在验收页确认',max:5,earned:0}]}));
  assert.match(conflict.draft.items[0].uncertainty,/未得分要点/);
  const mixed=await assist(state,spec,produce({...example,score:3,reason:'注明了缺口，但退回角色写成了原负责人。'}));
  assert.equal(mixed.draft.total,3);
  assert.match(mixed.draft.items[0].uncertainty,/独立计分/);
  const disputed=await assist(state,spec,produce({...example,score:3,reason:'识别正确，也未写明在线验收确认。'}));
  assert.equal(disputed.draft.total,3);
  assert.match(disputed.draft.items[0].uncertainty,/验收确认.*明细给了分/);
  const correct=await assist(state,spec,produce({...example,score:3,reason:'验收确认正确，未写明归档。'}));
  assert.equal(correct.draft.items[0].needsReview,false);
  await assert.rejects(assist(state,spec,produce({...example,no:2})),/缺少依据/);
  await assert.rejects(assist(state,spec,produce({...example,score:10})),/超出分值/);
});

test('keep joint requirements together and honour only complete, unambiguous weights',()=>{
  const combined='指标甲、指标乙、合并值、判断且选对组各1分，共4分。说明两组存在混杂2分。';
  const check=rubricParts(combined,6);
  assert.deepEqual(check.map(p=>p.name),['指标甲','指标乙','合并值','判断且选对组','说明两组存在混杂']);
  assert.deepEqual(check.map(p=>p.max),[1,1,1,1,2]);
  assert.equal(rubricParts('得分点：①按时提交，4 分；②通知的截止时间为 10:20，4 分。合计 8 分。',8)[1].max,4);
  assert.equal(rubricParts('写明甲组（0.5分）、说明乙组（1.5分）。',2)[0].max,0.5);
  for(const ambiguous of ['甲、乙各1分，共3分。丙3分。','甲3分；甲3分','综合酌情3分；乙3分',
    '每项3分；乙3分','甲3分；乙3分。合计 7 分。','甲3分。乙2分。','甲3分；乙3分。必须给出过程。','甲3分、乙3分']){
    assert.equal(rubricParts(ambiguous,6),undefined,ambiguous);
  }
});

test('the server checks model point IDs and instructor weights, including equal-total swaps',async()=>{
  const key='模拟|0000||HW1';
  const desc='指标甲、指标乙、合并值、判断且选对组各1分，共4分。说明两组存在混杂2分。';
  const sub={text:'甲乙总计，未达标选乙。两组存在混杂。',taskSnapshot:{title:'分项',rubric:[{t:'方法',pts:6,desc}]}};
  const state={config:{},submissions:{[key]:sub}};
  const spec={kind:'homework-grade',key,revision:submissionVersion(state,key)};
  const parts=rubricParts(desc,6).map(p=>({name:p.id,max:p.max,earned:p.max}));
  const reply={no:1,score:6,reason:'依据充分。',evidence:'未达标选乙',parts};
  const grade=async ps=>(await assist(state,spec,produce({...reply,parts:ps},b=>{
    assert.equal(b.criteria[0].fixedParts[3].name,'判断且选对组');
  }))).draft.items[0];
  const ok=await grade([...parts].reverse());
  assert.equal(ok.parts[3].name,'判断且选对组');
  const named=parts.map((p,i)=>({...p,name:rubricParts(desc,6)[i].name}));
  assert.deepEqual((await grade(named)).parts,ok.parts);
  const renamed=await grade(named.map((p,i)=>i===3?{...p,name:'选对组'}:p));
  assert(renamed.needsReview&&!renamed.parts.length);
  assert.equal(rubricParts('P2（2分）；复盘（4分）',6),undefined);
  assert.equal(ok.needsReview,false);
  const split=await grade([...parts,{name:'P6',max:1,earned:1}]);
  assert(split.needsReview&&!split.parts.length);
  assert.match(split.uncertainty,/合计 7 分.*量表为 6 分/);
  const swap=await grade(parts.map((p,i)=>i===4?{...p,max:1,earned:1}:i===3?{...p,max:2,earned:2}:p));
  assert.match(swap.uncertainty,/判断且选对组.*应为 1 分/);
  assert.match((await grade(parts.slice(1))).uncertainty,/指标甲.*缺少对应编号/);
  assert.match((await grade([])).uncertainty,/未提供完整/);
  assert.equal(sub.score,undefined);
});

test('one closing comment must not erase allocated points; cue unsupported combined totals and swapped actors',async()=>{
  const rule='结果（2分）；步骤（2分）；单位（1分）；差值（1分）。分子分母与口径可核对。';
  assert.deepEqual(rubricParts(rule,6).map(p=>p.max),[2,2,1,1]);
  const key='练习||HW1',content='缺材料，负责人退回，09:55 上报。';
  async function check(desc,reason){
    const st={submissions:{[key]:{text:content,taskSnapshot:{rubric:[{t:'操作',desc,pts:6}]}}}};
    const spec={kind:'homework-grade',key,revision:submissionVersion(st,key)};
    const reply={no:1,score:2,evidence:content,reason,parts:[{name:'综合判断',earned:2,max:6}]};
    return (await assist(st,spec,produce(reply))).draft.items[0];
  }
  assert.match((await check(rule,'部分正确')).uncertainty,/应有 4 个/);
  assert.match((await check(rule+'必须写明具体步骤。','部分正确')).uncertainty,/多处分值/);
  for(const reason of ['指出了缺材料，但把退回写成原负责人，未让接收人退回。','通知主体写反。','责任人混淆。']){
    assert.match((await check('依流程判断',reason)).uncertainty,/独立计分/);
  }
  assert.equal((await check('依流程判断','9:55 已上报，顺序正确。可把“传”写成“上传”。')).needsReview,false);
});

test('ask for point-level review when free-form rubric sections collapse into subtotals',async()=>{
  const key='模拟||HW1',answer='补齐源文件。';
  const parts=[{name:'缺口识别',max:6,earned:3},{name:'后续处理',max:4,earned:0}];
  async function grade(desc,rows=parts){
    const st={submissions:{[key]:{text:answer,taskSnapshot:{rubric:[{t:'交接',desc,pts:rows.reduce((n,p)=>n+p.max,0)}]}}}};
    const spec={kind:'homework-grade',key,revision:submissionVersion(st,key)};
    const payload={no:1,score:rows.reduce((n,p)=>n+p.earned,0),parts:rows,reason:'已提出补齐材料。',evidence:answer};
    return (await assist(st,spec,produce(payload))).draft.items[0];
  }
  const rule='缺口识别（6 分）指出缺少源文件 3 分，指出未确认 3 分。后续处理（4分）说明补交与验收的先后顺序。';
  assert.equal(rubricParts(rule,10),undefined);
  for(const value of [3,0]){
    const item=await grade(rule,parts.map((p,i)=>({...p,earned:i?0:value})));
    assert.equal(item.score,value);
    assert.equal(item.parts.length,2);
    assert(item.needsReview);
    assert.match(item.uncertainty,/缺口识别.*小计/);
  }
  const exact=await grade(rule,[{name:'缺少源文件',max:3,earned:3},{name:'未确认',max:3,earned:0},parts[1]]);
  assert.equal(exact.needsReview,false);
  for(const suffix of ['须在3分钟内完成并给出3分钟的依据。','两项同时满足给6分。','准确3分或基本符合3分，最多按一个档次计分。','核对时间09:03分，手续完整3分。']){
    assert.equal((await grade('缺口识别(6分)'+suffix+' 后续处理(4分)按顺序交接。')).needsReview,false,suffix);
  }
  for(const sep of ['；',';','\n','\r\n','。']){
    const next=sep+'后续处理（4分）说明补交与验收的先后顺序。';
    const nested='缺口识别（6分）指出缺少源文件3分，指出未确认3分'+next;
    assert.match((await grade(nested)).uncertainty,/缺口识别.*小计/);
    const split='缺口识别（6.0分）指出缺少源文件（3分）'+sep+'指出未确认（3分）'+next;
    assert.match((await grade(split,[...parts].reverse())).uncertainty,/缺口识别.*小计/);
    const partial='缺口识别（6分）只写明一条标准2分'+next;
    assert.equal((await grade(partial)).needsReview,false,partial);
    const renamed=[parts[0],{...parts[1],name:'后续步骤'}];
    assert.match((await grade(nested,renamed)).uncertainty,/缺口识别.*小计/);
    assert.equal((await grade(partial,renamed)).needsReview,false,partial);
    const colon='缺口识别（6分）缺少源文件：3分'+sep+'未确认:3分'+next;
    assert.match((await grade(colon,renamed)).uncertainty,/缺口识别.*小计/);
    assert.match((await grade(split,renamed)).uncertainty,/缺口识别.*小计/);
    const paragraph=next.replace('说明','\n说明');
    assert.match((await grade(nested.replace(next,paragraph),renamed)).uncertainty,/缺口识别.*小计/);
    assert.equal((await grade(partial.replace(next,paragraph),renamed)).needsReview,false);
    const equal='缺口识别（6分）指出缺少源文件（2分）'+sep+'指出未确认（4分）'+paragraph;
    assert.match((await grade(equal,renamed)).uncertainty,/缺口识别.*小计/);
  }
  // Text after a weight may explain a sub-mark. It does not start a
  // section. Also check a repeated weight shared with the next heading.
  for(const sep of ['；','\n','。','，']){
    for(const follow of ['后续处理','后续步骤']){
      const rows=[{...parts[1],name:follow},parts[0]];
      const next=sep+'后续处理（4分）说明补交与验收的先后顺序。';
      for(const weights of [[3,3],[2,4],[4,2],[2.5,3.5]]){
        const [a,b]=weights;
        const detail='缺口识别（6分）指出缺少源文件（'+a+'分）需明确文件名'+sep+
          '指出未确认（'+b+'分）需明确对象';
        const item=await grade(detail+next,rows);
        assert.match(item.uncertainty,/缺口识别.*小计/,detail);
        assert.equal(item.score,3);
        assert.deepEqual(item.parts,rows);
      }
      for(const text of ['缺口识别（6分）指出缺少源文件（2分）需明确文件名',
        '缺口识别（6分）指出缺少源文件（2分）需明确文件名，指出未确认（3分）需明确对象',
        '缺口识别（6分）指出缺少源文件（3分）或指出未确认（3分）任选一项']){
        assert.equal((await grade(text+next,rows)).needsReview,false,text);
      }
    }
  }
  const partiallySplit=[parts[0],{name:'按期补交',max:2,earned:0},{name:'按序验收',max:2,earned:0}];
  for(const ending of ['。后续处理（4分）按期补交2分、按序验收2分。','；后续处理（4分）按期补交：2分、按序验收：2分。','；后续处理（4分）按期补交（2分），按序验收（2分）。']){
    for(const weight of ['（4分）','：4分','4分']){
      const next=ending.replace('（4分）',weight);
      const result=await grade('缺口识别（6分）指出缺少源文件（3分）需明确文件名；指出未确认（3分）需明确对象'+next,partiallySplit);
      assert.match(result.uncertainty,/缺口识别.*小计/);
      const partial=await grade('缺口识别（6分）指出缺少源文件（2分）需明确文件名'+next,partiallySplit);
      assert.equal(partial.needsReview,false,next);
    }
  }
  // A model may reorder or paraphrase the next section's children. That
  // cannot hide the previous subtotal, even when a child shares its weight.
  const heading='缺口识别（6分）',split='后续处理（4分）按期补交（2分），按序验收（2分）。';
  for(const first of ['按期补交','按时补交']){
    for(const second of ['按序验收','依次验收']){
      const rows=[parts[0],{name:first,max:2,earned:0},{name:second,max:2,earned:0}];
      for(const detail of ['指出缺少源文件（3分）；指出未确认（3分）。',
        '指出缺少源文件（2分）需说明类型；指出未确认（4分）需说明位置。']){
        for(const [desc,order] of [[heading+detail+split,rows],[split+heading+detail,[...rows].reverse()]]){
          const item=await grade(desc,order);
          assert.match(item.uncertainty,/缺口识别.*小计/,desc+' '+first+' '+second);
          assert.equal(item.score,3);
          assert.deepEqual(item.parts,order);
        }
      }
      for(const prefix of ['只写明一项（2分）。','只写一项（2分）再补充（3分）。','操作示例2分或补交原因4分。']){
        assert.equal((await grade(heading+prefix+split,rows)).needsReview,false,prefix);
      }
      const exact=[{name:'指出缺少源文件',max:3,earned:3},{name:'指出未确认',max:3,earned:0},...rows.slice(1)];
      assert.equal((await grade(heading+'指出缺少源文件3分；指出未确认3分。'+split,exact)).needsReview,false);
    }
  }
  const equalChildren=[{name:'缺口识别',max:8,earned:3},{name:'及时补交',max:2,earned:0},{name:'依次验收',max:2,earned:0}];
  const three='缺口识别（8分）文件（4分）缺页（2分）缺签名（2分）。';
  for(const desc of [three+split,split+three]){
    const item=await grade(desc,equalChildren);
    assert.match(item.uncertainty,/缺口识别.*小计/);
    assert.equal(item.score,3);
    assert.deepEqual(item.parts,equalChildren);
  }
  const archive='记录归档（4分）保存材料2分，登记结果2分。';
  const follow='后续处理（6分）按期补交2分，按序验收4分。';
  const several=[
    {name:'依次验收',max:4,earned:0},{name:'留存材料',max:2,earned:0},
    {name:'按期补交',max:2,earned:0},equalChildren[0],{name:'记录结果',max:2,earned:0}
  ];
  for(const desc of [three+follow+archive,follow+three+archive,archive+follow+three]){
    for(const order of [several,[...several].reverse()]){
      const item=await grade(desc,order);
      assert.match(item.uncertainty,/缺口识别.*小计/,desc);
      assert.equal(item.score,3);
      assert.deepEqual(item.parts,order);
    }
  }
  // The first child's weight equals the sum of its siblings. It is still
  // one of three separate model rows and must not trigger a review.
  const atomic=[{name:'文件',max:4,earned:3},{name:'遗漏页',max:2,earned:0},
    {name:'签字',max:2,earned:0},...several.filter(r=>r!==equalChildren[0])];
  assert.equal((await grade(three+follow+archive,atomic)).needsReview,false);
  const partialThree='缺口识别（8分）文件（4分）。';
  assert.equal((await grade(partialThree+archive+follow,several)).needsReview,false);
  const simple='缺口识别（6分）缺源文件3分，未确认3分。';
  for(const rule of ['满分：10分。'+simple+'后续处理4分。',simple+'请结合情境给出后续处理意见。',simple+'后续处理4分。合计10分。']){
    assert.match((await grade(rule)).uncertainty,/缺口识别.*小计/,rule);
  }
  // A question's overall mark is not a model row. Its placement or
  // notation must not hide a later subtotal or turn a partial into one.
  for(const total of ['本题（10分）。','满分（10分）。','资料交接 (10 分)\n','【共１０分】','合计：（10.0分）。']){
    const rest='后续处理（4分）按期补交。';
    for(const desc of [total+simple+rest,simple+rest+total,simple+total+rest]){
      assert.match((await grade(desc)).uncertainty,/缺口识别.*小计/,desc);
    }
    assert.equal((await grade(total+'缺口识别（6分）文件3分。'+rest)).needsReview,false,total);
  }
  const unassigned='后续处理4分，按时补交并确保验收。';
  const splitSteps=[parts[0],{name:'按时补交',max:2,earned:0},{name:'确保验收',max:2,earned:0}];
  for(const desc of [unassigned+simple,simple+unassigned]){
    const item=await grade(desc,splitSteps);
    assert.match(item.uncertainty,/缺口识别.*小计/,desc);
    assert.deepEqual(item.parts,splitSteps);
    assert.equal(item.score,3);
  }
  assert.equal((await grade(unassigned+'缺口识别6分，说明缺失3分。',splitSteps)).needsReview,false);
  const priced='缺口识别6分，缺少文件2分，未签收4分。';
  const exactSteps=[parts[0],{name:'按期补交',max:2,earned:0},{name:'确保验收',max:2,earned:0}];
  const general='补交（4分）按期补交并确保验收。';
  for(const prefix of ['', '本题（10分）。']){
    for(const order of [exactSteps,[...exactSteps].reverse()]){
      assert.match((await grade(prefix+priced+general,order)).uncertainty,/缺口识别.*小计/);
      assert.equal((await grade(prefix+'缺口识别6分，缺少文件2分。'+general,order)).needsReview,false);
    }
  }
  const repeatedHeader='缺口识别（6分）。具体要求：缺口识别（6分）指出缺少源文件3分，指出未确认3分。后续处理（4分）说明先后顺序。';
  const later='后续处理（6分）按期补交3分、按序验收3分。记录归档（3分）保存材料1分。';
  const loose=[{name:'缺口识别',max:9,earned:3},{name:'及时补交',max:3,earned:0},
    {name:'依次验收',max:3,earned:0},{name:'保存材料',max:1,earned:0},{name:'登记情况',max:2,earned:0}];
  for(const order of [parts,[...parts].reverse()]){
    assert.match((await grade(repeatedHeader,order)).uncertainty,/缺口识别.*小计/);
  }
  for(const order of [loose,[...loose].reverse()]){
    const whole=await grade('缺口识别（9分）说明缺失问题。'+later,order);
    assert.equal(whole.needsReview,false);
    assert.equal(whole.score,3);
    assert.deepEqual(whole.parts,order);
    assert.match((await grade('缺口识别（9分）指出缺失6分，解释后果3分。'+later,order)).uncertainty,/缺口识别.*小计/);
  }
  const splitRemainder=[...loose.slice(0,-1),{name:'登记情况',max:1,earned:0},{name:'签发记录',max:1,earned:0}];
  const quote='缺口识别（9分）。后续处理（6分）。具体要求：缺口识别（9分）指出缺失6分，解释后果3分。';
  assert.match((await grade(quote+later,splitRemainder)).uncertainty,/缺口识别.*小计/);
  assert.equal((await grade('缺口识别（9分）说明缺失问题。'+later,splitRemainder)).needsReview,false);
  const deduct='缺口识别（6分）漏写源文件扣3分，漏写确认扣3分。后续处理4分。';
  assert.equal((await grade(deduct)).needsReview,false);
  const incomplete='缺口识别（6分）缺少源文件（2分）需说明文件名。';
  for(const sep of ['。','；','\n','，','']){
    const title='后续处理（4分）'+sep+'按期补交（2分），按序验收（2分）。';
    for(const rows of [partiallySplit,[...partiallySplit].reverse()]){
      assert.equal((await grade(incomplete+title,rows)).needsReview,false,title);
      assert.match((await grade(simple+title,rows)).uncertainty,/缺口识别.*小计/,title);
    }
  }
  const repeated='缺口识别6分，缺口识别第一项2分，缺口识别第二项4分，补交2分，归档2分，汇报8分，时间4分，地点4分。';
  const checks=[{name:'地点',max:4,earned:0},parts[0],{name:'及时补交材料',max:2,earned:0},
    {name:'归档',max:2,earned:0},{name:'何时',max:4,earned:0}];
  assert.match((await grade(repeated,checks)).uncertainty,/缺口识别.*小计/);
  // A later non-additive (or earlier unparseable) section must not
  // suppress an independent warning. Its weights cannot be inferred.
  const clear='缺口识别（6分）指出缺少源文件（3分）；指出未确认（3分）。';
  for(const group of [
    '后续处理（4分）任选一项：说明原因（4分）或提出措施（4分）。',
    '后续处理（4分）原因3分、措施3分，最多4分。',
    '后续处理（4分）先补交2分，再核对2分，另有佐证加分1分，封顶4分。',
    '后续处理（4分）自行说明要点5分，按量表手工判断。'
  ]){
    for(const desc of [clear+group,group+clear]){
      for(const order of [parts,[...parts].reverse()]){
        const item=await grade(desc,order);
        assert.match(item.uncertainty,/缺口识别.*小计/,desc);
        assert.equal(item.score,3);
        assert.deepEqual(item.parts,order);
      }
    }
    const brief='缺口识别（6分）指出缺少源文件（2分）。';
    for(const desc of [brief+group,group+brief]){
      assert.equal((await grade(desc)).needsReview,false,desc);
    }
  }

  const alternative='后续处理（4分）任选两项：说明原因2分、提出措施2分、复核2分。';
  const different=[parts[0],{...parts[1],name:'后续步骤'},
    {name:'留存凭据',max:2,earned:0},{name:'登记结果',max:2,earned:0}];
  for(const order of [different,[...different].reverse()]){
    for(const prefix of ['',alternative]){
      const suffix=(prefix?'':alternative)+archive;
      assert.match((await grade(prefix+clear+suffix,order)).uncertainty,/缺口识别.*小计/);
      assert.equal((await grade(prefix+'缺口识别6分，按实复核。'+suffix,order)).needsReview,false);
    }
  }
  const cap='后续处理（4分）说明原因4分、提出措施4分，封顶4分。';
  assert.equal((await grade('缺口识别6分，文件2分。'+cap,different.slice(0,2))).needsReview,false);  const reordered='后续处理4分，必须按顺序处理。缺口识别6分，指出缺少源文件2分，指出未确认4分。';
  const renamed=[{...parts[1],name:'补交和验收'},parts[0]];
  assert.match((await grade(reordered,renamed)).uncertainty,/缺口识别.*小计/);
  const decimals=await grade('后续处理（4分）联合判断。缺口识别 ( 6分 ) 检查0.5分；核对文件5.5分。');
  assert.match(decimals.uncertainty,/缺口识别.*小计/);
});

test('recognise equal independent weights and flag omitted time credit without changing a score',async()=>{
  const key='演练||HW1',desc='通知班组、最晚通知09:15、切换完成10:20，每点独立2分。';
  const fixed=rubricParts(desc,6);
  assert.deepEqual(fixed.map(x=>x.max),[2,2,2]);
  assert.equal(rubricParts(desc,5),undefined);
  const compare=async answer=>{
    const st={submissions:{[key]:{text:answer,taskSnapshot:{rubric:[{t:'时限',pts:6,desc}]}}}};
    const spec={kind:'homework-grade',key,revision:submissionVersion(st,key)};
    const reply={no:1,score:2,evidence:answer,reason:'只答对对象。',
      parts:fixed.map((x,i)=>({name:x.id,max:x.max,earned:i?0:2}))};
    return (await assist(st,spec,produce(reply))).draft.items[0];
  };
  const marked=await compare('9：15前通知班组。');
  assert.equal(marked.score,2);
  assert.match(marked.uncertainty,/最晚通知09:15.*边界/);
  assert.equal((await compare('9:25前通知班组。')).needsReview,false);
});
