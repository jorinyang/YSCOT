"""Cross-role regressions for roster, distribution, voting and assignment versions."""
from scenario import Room, A, B, C, sk, check, expect


def records(browser, teacher, base):
    r = Room(teacher)
    r.join(A, B, C)
    first = r.tasks()[0]['id']
    r.admin('hw', {'open': True})
    r.work(first)
    r.bank()
    r.publish()
    r.submit()
    r.submit(B, False)
    r.admin('student', dict(action='delete', key=sk(C)), 409)
    r.close()
    p = r.pg('/ops?room={room}#students')
    row = p.locator('#studentsBox tr[data-student]').filter(has_text=A['name'])
    expect(row).to_contain_text('待阅')
    row.locator('[data-del]').click()
    expect(p.locator('.gtsc-text')).to_contain_text('1 份待阅')
    expect(p.locator('.gtsc-text')).to_contain_text('1 份作业待评')
    p.click('[data-ok]')
    p.click('#clearStudents')
    expect(p.locator('.gtsc-text')).to_contain_text('停止收件')
    p.click('[data-ok]')
    for op, body in [
        ('student', dict(action='delete', key=sk(A))), ('student', dict(action='clear')),
        ('reset', dict(scope='all')), ('quiz', dict(action='clear')), ('quiz', dict(action='resetbank'))
    ]:
        r.admin(op, body, 409)
    r.post('rooms/clear', {'code': r.code}, 409)
    assert r.state()['quiz']['answered'] == 2
    r.admin('student', {'action':'delete', 'key': sk(C)}, 409)
    r.admin('student', {'action':'delete', 'key': sk(C), 'impactRevision':r.state('cleanup',scope='student',key=sk(C))['revision']})
    d = r.admin('quiz/student', {'key': sk(A)})
    items = [{'id': x['id'], 'score': x['score'] or 0} for x in d['items']]
    grade = r.admin('quiz/review', {'key': sk(A), 'revision': d['revision'], 'items': items})
    r.admin('student', dict(action='delete', key=sk(A)), 409)
    r.grade(first)
    impact = r.get('admin/state', view='cleanup', scope='student', key=sk(A))
    assert not impact['blockers'] and impact['exams'] == impact['work'] == 1
    row.locator('[data-del]').click()
    expect(p.locator('.gtsc-text')).to_contain_text('转入历史')
    p.click('[data-ok]')
    expect(row).to_have_count(0)
    assert r.state()['quiz']['answered'] == 1
    hist = r.hist()
    assert len(hist['quizzes']) == len(hist['submissions']) == 1
    answer = r.admin('history/quiz', {'id':hist['quizzes'][0]['id']})['answers']
    assert list(answer)==[sk(A)] and answer[sk(A)]['score']==grade['score'] and answer[sk(A)]['available']
    assert r.admin('history/submission', {'id':hist['submissions'][0]['id']})['score']['total']==18
    x = r.get('admin/state', view='cleanup', scope='roster')
    r.join(C)
    r.admin('student', {'action':'clear', 'impactRevision': x['revision']}, 409)
    r.admin('student', {'action':'clear','impactRevision':r.state('cleanup',scope='roster')['revision']})
    assert not r.state()['students'] and not r.state()['hwOpen'] and len(r.hist()['quizzes']) == 2
    r.admin('reset', {'scope':'all','impactRevision':r.state('cleanup',scope='reset')['revision']})
    assert not r.state()['hwCount'] and len(r.hist()['quizzes']) == 2
    p.close()


def delivery(browser, teacher, base):
    r = Room(teacher)
    p = r.pg('/room-setup?code={room}')
    def deck(name):
        p.set_input_files('#htmlFile', dict(name=name, mimeType='text/html', buffer=b'<h1>Class</h1>'))
        expect(p.locator('#htmlList')).to_contain_text(name)
    deck('讲师底稿.html')
    p.check('#toScreen')
    deck('讲师投影.html')
    assert [f['name'] for f in r.state()['courseFiles']] == ['讲师投影.html']
    p.goto('/ops?room='+r.code+'#workshop')
    expect(p.locator('#matList')).to_contain_text('讲师投影')
    l = r.learner(browser, base)
    expect(l.locator('#matCard')).to_be_hidden()
    p.set_input_files('#matFile', dict(name='练习单.txt', mimeType='text/plain', buffer=b'Instructions'))
    row = p.locator('.mat-row').filter(has_text='练习单')
    expect(row).to_be_visible()
    row.locator('[data-matpick]').check()
    p.click('#matSend')
    expect(p.locator('.gtsc-text')).to_contain_text('完成后学员可见 1 份')
    expect(p.locator('.gtsc-text')).not_to_contain_text('投影')
    assert not r.own()['materials']
    p.click('[data-ok]')
    expect(p.locator('#matBatchMsg')).to_contain_text('可见 1 份')
    expect(l.locator('#matList')).to_contain_text('练习单')
    m = r.state('materials')['items']
    private = next(f for f in m if '底稿' in f['name'])
    url = r.path('room/file', {'name': private['id']})
    assert l.context.request.get(url).status == 404 and teacher.request.get(url).ok
    preview = r.admin('material-release', {'stored':[private['id']], 'released':True, 'preview':True})
    assert len(preview['selected']) == 1 and len(preview['final']) == 2
    p.goto('/room-setup?code='+r.code)
    deck('后加课件.html')
    r.admin('material-release', {'stored':[private['id']], 'released':True, 'revision':preview['revision']}, 409)
    assert [f['name'] for f in r.own()['materials']] == ['练习单.txt']
    p.goto('/ops?room='+r.code+'#workshop')
    row.locator('[data-matpick]').check()
    p.click('#matWithdraw')
    expect(p.locator('.gtsc-text')).to_contain_text('可见 0 份')
    p.click('[data-ok]')
    expect(p.locator('#matBatchMsg')).to_contain_text('可见 0 份')
    assert r.own()['materials']==[] and teacher.request.get(url).ok
    l.context.close()
    p.close()


def rounds(browser, teacher, base):
    r = Room(teacher)
    def start(options):
        r.admin('poll', {'question':'选一项', 'options':options})
    start(['地铁','步行'])
    l = r.learner(browser, base)
    l.click('[data-opt="1"]')
    first = r.own()['poll']['roundId']
    start(['步行','地铁'])
    second = r.own()['poll']['roundId']
    assert first != second
    r.post('vote', dict(A, choice=1, roundId=first), 409)
    r.post('vote', dict(A, choice=1), 409)
    assert not r.own()['poll']['voted']
    expect(l.locator('[data-opt="1"]')).to_contain_text('地铁')
    expect(l.locator('[data-opt="1"]')).to_have_attribute('aria-pressed','false')
    l.click('[data-opt="0"]')
    with l.expect_response('**/api/vote*') as sent:
        l.click('#voteBtn')
    assert sent.value.ok and r.own()['poll']['myVote']==0
    r.post('vote', dict(A, choice=1, roundId=second), 400)
    assert r.own()['poll']['myVote']==0
    start(['步行','地铁'])
    assert r.own()['poll']['roundId']!=second
    l.context.close()


def versioning(browser, teacher, base):
    r = Room(teacher)
    r.join(A,B)
    assert not r.state()['hwCount'] and not r.own()['assignmentGuide']
    r.admin('hw', {'open':True}, 409)
    first = r.tasks()[0]
    r.admin('hw', {'open':True})
    assert first['pts']==20
    for who in [A,B]:
        r.work(first['id'],who)
    l = r.learner(browser,base,C)
    l.click('.work-writing summary')
    l.fill('[data-note]', '一段还没有提交的正文')
    old = r.own(C)['tasksVersion']
    new = r.tasks([dict(first, rubric=[dict(t='计算',pts=10,desc='内部依据')])])[0]
    assert new['versionNo']==2 and new['id']!=first['id'] and new['pts']==10
    assert r.tasks([new])[0]['id']==new['id']
    r.post('homework', dict(C, task=first['id'], text='旧稿',taskRevision=old), 409)
    assert '内部依据' not in str(r.own(C))
    expect(l.locator('[data-old-draft]')).to_contain_text('旧版草稿')
    l.reload()
    expect(l.locator('[data-old-draft] textarea')).to_have_value('一段还没有提交的正文')
    assert not l.input_value('[data-note]')
    l.click('[data-copy-note]')
    expect(l.locator('.gtsc-text')).to_contain_text('10 分')
    l.click('[data-ok]')
    expect(l.locator('[data-note]')).to_have_value('一段还没有提交的正文')
    assert not r.own(C)['submissions']
    for who in [A,B]:
        assert r.grade(first['id'],who,18)['score']['max']==20
    r.work(new['id'])
    assert r.grade(new['id'], A, 9)['score']['max']==10
    assert sorted((s['total'],s['max']) for s in r.own(scope='all')['submissions'])==[(9,10),(18,20)]
    legacy = Room(teacher, code='Q4T8')
    sub=next(x for x in legacy.state('grading')['submissions'] if not x.get('score'))
    assert sub['basis']['unverified']
    legacy.admin('score', {'key':sub['key'],'revision':sub['revision'],'score':{'total':8}},409)
    legacy.admin('score', {'key':sub['key'],'revision':sub['revision'],'score':{'total':8},'confirmBasis':True})
    l.context.close()


def retirement(browser, teacher, base):
    r = Room(teacher)
    p = r.pg('/room?code={room}')
    p.click('#roomSettings summary')
    p.click('#delRoom')
    expect(p.locator('.gtsc-text')).to_contain_text('留存')
    r.join(A)
    p.click('[data-ok]')
    expect(p.locator('dialog[open]')).to_contain_text('内容已更新')
    p.click('[data-cancel]')
    r.post('rooms/delete', dict(code=r.code), 409)
    p.click('#delRoom')
    expect(p.locator('.gtsc-text')).to_contain_text('1 名学员')
    p.click('[data-ok]')
    p.wait_for_url('**/home')
    assert not any(x['code']==r.code for x in r.get('rooms')['rooms'])
    p.close()


if __name__ == '__main__':
    check(records, delivery, rounds, versioning, retirement)
