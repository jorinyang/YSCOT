"""Exercise the assessment APIs with fresh temporary rooms, no production data or paid calls."""
import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from urllib import parse, request, error

from ui_smoke import fixture, sync_playwright, post
from model_fixture import model_fixture, QUESTIONS, ASSIGNMENT


def check(browser):
    with fixture() as url, model_fixture() as model:
        teacher=browser.new_context(base_url=url)
        assert teacher.request.post('/auth/local',data={'password':'demo'}).ok
        api=teacher.request
        me={'name':'模拟写作人','tail':'5643'}
        key='模拟写作人|5643'

        def call(endpoint,data,status=200):
            r=api.post('/api/'+endpoint+'?room=K7P2',data=data)
            assert r.status==status, (endpoint,r.status,r.text()[:200])
            return r.json()

        def get(route):
            r=api.get('/api/'+route+'?room=K7P2')
            assert r.ok
            return r.json()

        def grade_state():
            return api.get('/api/admin/state?room=K7P2&view=grading&scope=all').json()

        def own():
            return api.get('/api/state?room=K7P2&'+parse.urlencode(me)).json()

        def submit(data,status=200):
            return call('homework',{**me,**data},status)

        def suggestion(data,status=200):
            return call('admin/assist',data,status)

        def stage(name,body,batch='b1'):
            q=parse.urlencode({**me,'room':'K7P2','task':hw,'filename':name,'staged':1,'batch':batch})
            r=api.post('/api/upload?'+q,data=body)
            assert r.ok, r.text()
            return r.json()['token']

        def sub():
            return next(s for s in grade_state()['submissions'] if s['key']==workkey)

        assert post(teacher,'model',{**model.config,'action':'test'})['reply']=='OK'
        assert not get('admin/state')['model']['hasKey']
        post(teacher,'model',model.config)
        before_calls=len(model.calls)
        suggestion({'kind':'assignment','max':2,'source':'为团队设计一场验收演练'},400)
        assert len(model.calls)==before_calls
        assert get('admin/state')['model']['hasKey'] and 'local-test-only' not in json.dumps(get('admin/state'))
        assert not api.get('/api/admin/state?room=Q4T8&view=settings').json()['model']['hasKey']
        task=suggestion({'kind':'assignment','source':'本次课程目标是组织演练','max':20})['draft']
        assert task['pts']==20 and task['title']==ASSIGNMENT['title']
        assert not get('admin/state')['tasks']
        old_revision=get('admin/state')['taskRevision']
        saved=post(teacher,'tasks',{'tasks':[task,dict(task,title='第二份')],'revision':old_revision})
        current=saved['tasks']
        hw=current[0]['id']
        workkey=key+'||'+hw
        call('admin/tasks',{'tasks':[task],'revision':old_revision},409)
        call('admin/tasks',{'tasks':[dict(task,rubric=[]) ]},400)
        assert len(get('admin/state')['tasks'])==2
        print('PASS  Model test does not persist settings. Draft, classroom settings and task revisions are isolated')
        call('join',me)
        assert own()['tasks'][0]['pts']==20
        before={'task':hw,'text':'原始正文','revision':'','taskRevision':own()['tasksVersion']}
        submit(before)

        def verify_package(body,n):
            from io import BytesIO
            from zipfile import ZipFile
            q=parse.urlencode({'room':'K7P2','student':key,'task':hw})
            response=api.get('/api/admin/homework/zip?'+q)
            assert response.ok and len(response.body())==int(response.headers['content-length'])
            with ZipFile(BytesIO(response.body())) as z:
                assert z.testzip() is None and len(z.namelist())==n+1
                filename=next(f for f in z.namelist() if f.endswith('/作业正文.txt'))
                assert z.read(filename).decode()==body
                assert filename in z.read('_提交清单.csv').decode('utf-8-sig')
        verify_package('原始正文',1)
        initial=own()['submissions'][0]['revision']
        token=stage('练习一.txt',b'first-file')
        t2=stage('练习二.md',b'second-file')
        pending={'task':hw,'batch':'b1','text':'这是补充说明','tokens':[token,'expired'],'revision':initial}
        submit(pending,410)
        assert sub()['text']=='原始正文' and sub()['files']==[]
        pending['tokens']=[token,t2]
        assert submit(pending)['count']==2
        assert submit(pending)['count']==2
        assert 'second-file' in sub()['text'] and 'first-file' in sub()['text'] and sub()['note']==pending['text']
        submit(dict(pending,text='不同的正文'),409)
        submit(dict(pending,tokens=[t2,token]),409)
        assert submit(pending)['revision']==own()['submissions'][0]['revision']
        verify_package('这是补充说明',3)
        print('PASS  Body-only and mixed downloads contain original text, attachment bytes and a matching manifest')
        submit(before,409)
        assert len([s for s in get('admin/history')['submissions'] if s['key']==workkey])==1
        post(teacher,'hw',{'open':False})
        submit({'task':hw,'text':'关闭后'},409)
        post(teacher,'hw',{'open':True})
        print('PASS  Multi-file commit, failed batch, text note, retry, version conflicts and submission window')
        prompt={'kind':'homework-grade','key':workkey,'revision':sub()['revision'],'style':'strict'}
        draft=suggestion(prompt)['draft']
        assert sub()['score'] is None and draft['total']==10
        context=json.dumps(model.seen[-1],ensure_ascii=False)
        assert '练习一.txt' not in context and me['name'] not in context and 'second-file' in context
        for mode in ['missing','excess','bad','unavailable']:
            model.mode=mode
            suggestion(prompt,502)
            assert sub()['score'] is None
        model.mode='good'
        call('admin/score',{'key':workkey,'revision':prompt['revision'],'score':{'total':21}},400)
        score={**draft,'assisted':True}
        post(teacher,'score',{'revision':prompt['revision'],'key':workkey,'score':score})
        assert sub()['score']['total']==10 and own()['submissions'][0]['feedback']==score['feedback']
        call('admin/score',{'revision':prompt['revision'],'key':workkey,'score':score},409)
        # With a suggestion in flight, an instructor commits a true zero through another request.
        model.mode='delay'
        prompt['revision']=sub()['revision']
        cookie='; '.join(c['name']+'='+c['value'] for c in teacher.cookies())
        def assist_slowly():
            req=request.Request(url+'/api/admin/assist?room=K7P2',data=json.dumps(prompt).encode(),
                                headers={'Content-Type':'application/json','Cookie':cookie})
            try:
                with request.urlopen(req,timeout=12) as r:
                    return r.status
            except error.HTTPError as exc:
                return exc.code
        with ThreadPoolExecutor(1) as pool:
            delayed=pool.submit(assist_slowly)
            assert model.waiting.wait(timeout=5)
            post(teacher,'score',{'revision':prompt['revision'],'key':workkey,'reason':'复核授分依据','score':{'total':0}})
            model.resume.set()
            assert delayed.result()==409
        model.mode='good'
        assert sub()['score']['total']==0
        post(teacher,'tasks',{'tasks':[current[1],task]})
        assert get('admin/state')['tasks'][1]['id']!=hw and get('admin/state')['retiredTasks'][hw]['title']==task['title']
        assert sub()['score']['total']==0
        print('PASS  Evidence only, score confirmation, malformed drafts, concurrent review and stable task identity')
        plan={t:1 for t in QUESTIONS}
        prompt={'kind':'questions','source':'演练方法与验证依据','counts':plan}
        original=get('admin/quizbank')
        model.mode='wrong count'
        suggestion(prompt,502)
        model.mode='good'
        list_=suggestion(prompt)['draft']
        assert len(list_)==4 and get('admin/quizbank')==original
        bank={q['type']:[q] for q in list_}
        for invalid in [{},dict(bank,choice=[dict(bank['choice'][0],answer='Z')]),
                        dict(bank,short=[dict(bank['short'][0],ref='')])]:
            call('admin/quizbank',{'action':'replace','bank':invalid},400)
            assert get('admin/quizbank')==original
        post(teacher,'quizbank',{'action':'replace','bank':bank,'revision':original['revision']})
        call('admin/quizbank',{'action':'append','bank':bank},400)
        call('admin/quizbank',{'action':'replace','bank':bank,'revision':original['revision']},409)
        hist_count=len(get('admin/history')['quizzes'])
        cfg={'action':'publish','counts':plan,'scores':{'choice':2,'judge':2,'blank':4,'short':12},'mode':'random'}
        call('admin/quiz',dict(cfg,counts=dict(plan,choice=10)),400)
        assert len(get('admin/history')['quizzes'])==hist_count
        assert post(teacher,'quiz',cfg)['points']==20
        call('admin/quizbank',{'action':'replace','bank':bank},409)
        call('admin/quiz',cfg,409)
        print('PASS  Four question types, generation count checks, atomic bank validation and live paper lock')
        quiz=own()['quiz']
        assert len(quiz['questions'])==4 and all(not any(k in q for k in ['ref','answer','explanation']) for q in quiz['questions'])
        answers={q['id']:QUESTIONS[q['type']].get('answer','一起复现') for q in quiz['questions']}
        student={**me,'answers':answers,'paperId':quiz['id']}
        call('quiz/submit',{**student,'paperId':'previous'},409)
        response=call('quiz/submit',student)
        assert response['pending'] and response['score'] is None
        call('quiz/submit',student,409)
        assert own()['me']['quizScore'] is None
        assert own()['quiz']['pending'] and own()['quiz']['myScore'] is None
        assert get('report')['quiz']['answers'][0]['score'] is None
        view=get('screen')['quiz']
        assert view['answered']==view['pending']==1 and view['avg'] is None and not view['top']
        assert '待阅卷' in api.get('/api/quiz-export.csv?room=K7P2').text()
        post(teacher,'quiz',{'action':'close'})
        call('admin/quiz',cfg,409)
        detail=post(teacher,'quiz/student',{'key':key})
        assert detail['items'][-1]['score'] is None
        assert sum(q['score'] for q in detail['items'][:-1])==8
        suggest=suggestion({'kind':'quiz-grade','key':key,'revision':detail['revision'],
            'excerpts':[dict(no=q['no'],question=q['question'],reference=q['reference'],criteria=q['explanation'],answer=q['userAnswer']) for q in detail['items'] if q['type']=='short']})['draft']['items'][0]
        assert suggest['score']==6 and suggest['no']==4
        assert len(model.seen[-1]['criteria'])==1 and get('admin/state')['quiz']['pending']==1
        items=[{'id':x['id'],'score':x['score']} for x in detail['items']]
        items[-1].update(score=13,feedback='补充证据',assisted=True)
        review={'key':key,'revision':detail['revision'],'items':items}
        call('admin/quiz/review',review,400)
        items[-1]['score']=7
        assert post(teacher,'quiz/review',review)['score']==15
        call('admin/quiz/review',review,409)
        assert own()['quiz']['feedback'][-1]['feedback']=='补充证据'
        assert get('screen')['quiz']['avg']==15 and get('screen')['quiz']['top'][0]['score']==15
        assert '已评分' in api.get('/api/quiz-export.csv?room=K7P2').text()
        post(teacher,'quiz',dict(cfg,mode='seq'))
        last=get('admin/history')['quizzes'][-1]
        archived=post(teacher,'quiz/student',{'archive':last['id'],'key':key})
        assert archived['score']==15 and archived['items'][-1]['userAnswer']=='一起复现'
        assert not call('quiz/submit',{**me,'answers':{}})['pending']
        assert own()['quiz']['myScore']==0
        print('PASS  Pending vs zero, corrected grade, feedback, export, original random paper and no silent overwrite')
        teacher.close()


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with sync_playwright() as p:
        b=getattr(p,args.browser).launch(executable_path=args.executable)
        check(b)
        b.close()
