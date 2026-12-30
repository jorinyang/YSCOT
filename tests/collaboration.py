"""Live queues, delegation conflicts and explicit closure, using synthetic accounts."""
from scenario import Room, check, expect, invite, A, B, C, sk
from learning_log import CFG, assess


def classroom_with_exam(browser, teacher, base):
    r=Room(teacher, '协作练习')
    a=invite(browser,base,r,name='协作助教')
    r.join(A,B,C)
    r.bank({'short':[{'q':'下一步改进','ref':'量化指标与对照','explanation':'证据与行动'}]})
    r.publish(CFG)
    r.submit(A)
    r.submit(B,fill=False)
    return r,a


def queues(browser, teacher, base):
    r,a=classroom_with_exam(browser, teacher, base)
    v=invite(browser,base,r,'viewer','观摩讲师')
    path='admin/collaboration'
    def live():return r.get(path)
    def do(action,status=200,**p):return r.post(path,dict(action=action,**p),status)
    assert v.api.get(v.path(path)).status==403
    d=live()
    assert len(d['steps'])==54 and len(d['team'])==2
    assert d['counts']['signed']==3 and d['counts']['quizReceived']==2
    assert d['counts']['quizPending']==1 and d['counts']['quizMissing']==1
    assert d['lists']['quizPending'][0]['name']==A['name']
    assert d['lists']['quizMissing'][0]['name']==C['name']
    summary=r.get(path,view='summary')
    assert 'lists' not in summary and 'steps' not in summary and A['name'] not in str(summary)
    do('finish',409,confirm=r.code,revision=d['revision'])
    key='exam/6'
    target=next(t['id'] for t in d['team'] if t['role']=='助教')
    updated=do('assign',step=key,to=target,note='核对这份简答',revision=d['steps'][key]['revision'])
    do('claim',409,step=key,revision=d['steps'][key]['revision'])
    a.post(path,dict(action='claim',step='model/1',revision=d['steps']['model/1']['revision']),403)
    assert a.get(path)['todo']==[key]
    a.post(path,dict(action='finish',confirm=r.code,revision=updated['revision']),403)
    r.close()
    assess(a,7)
    assert not live()['counts']['quizPending'] and live()['blockers']
    current=a.get(path)
    a.post(path,dict(action='complete',step=key,revision=current['steps'][key]['revision'],note='讲师已复核'))
    d=live()
    assert not d['blockers'] and d['steps'][key]['last']=='协作助教'
    bad=do('previewRoster', text='同学,0001\n同学,0001\n缺少尾号')
    assert len(bad['errors'])==2 and not d['stats']['hasRoster']
    roster='姓名,尾号\n'+A['name']+','+A['tail']+'\n未到同学,0001'
    preview=do('previewRoster', text=roster)
    assert preview['present']==1 and not preview['errors']
    after=do('roster',text=roster,preview=preview['version'],revision=preview['revision'])
    assert after['counts']['absent']==1 and after['counts']['signed']==3
    do('finish',409,confirm=r.code,revision=d['revision'],note='已核实')
    do('finish',400,confirm=r.code,revision=after['revision'])
    before=r.get('report')
    shut=do('finish',confirm=r.code,revision=after['revision'],note='旁听人员无需交卷，教师已核实')
    assert r.admin('workbench/page')['closed']
    assert shut['closure']['by']['name']=='本地讲师' and r.own()['closed']
    r.join(A)
    r.post('join',dict(name='迟到同学',tail='2048'),409)
    r.admin('poll',dict(action='start',question='后续提问',options=['甲','乙']),409)
    assert r.get('report')['quiz']==before['quiz']
    assert r.admin('quiz/student',dict(key=sk(A)))['score']==7
    a.post(path,dict(action='reopen',revision=shut['revision'],confirm=r.code,note='继续'),403)
    again=do('reopen',confirm=r.code,revision=shut['revision'],note='补充讨论')
    assert not again['closure'] and [e['action'] for e in again['events'][:2]]==['reopen','finish']
    r.post('join',dict(name='迟到同学',tail='2048'))
    assert live()['counts']['quizMissing']==1 and live()['counts']['signed']==4
    assert sum(x['members'] for x in r.state()['quiz']['groups'])==3
    assert sum(x['quizAssigned'] for x in r.state()['students'])==3
    a.c.close()
    v.c.close()


def intentional_hold(browser,teacher,base):
    r=Room(teacher)
    r.join(A)
    r.bank({'judge':[dict(q='尚未公布的本轮',answer='对')]})
    cfg=dict(mode='seq',counts=dict(judge=1),scores=dict(judge=5),results='manual')
    for _ in range(2):
        r.publish(cfg)
        r.submit()
        r.close()
    def current():return r.get('admin/collaboration')
    assert current()['stats']['heldRounds']==2
    finish=dict(action='finish',confirm=r.code,revision=current()['revision'])
    r.admin('collaboration',finish,400)
    r.admin('quiz',dict(action='release',paperId=r.own()['quiz']['id']))
    r.admin('collaboration',dict(finish,note='待复盘'),409)
    assert current()['stats']['heldRounds']==1
    done=r.admin('collaboration',dict(finish,revision=current()['revision'],note='上轮只作诊断，保留到复盘'))
    assert done['closure']['heldRounds']==1 and r.own()['quiz']['myScore']==5

if __name__=='__main__':
    check(queues,intentional_hold)
