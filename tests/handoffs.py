"""Directed late work and explicit follow-up with real, isolated staff accounts."""
from datetime import datetime, timedelta, timezone
from scenario import Room, check, expect, invite, A, B, C, sk


def at(minutes):
    return (datetime.now(timezone.utc)+timedelta(minutes=minutes)).isoformat()


def handoff(browser, teacher, base):
    r = Room(teacher)
    a = invite(browser, base, r, 'assistant', '李老师')
    task, second = r.tasks([dict(id='',title=t,pts=10,requirements=['说明步骤'],rubric=[dict(t='逻辑',pts=10,d='复现')])
                             for t in ('步骤一','步骤二')])
    k=task['id']
    r.join(A,B,C)
    r.admin('hw',dict(open=True))
    r.work(k)
    r.grade(k,points=8)
    r.admin('hw',dict(open=False))

    def desk():return r.get('admin/workbench')
    def row(me):
        return next(t for t in desk()['rows'] if t['person']==sk(me) and t['task']==k)

    assert len(desk()['rows'])==6 and row(A)['status']=='feedback'
    old,blank=row(A)['token'],row(B)['token']
    r.admin('workbench',dict(action='extend',selected=[old],reason='补充证据',until=at(-10)),400)
    r.admin('workbench',dict(action='extend',selected=[old,blank],reason='补充证据',until=at(10)))
    r.admin('workbench',dict(action='cancel',selected=[old]),409)
    assert r.own()['submissions'][0]['total']==8
    assert r.own()['tasks'][0]['extension']['replace']
    assert r.own(B)['tasks'][0]['extension']['reason']=='补充证据'
    assert not r.own(C)['tasks'][0]['extension'] and not r.own()['tasks'][1]['extension']
    for me, taskid in ((C,k), (A,second['id'])):
        r.post('homework',dict(**me,task=taskid,text='范围外'),409)
    r.admin('workbench',dict(action='cancel',selected=[row(B)['token']]))
    r.post('homework',dict(**B,task=k,text='期限已取消'),409)
    r.work(k,body='补充了复现说明和实验记录')
    sub=r.own()['submissions'][0]
    assert not r.own()['tasks'][0]['extension'] and sub['total'] is None and sub['versionNo']==1
    assert sub['replaced'] and '实验记录' in sub['summary'] and sub['receipt']
    assert r.hist()['submissions']
    r.post('homework',dict(**A,task=k,text='第二次不应再开放'),409)
    reviewer=next(t for t in desk()['team'] if t['name']=='李老师')
    token=row(A)['token']
    data=dict(action='assign',selected=[token],to=reviewer['id'],reason='重点看证据')
    a.admin('workbench',data,403)
    r.admin('workbench',data)
    assert row(A)['assignment']['to']['name']=='李老师'
    assert len([x for x in a.get('admin/workbench')['rows'] if x['mine']])==1
    a.grade(k,points=9)
    assert row(A)['assignment'] is None
    r.admin('workbench',dict(data,selected=[row(A)['token']]))
    assert row(A)['assignment']['recheck']
    r.admin('workbench',dict(action='unassign',selected=[row(A)['token']]))
    actions = [x['action'] for x in r.get('admin/reviews.json')['workEvents']]
    assert actions == ['extend','extend','cancel','received','assign','reviewed','assign','unassign'], actions
    a.c.close()


if __name__=='__main__':
    check(handoff)
