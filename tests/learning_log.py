"""A grade stays with the enrolled learner across rounds, reviews and identity changes."""
from scenario import Room, A, B, sk, expect, check, read
import csv, io

CFG = {'counts':{'short':1},'scores':{'short':10},'mode':'seq'}


def assess(r, grade):
    d=r.admin('quiz/student',{'key':sk(A)})
    return r.admin('quiz/review',dict(key=sk(A),revision=d['revision'],
        items=[dict(id=d['items'][0]['id'],score=grade,feedback='复核通过 '+str(grade))]))


def transcript(browser,teacher,base):
    r=Room(teacher)
    r.join(A,B)
    r.bank({'short':[{'q':'本轮改进建议','ref':'可观测的指标','explanation':'依据与行动'}]})
    r.publish({**CFG,'results':'manual'})
    r.submit()
    r.close()
    assess(r,9)
    q=r.state()['quiz']
    assert q['avg']==9 and q['paper']['published'] is False
    assert r.own()['quiz']['myScore'] is None and r.own()['me']['individualScore']==0
    screen=r.get('screen')
    assert screen['quiz']['avg'] is None and not screen['quiz']['top']
    log=lambda: r.post('learning',A)
    first=log()['rounds'][0]
    assert first['status']=='待公布' and 'score' not in first and 'comments' not in first
    r.admin('quiz',dict(action='release',paperId=q['paper']['id']))
    first=log()['rounds'][0]
    assert first['comments']==[{'no':1,'text':'复核通过 9'}] and first['confirmedAt']
    r.publish(CFG)
    helper=r.post('learning',dict(A,action='correct',record=first['id'],revision=first['revision'],text='请核对第 1 题'))
    assert helper['final']==first['id']
    r.post('learning',dict(A,action='correct',record=first['id'],revision=first['revision'],text='重复申请'),409)
    r.submit()
    r.close()
    assess(r,7)
    r.publish(CFG)
    now=log()
    last,second,prior=now['rounds']
    assert last['status']=='本轮未交' and now['final']==second['id'] and now['best']==prior['id']
    assert prior['id']==first['id'] and prior['score']==9 and second['score']==7
    assert [x['round'] for x in now['rounds']]==[3,2,1]
    req=r.admin('learning',{})['requests'][0]
    assert req['archive'] and req['recordKey']==sk(A)
    body={'archive':req['archive'],'key':sk(A)}
    d=r.admin('quiz/student',body)
    amendment=dict(body,revision=d['revision'],items=[dict(id=d['items'][0]['id'],score=10,feedback='补评依据')])
    r.admin('quiz/review',amendment,400)
    amendment['reason']='原评分遗漏结论'
    r.admin('quiz/review',amendment)
    r.admin('quiz/review',amendment,409)
    assert r.admin('quiz/student',dict(body,original=True))['score']==9
    assert r.admin('quiz/student',body)['score']==10
    r.admin('learning',dict(action='reply',id=req['id'],reply='已补记结论，增加 1 分'))
    r.admin('learning',dict(action='reply',id=req['id'],reply='重复'),409)
    result=log()
    assert result['rounds'][-1]['requests'][0]['reply'].startswith('已补记')
    assert result['rounds'][-1]['score']==10 and result['final']==second['id']
    data=r.api.get(r.path('quiz-export.csv',{'archive':req['archive']}))
    row=list(csv.reader(io.StringIO(data.body().decode('utf-8-sig'))))[1]
    assert row[0]==A['name'] and row[4]=='10'
    assert not any(x.get('score') for x in r.post('learning',B)['rounds'])
    other=browser.new_context(base_url=base)
    remote=Room(other,code=r.code)
    remote.join(A)
    assert remote.post('learning',A)['needsCode']
    code=r.admin('learning',dict(action='issue',key=sk(A)))['code']
    remote.post('learning',dict(A,action='claim',code=code))
    remote.post('learning',dict(A,action='claim',code=code),409)
    assert remote.post('learning',A)['rounds'][-1]['score']==10
    assert log()['needsCode']
    other.close()
    r.close()
    r.admin('student',dict(action='delete',key=sk(A),impactRevision=r.state('cleanup',scope='student',key=sk(A))['revision']))
    r.join(A)
    assert not log()['rounds'] and 'final' not in log()


def historical_work(browser,teacher,base):
    r=Room(teacher)
    r.join(A)
    task=r.tasks()[0]['id']
    r.admin('hw',{'open':True})
    r.work(task)
    r.grade(task,points=13)
    r.work(task,body='补交的第二份')
    prior=r.hist()['submissions'][0]
    original=r.admin('history/submission',{'id':prior['id']})
    change=dict(id=prior['id'],revision=original['revision'],total=15,feedback='重算分项',reason='已补证据')
    r.admin('history/score',change)
    r.admin('history/score',change,409)
    reviewed=r.admin('history/submission',{'id':prior['id']})
    assert reviewed['score']['total']==15 and reviewed['original']['total']==13
    now=r.post('learning',A)['works']
    assert len(now)==2 and now[-1]['score']==15 and 'score' not in now[0]
    assert r.own()['submissions'][0]['total'] is None


def manual_objective(browser,teacher,base):
    r=Room(teacher)
    r.join(A)
    r.bank({'blank':[dict(q='到场人数',answer='81')]})
    r.publish(dict(mode='seq',counts={'blank':1},scores={'blank':4},results='manual'))
    assert r.submit()['score'] is None and r.state()['quiz']['avg']==4
    r.close()
    r.publish(dict(mode='seq',counts={'blank':1},scores={'blank':4}))
    assert r.post('learning',A)['rounds'][-1]['status']=='待公布'
    prior=r.hist()['quizzes'][0]
    r.admin('history/release',{'id':prior['id']})
    assert r.post('learning',A)['rounds'][-1]['score']==4


if __name__=='__main__':
    check(transcript,historical_work,manual_objective)
