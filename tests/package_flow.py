"""Preserve portable templates and only change the selected room references."""
import json
from scenario import Room,A,B,check,expect,read
from model_fixture import model_fixture, ASSIGNMENT, QUESTIONS


class Package:
    def __init__(self,r):
        self.r=r
        self.id=r.api.post(r.path('packages',{'title':'可重用教案'}),data=b'<h1>Deck</h1>').json()['id']
    def get(self):
        return self.r.get('package',pkg=self.id)
    def save(self,part,content):
        self.r.post('package/save',dict(pkg=self.id,type=part,revision=self.get()['revisions'][part],data=content))
        return self.get()[part]
    def preview(self,part):
        return self.r.get('admin/package-impact',pkg=self.id,type=part)
    def apply(self,part,mode='merge',status=200,before=None,**kw):
        d=before or self.preview(part)
        body=dict(pkg=self.id,mode=mode,revision=d['revision'],sourceRevision=d['sourceRevision'],selected=[x['key'] for x in d['changes']])
        return self.r.post('generate/apply-'+part,{**body,**kw},status)


def stable_tasks(browser,teacher,base):
    r=Room(teacher)
    pkg=Package(r)
    pkg.save('homework',[dict(ASSIGNMENT,goal='记录反馈',reference='内部材料',title='复盘'+str(i)) for i in range(6)])
    assert pkg.apply('homework')['writes']==6
    tasks=r.get('admin/tasks')['tasks']
    assert tasks[0]['rubric']==ASSIGNMENT['rubric'] and tasks[0]['reference']=='内部材料'
    r.join(A,B)
    r.admin('hw',{'open':True})
    r.work(tasks[0]['id'],A)
    r.work(tasks[0]['id'],B)
    r.grade(tasks[0]['id'],A,15)
    for _ in range(2):
        assert pkg.apply('homework')['writes']==0
        assert r.get('admin/tasks')['tasks']==tasks
        view=r.own()
        assert view['submissions'][0]['total']==15 and view['tasks'][0]['goal']=='记录反馈'
        assert '内部材料' not in json.dumps(view,ensure_ascii=False)
    old=pkg.preview('homework')
    content=pkg.get()['homework']
    content[0]['reference']='修订讲师内部参考'
    content[1]['goal']='新的目标'
    pkg.save('homework',[content[2],content[1],content[0],*content[3:]])
    pkg.apply('homework',before=old,status=409)
    before=pkg.preview('homework')
    assert before['changes'][2]['status']=='update' and before['changes'][2]['affected']==2
    pkg.apply('homework',before=before,status=409)
    r.admin('hw',{'open':False})
    key=pkg.preview('homework')['changes'][2]['key']
    assert pkg.apply('homework',selected=[key])['writes']==1
    updated=r.get('admin/tasks')['tasks']
    assert updated[1:]==tasks[1:] and updated[0]['id']!=tasks[0]['id']
    assert updated[0]['versionNo']==2 and updated[0]['previousId']==tasks[0]['id']
    assert r.own(scope='all')['submissions'][0]['total']==15 and not r.own()['submissions']
    assert r.state()['homework']['submitted']==0
    assert not r.own()['hwOpen']
    assert pkg.apply('homework')['writes']==1
    assert pkg.apply('homework')['writes']==0
    content=r.get('admin/tasks')['tasks']
    content[0]['goal']='本课程调整'
    r.tasks(content)
    assert pkg.preview('homework')['changes'][2]['status']=='conflict'
    pkg.apply('homework',status=400)
    pkg.apply('homework',confirmConflicts=True)


def verify_missing(browser,teacher,base):
    r=Room(teacher)
    pkg=Package(r)
    rec=pkg.save('homework',[dict(title='旧版给分',requirements=['操作','验证'])])[0]
    assert rec['needsConfirmation'] and rec['pts']==20
    pkg.apply('homework',status=400)
    assert not r.get('admin/tasks')['tasks']
    pkg.apply('homework',confirmRubrics=True)
    assert r.get('admin/tasks')['tasks'][0]['pts']==20


def independent_parts(browser,teacher,base):
    r=Room(teacher)
    pkg=Package(r)
    r.join(A)
    pkg.save('materials',[dict(title='阅读'+str(i),content='班级资料') for i in range(4)])
    data=pkg.preview('materials')
    pkg.apply('materials',selected=[data['changes'][1]['key']])
    assert len(r.state('materials')['items'])==1 and not r.own()['materials']
    pkg.apply('course')
    assert pkg.apply('course')['writes']==0
    assert not r.get('screen')['files']
    files=r.state('materials')['items']
    assert len(files)==2 and not any(x['released'] for x in files)
    r.join(B)
    chosen=files[0]['id']
    plan=r.admin('material-release',{'stored':[chosen],'released':True,'preview':True})
    r.admin('material-release',{'stored':[chosen],'released':True,'revision':plan['revision']})
    assert len(r.own()['materials'])==1
    assert pkg.apply('materials')['writes']==3
    assert len(r.own()['materials'])==1 and len(r.state('materials')['items'])==5
    assert pkg.apply('materials')['writes']==0
    pkg.save('quiz',{'blank':[dict(q='数字',answer='1.5'),dict(q='证据',answer='复测')]})
    assert pkg.apply('quiz')['writes']==2
    snap=r.get('admin/quizbank')
    assert pkg.apply('quiz')['writes']==0
    assert snap['revision']==r.get('admin/quizbank')['revision']
    edited=pkg.get()['quiz']
    edited['blank'][1]['answer']='验证'
    pkg.save('quiz',edited)
    assert pkg.apply('quiz')['writes']==1
    after=r.get('admin/quizbank')
    assert after['bank']['blank'][0]['id']==snap['bank']['blank'][0]['id']
    assert after['bank']['blank'][1]['answer']=='验证'
    assert not r.own()['quiz']['active'] and not r.own()['hwOpen']


if __name__=='__main__':
    check(stable_tasks,verify_missing,independent_parts)
