"""The same draft, saved plan and published paper across independent pages."""
from scenario import Room, A, asset, read, check, expect


def consistent_plan(browser, teacher, base):
    r = Room(teacher)
    r.bank()
    p = r.pg('/ops?room={room}#quiz/plan')
    p.set_input_files('#paperTpl', asset('paper'))
    expect(p.locator('#planCount')).to_have_text('8')
    expect(p.locator('#planPoints')).to_have_text('40')
    with p.expect_download():
        p.click('#savePaperTpl')
    assert 'next' not in r.state('remote')['quiz']
    p.click('#saveRoomPlan')
    expect(p.locator('#quizPublish')).to_be_enabled()
    saved = r.state('remote')['quiz']['next']
    assert saved['mode']=='seq' and saved['points']==40 and saved['count']==8
    m = r.pg('/remote?room={room}#action', mobile=True)
    m.click('[data-pad=action]')
    expect(m.locator('#quizStat')).to_contain_text('8 道 · 40 分')
    expect(m.locator('#planStamp')).to_contain_text(saved['by'])
    other = r.pg('/ops?room={room}#quiz/plan')
    expect(other.locator('#planPoints')).to_have_text('40')
    expect(other.locator('#quizMode')).to_have_value('seq')
    expect(other.locator('#roomPlanText')).to_contain_text(saved['by'])
    other.fill('#qs-short','13')
    r.bank({'choice':[dict(q='选择不同项',options=['甲','乙'],answer='B')]})
    r.admin('quiz',{'action':'startPreset','revision':saved['revision']},409)
    expect(m.locator('#quizStart')).to_be_disabled()
    expect(other.locator('#roomPlanText')).to_contain_text('先载入')
    expect(other.locator('#saveRoomPlan')).to_be_disabled()
    expect(p.locator('#roomPlanText')).to_contain_text('题库有变化')
    p.click('#saveRoomPlan')
    p.click('[data-proceed]')
    expect(p.locator('#quizPublish')).to_be_enabled()
    m.click('#quizStart')
    expect(m.locator('dialog[open]')).to_contain_text('8 道 · 满分 40 分')
    m.click('dialog[open] [data-ok]')
    expect(m.locator('#quizStart')).to_be_disabled()
    r.join(A)
    q = r.own()['quiz']
    assert len(q['questions'])==8 and q['total']==40 and r.state()['quiz']['paper']['mode']=='seq'
    r.submit()
    assert r.csv('quiz-export')[1][5]=='40'
    for tab in (other,p,m):
        tab.close()


def blank_class(browser, teacher, base):
    r=Room(teacher)
    p=r.pg('/ops?room={room}#tasks')
    expect(p.locator('#hwTaskAdd')).to_be_enabled()
    expect(p.locator('#hwCountHint')).to_contain_text('0 / 6')
    expect(p.locator('#hwOpenBtn')).to_be_disabled()
    assert r.get('screen')['hwCount']==0
    p.click('#hwTaskAdd')
    p.fill('[data-hw-title]','摄影练习')
    p.click('#hwTaskSave')
    expect(p.locator('#hwMessage')).to_contain_text('已保存 1 份作业')
    expect(p.locator('#hwOpenBtn')).to_be_enabled()
    p.click('#hwOpenBtn')
    expect(p.locator('#hwLabel')).to_contain_text('提交中')
    r.join(A)
    assert len(r.own()['tasks'])==r.get('screen')['hwCount']==1
    other=Room(teacher,code=r.post('rooms/create',{'sample':True})['code'])
    assert [x['id'] for x in other.get('admin/tasks')['tasks']]==['T'+str(i) for i in range(1,7)]
    p.close()


if __name__=='__main__':
    check(consistent_plan, blank_class)
