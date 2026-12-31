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


def live_receipt(browser, teacher, base):
    """A fast release or a new round can land while the submission toast is visible."""
    r = Room(teacher)
    r.bank({'judge': [dict(q='课堂练习', answer='对')]})
    cfg = dict(mode='seq', counts=dict(judge=1), scores=dict(judge=5), results='manual')
    r.publish(cfg)
    s = r.learner(browser, base)
    toast = s.locator('#hwToast.show')

    def submit(answer):
        s.locator('.q-opt input[value="' + answer + '"]').check()
        s.click('#quizSubmit')
        s.click('[data-ok]')
        expect(s.locator('.exam-receipt')).to_contain_text('待公布')
        expect(toast).to_contain_text('待统一公布')
        # Keep the short-lived notice visible through the teacher actions even on slow CI.
        s.evaluate('clearTimeout(hwToastTimer)')
        assert r.own()['quiz']['myScore'] is None
        r.close()

    submit('错')
    r.admin('quiz', dict(action='release', paperId=r.own()['quiz']['id']))
    s.evaluate('refresh()')
    expect(s.locator('.exam-receipt')).to_contain_text('0 / 5')
    assert '0 / 5' in toast.inner_text()
    assert '待统一公布' not in toast.inner_text()

    r.publish(cfg)
    s.evaluate('refresh()')
    expect(toast).to_have_count(0)
    submit('对')
    s.evaluate("showHwToast('投票成功，结果将在大屏公布')")
    r.admin('quiz', dict(action='release', paperId=r.own()['quiz']['id']))
    s.evaluate('refresh()')
    expect(s.locator('.exam-receipt')).to_contain_text('5 / 5')
    expect(toast).to_have_text('投票成功，结果将在大屏公布')
    s.context.close()


def delayed_receipt(browser, teacher, base):
    """Deliver a real submission response after the next paper has already opened."""
    r = Room(teacher)
    r.bank({'judge': [dict(q='课堂练习', answer='对')]})
    cfg = dict(mode='seq', counts=dict(judge=1), scores=dict(judge=5))
    r.publish(cfg)
    s = r.learner(browser, base)
    s.locator('.q-opt input[value="对"]').check()
    s.evaluate("""() => {
        const send = window.fetch;
        window.fetch = async (...args) => {
            const res = await send(...args);
            if (res.url.includes('/api/quiz/submit')) {
                await new Promise(resolve => { window.deliverSubmission = resolve });
            }
            return res;
        };
    }""")
    s.click('#quizSubmit')
    s.click('[data-ok]')
    s.wait_for_function("typeof deliverSubmission === 'function'")
    assert r.own()['quiz']['myScore'] == 5
    r.close()
    r.publish(cfg)
    s.evaluate('refresh()')
    expect(s.locator('.q-opt input:checked')).to_have_count(0)
    # An in-flight confirmation can still be modal. Set the next draft via its input event.
    s.locator('.q-opt input[value="错"]').evaluate("""el => {
        el.checked = true;
        el.dispatchEvent(new Event('change', {bubbles:true}));
    }""")
    expect(s.locator('#quizProgress')).to_contain_text('1 / 1')
    s.evaluate('deliverSubmission()')
    expect(s.locator('#quizSubmit')).to_be_enabled()
    expect(s.locator('#hwToast.show')).to_have_count(0)
    s.reload()
    expect(s.locator('.q-opt input[value="错"]')).to_be_checked()
    s.context.close()


def fresh_inputs(browser, teacher, base):
    """The next round may reuse every question even though the draft belongs to the old one."""
    r = Room(teacher)
    r.bank()
    r.publish()
    s = r.learner(browser, base)
    old = r.own()['quiz']
    s.locator('.q-opt input[value="A"]').first.check()
    s.locator('.q-opt input[value="对"]').first.check()
    s.locator('[data-blank]').first.fill('上一轮填空')
    s.locator('[data-short]').first.fill('上一轮简答')
    expect(s.locator('#quizProgress')).to_contain_text('4 / 8')
    r.close()
    r.publish()
    new = r.own()['quiz']
    assert new['id'] != old['id'] and new['questions'] == old['questions']
    s.evaluate('refresh()')
    expect(s.locator('#quizProgress')).to_contain_text('0 / 8')
    expect(s.locator('.q-opt input:checked')).to_have_count(0)
    for field in s.locator('[data-blank],[data-short]').all():
        expect(field).to_have_value('')
    s.reload()
    expect(s.locator('#quizProgress')).to_contain_text('0 / 8')
    expect(s.locator('.q-opt input:checked')).to_have_count(0)
    s.click('#quizSubmit')
    s.click('[data-ok]')
    expect(s.locator('.exam-receipt')).to_contain_text('0 / 40')
    assert r.own()['quiz']['myScore'] == 0
    s.context.close()


if __name__=='__main__':
    check(consistent_plan, blank_class, live_receipt, delayed_receipt, fresh_inputs)
