"""Reconcile the same records across projector, roster, learner, report and exports."""
import csv
import io
from scenario import A, B, C, Room, sk, check, expect, read


def stats(browser, teacher, base):
    r = Room(teacher)
    r.join(A, B)
    first = r.tasks()[0]
    r.admin('hw', {'open':True})
    r.admin('groupcfg', {'max':1})
    r.admin('student', {'action':'update','key':sk(A),'group':'A'})
    r.admin('perf', {'group':'A','delta':3})
    r.work(first['id'])
    r.grade(first['id'])
    p = r.pg('/ops?room={room}#students')
    row = p.locator('#studentsBox tr[data-student]').filter(has_text=A['name'])
    expect(row.locator('td').nth(3)).to_have_text('21')
    l = r.learner(browser, base)
    expect(l.locator('#gScore')).to_have_text('21')
    expect(l.locator('#gText')).to_contain_text('表现 3 + 全组作业 18')
    assert r.get('screen')['groups'][0]['groupScore']==r.own()['me']['groupScore']==21
    r.admin('student',{'action':'update','key':sk(B),'group':'A'})
    expect(p.locator('#overLimit')).to_contain_text('超过抽签上限')
    expect(l.locator('#gText')).to_contain_text('2 人')
    r.work(first['id'], B)
    r.grade(first['id'], B,9)
    other = r.tasks([dict(first, title='新一轮复盘')])[0]
    r.work(other['id'])
    r.grade(other['id'], points=17)
    assert other['id']!=first['id']
    for scope,count,total,own in [('current',1,17,17),('all',3,44,35)]:
        report=r.get('report',scope=scope)
        for w in [r.state(scope=scope)['homework'],report['homework'],r.get('screen',scope=scope)['homework']]:
            assert w['count']==count==sum(t['count'] for t in w['byTask'])
            assert w['total']==total==sum(t['total'] for t in w['byTask'])
            assert w['scored']==w['count'] and not w['pending']
        assert r.own(scope=scope)['me']['hwScore']==own
        assert len(report['submissions']['list'])==count
        assert report['groups'][0]['groupScore']==total+3
        data=r.api.get(r.path('report.csv',{'scope':scope})).body().decode('utf-8-sig')
        rows=list(csv.DictReader(io.StringIO(data)))
        assert sum(int(x['已评作业合计'] or 0) for x in rows)==total
        assert sum(int(x['作业数']) for x in rows)==count
        assert (first['title'] in data)==(scope=='all')
        assert ('90%' in data)==(scope=='all')
    expect(row.locator('td').nth(3)).to_have_text('20')
    p.select_option('[data-work-scope]','all')
    expect(row.locator('td').nth(3)).to_have_text('47')
    expect(l.locator('#gScore')).to_have_text('20')
    l.select_option('[data-work-scope]','all')
    expect(l.locator('#gScore')).to_have_text('47')
    expect(l.locator('[data-work="'+first['id']+'"]')).to_contain_text('90%')
    g=r.pg('/grader?room={room}')
    expect(g.locator('#subs tbody tr')).to_have_count(1)
    g.select_option('[data-work-scope]','all')
    expect(g.locator('#subs tbody tr')).to_have_count(3)
    expect(g.locator('#subs')).to_contain_text(first['title'])
    expect(g.locator('#subs')).to_contain_text('90%')
    report=r.pg('/report?room={room}')
    expect(report.locator('#submissionCount')).to_have_text('1')
    report.select_option('[data-work-scope]','all')
    expect(report.locator('#submissionCount')).to_have_text('3')
    assert 'scope=all' in report.get_attribute('#csv','href')
    r.admin('student',{'action':'update','key':sk(B),'group':'B'})
    assert r.own(scope='all')['me']['groupScore']==38
    r.admin('groupcfg',{'enabled':False})
    expect(l.locator('#gScoreLabel')).to_have_text('个人积分')
    expect(l.locator('#gScore')).to_have_text('35')
    for page in [p,g,report]:
        page.close()
    l.context.close()


def assigned(browser, teacher, base):
    r=Room(teacher)
    r.join(A,B,C)
    r.admin('student',{'action':'update','key':sk(A),'group':'A'})
    r.admin('student',{'action':'update','key':sk(B),'group':'A'})
    r.bank()
    cfg={'counts':{'choice':1},'mode':'seq','scores':{'choice':5}}
    r.publish(cfg)
    assert r.get('screen')['quiz']['avg'] is None
    q=r.own()['quiz']
    r.post('quiz/open',dict(A,paperId=q['id']))
    r.post('quiz/open',dict(A,paperId=q['id']))
    key=q['questions'][0]['id']
    answer=read('bank')['choice'][0]['answer']
    r.post('quiz/submit',dict(A,paperId=q['id'],answers={key:answer}))
    insight=r.admin('quiz/insights')['items'][0]
    assert [insight[x] for x in ['assigned','opened','submitted','blank','graded']]==[3,1,1,0,1]
    g=r.get('screen')['quiz']['groups'][0]
    assert g['avg']==5 and g['graded']==1 and g['avgAll'] is None
    r.close()
    assert r.get('screen')['quiz']['groups'][0]['avgAll']==2.5
    r.publish({'counts':{'choice':2},'scores':{'choice':1},'mode':'random'})
    papers=[r.own(s)['quiz']['questions'] for s in [A,B,C]]
    counts={}
    for paper in papers:
        for item in paper:
            counts[item['id']]=counts.get(item['id'],0)+1
    assert {x['id']:x['assigned'] for x in r.admin('quiz/insights')['items']}==counts
    r.submit(fill=False)
    r.close()
    assert sum(x['blank'] for x in r.admin('quiz/insights')['items'])==2
    hist=r.hist()['quizzes'][0]
    assert r.admin('quiz/insights',{'archive':hist['id']})['items'][0]==insight
    r.publish(cfg)
    random=next(x for x in r.hist()['quizzes'] if x['id']!=hist['id'])
    assert {x['id']:x['assigned'] for x in r.admin('quiz/insights',{'archive':random['id']})['items']}==counts


def decimals(browser, teacher, base):
    r=Room(teacher)
    r.join(A,B)
    r.bank()
    w=r.pg('/embed?room={room}&widget=quiz')
    expect(w.locator('#body')).to_contain_text('尚未发布')
    r.publish({'counts':{'short':1},'scores':{'short':5},'mode':'seq'})
    expect(w.locator('#body')).to_contain_text('已评均分 —')
    r.submit()
    expect(w.locator('#body')).to_contain_text('已评均分 待阅')
    r.submit(B,False)
    expect(w.locator('#body')).to_contain_text('已评均分 0')
    d=r.admin('quiz/student',{'key':sk(A)})
    r.admin('quiz/review',dict(key=sk(A),items=[{'id':d['items'][0]['id'],'score':3}],revision=d['revision']))
    expect(w.locator('#body')).to_contain_text('已评均分 1.5')
    r.close()
    r.publish({'counts':{'choice':3},'scores':{'choice':0.1},'mode':'seq'})
    q=r.own()['quiz']
    assert q['total']==r.state()['quiz']['paper']['points']==r.get('screen')['quiz']['points']==0.3
    correct=[x['answer'] for x in read('bank')['choice'][:3]]
    r.post('quiz/submit',dict(A,paperId=q['id'],answers={x['id']:correct[i] for i,x in enumerate(q['questions'])}))
    assert r.own()['quiz']['myScore']==r.get('screen')['quiz']['avg']==0.3
    assert r.csv('quiz-export')[1][4:6]==['0.3','0.3']
    w.close()


if __name__=='__main__':
    check(stats, assigned, decimals)
