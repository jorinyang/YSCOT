"""The spreadsheet, local draft, edited bank and marking engine use one policy."""
from scenario import A,B,C,Room,sk,check,expect
import json

SHEET = r"""async()=>{
  await ensureXLSX();
  const wb=XLSX.read(await (await fetch('/assets/yscot-quiz.xlsx')).arrayBuffer(),{type:'array'});
  XLSX.utils.sheet_add_aoa(wb.Sheets['填空题'],[
    ['1.5 小时等于多少分钟？','90','换算','数字','分钟','0.1'],
    ['15 小时等于多少分钟？','900','换算','数字','分钟','0.1'],
    ['负责人也称作什么？','责任人','判断职务','严格','','','主责人\n执行人'],
    ['15 小时等于多少分钟？','900','换算','数字','分钟','0.1']
  ],{origin:'A2'});
  XLSX.utils.sheet_add_aoa(wb.Sheets['选择题'],[
    ['哪个更大？','12','14','','','B','比较大小','0006','数值比较','讲义第 2 页','12 小于 14'],
    ['哪个更大？','13','11','','','A']
  ],{origin:'A2'});
  const legacy=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(legacy,XLSX.utils.aoa_to_sheet([['题目','答案','解析'],['编号','0045','保留前导零']]),'填空题');
  const file=new File([XLSX.write(wb,{type:'array',bookType:'xlsx'})],'导入验证.xlsx');
  const dt=new DataTransfer();dt.items.add(file);
  const inp=document.querySelector('#quizFile');
  inp.files=dt.files;inp.dispatchEvent(new Event('change'));
  return YSBank.fromSheet(legacy).list[0];
}"""

def import_rules(browser,teacher,base):
    r=Room(teacher)
    p=r.pg('/ops?room={room}#quiz/bank')
    p.wait_for_selector('#quizManual')
    assert p.evaluate(SHEET)['answer']=='0045'
    expect(p.locator('#examPreviewTitle')).to_contain_text('6 道 · 2 道需处理')
    expect(p.locator('.question-contrast')).to_have_count(2)
    p.click('#examDedupe')
    p.click('[data-proceed]')
    expect(p.locator('#examPreviewTitle')).to_contain_text('5 道 · 1 道需处理')
    p.click('[data-variant]')
    expect(p.locator('#examPreviewTitle')).to_contain_text('5 道 · 0 道需处理')
    p.click('[data-draft-edit="2"]')
    expect(p.locator('[data-blank-mode]')).to_have_value('number')
    expect(p.locator('[data-unit]')).to_have_value('分钟')
    p.fill('[data-tolerance]', '-1')
    p.click('[data-apply]')
    expect(p.locator('dialog[open]')).to_contain_text('非负数字')
    p.fill('[data-tolerance]','0.1')
    p.click('[data-apply]')
    p.click('#quizCommit')
    expect(p.locator('#savedBankTitle')).to_contain_text('5 道')
    with p.expect_download() as dl:
        p.click('#exportBank')
    path=dl.value.path()
    data=json.loads(path.read_text('utf-8-sig'))
    assert data['choice'][0]['sourceId']=='0006'
    assert data['choice'][0]['topic']=='数值比较'
    assert data['choice'][0]['citation']=='讲义第 2 页'
    assert data['choice'][0]['quote']=='12 小于 14'
    assert data['blank'][0]['source'].endswith('第 2 行')
    assert data['blank'][2]['rule']['accepted']==['主责人','执行人']
    assert data['blank'][1]['q'].startswith('15 ')
    assert len({q['sourceId'] for q in data['blank']})==3
    r2=Room(teacher)
    p.goto('/ops?room='+r2.code+'#quiz/bank')
    p.wait_for_selector('#quizManual')
    p.set_input_files('#quizFile',dict(name='题库.json',mimeType='application/json',buffer=path.read_bytes()))
    expect(p.locator('#examPreviewTitle')).to_contain_text('1 道需处理')
    p.click('[data-variant]')
    p.click('#quizCommit')
    expect(p.locator('#savedBankTitle')).to_contain_text('5 道')
    saved=r2.get('admin/quizbank')['bank']
    for x,y in zip(data['blank'],saved['blank']):
        for k in ('q','rule','answer','source','sourceId'):
            assert x[k]==y[k]
    with p.expect_download() as excel:
        p.click('#excelBank')
    r3=Room(teacher)
    p.goto('/ops?room='+r3.code+'#quiz/bank')
    p.wait_for_selector('#quizManual')
    p.set_input_files('#quizFile',dict(name='复用题库.xlsx',mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer=excel.value.path().read_bytes()))
    expect(p.locator('#examPreviewTitle')).to_contain_text('1 道需处理')
    p.click('[data-variant]')
    p.click('#quizCommit')
    expect(p.locator('#savedBankTitle')).to_contain_text('5 道')
    saved_excel=r3.get('admin/quizbank')['bank']
    for t in ('blank','choice'):
        for x,y in zip(data[t],saved_excel[t]):
            for k in ('q','rule','answer','source','sourceId','citation','quote','topic','options','explanation'):
                assert x.get(k)==y.get(k),(k,x.get(k),y.get(k))
    r.join(A,B)
    r.publish({'mode':'seq','counts':{'blank':3},'scores':{'blank':5}})
    q=r.own()['quiz']
    assert '主责人' not in str(q) and 'accepted' not in str(q)
    for who,answers in [(A,['90','900','责任人']),(B,['９０．１分钟','９００','执行人'])]:
        ans={x['id']:v for x,v in zip(q['questions'],answers)}
        r.post('quiz/submit',dict(who,paperId=q['id'],answers=ans))
        assert r.own(who)['quiz']['myScore']==15
    p.close()


def correction(browser,teacher,base):
    r=Room(teacher)
    r.join(A,B,C)
    r.bank({'blank':[{'q':'指定编码','answer':'45'}]})
    r.publish({'mode':'seq','counts':{'blank':1},'scores':{'blank':5}})
    q=r.own()['quiz']
    key=q['questions'][0]['id']
    for who in [A,B,C]:
        r.post('quiz/submit',dict(who,paperId=q['id'],answers={key:'４５'}))
    adjust={'paperId':q['id'],'itemId':key,'answer':'４５','score':5}
    r.admin('quiz/adjust',dict(adjust,preview=True),409)
    r.close()
    first=r.admin('quiz/adjust',dict(adjust,preview=True))
    assert first['affected']==3 and r.own()['quiz']['myScore']==0
    old=r.admin('quiz/student',dict(key=sk(C)))
    r.admin('quiz/review',dict(key=sk(C),revision=old['revision'],reason='部分给分',items=[dict(id=key,score=2,feedback='手工修正')]))
    r.admin('quiz/adjust',dict(adjust,revision=first['revision'],reason='核对全角数字'),409)
    assert r.own()['quiz']['myScore']==0
    p=r.pg('/ops?room={room}#quiz/review')
    p.locator('[data-quiz-detail="'+sk(A)+'"]').click()
    p.click('[data-compare-blank]')
    p.click('[data-check]')
    expect(p.locator('[data-effects]')).to_contain_text('将调整 2 人 · 保留人工评分 1 人')
    p.fill('[data-batch-note]','题干未限定半角输入')
    p.click('[data-batch]')
    expect(p.locator('[data-effects]')).to_have_count(0)
    assert [r.own(s)['quiz']['myScore'] for s in [A,B,C]]==[5,5,2]
    assert r.admin('quiz/student',dict(key=sk(A)))['items'][0]['userAnswer']=='４５'
    log=[e for e in r.get('admin/reviews.json')['events'] if e.get('batch')]
    assert len(log)==2 and len({e['batch'] for e in log})==1
    assert all(e['by']['name'] and e['affected']==2 and e['before']['points']==0 and e['after']['points']==5 for e in log)
    assert '４５' not in str(log)
    p.close()

if __name__=='__main__':
    check(import_rules,correction)
