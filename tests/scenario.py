"""弈策复核专用。仅使用仓库的本地临时课堂，无生产地址、真实数据或外部模型。"""
from pathlib import Path
import json, csv, argparse
from contextlib import contextmanager
from urllib.parse import urlencode
ROOT=Path(__file__).resolve().parents[1]
from ui_smoke import fixture,sync_playwright,new_page,expect
def asset(name):return ROOT/'templates'/'assets'/('trial-'+name+'.json')
def read(name):return json.loads(asset(name).read_text('utf8'))
def sample(name='学员甲',tail='1001'):return {'name':name,'tail':tail}
def sk(me):return me['name']+'|'+me['tail']
A=sample();B=sample('学员乙','1002');C=sample('学员丙','1003')
class Room:
 def __init__(self,c,title='运营复核课',code=None):
  self.c=c
  self.api=c.request
  self.code=code or self.post('rooms/create',dict(title=title,project='运营演练',date='2026-12-30',province='浙江省',city='杭州市'))['code']
 def path(self,n,q={}):return '/api/'+n+'?'+urlencode({**({'room':self.code} if hasattr(self,'code') else {}),**q})
 def get(self,n,**q):
  res=self.api.get(self.path(n,q));assert res.ok,(n,res.status,res.text()[:120])
  return res.json()
 def post(self,n,body=None,status=200):
  res=self.api.post(self.path(n),data=body or {})
  assert res.status==status,(n,res.status,res.text()[:120])
  return res.json()
 def csv(self,n='report'):return list(csv.reader(self.api.get(self.path(n+'.csv')).body().decode('utf-8-sig').splitlines()))
 def admin(self,act,body={},status=200):return self.post('admin/'+act,body,status)
 def state(self,view='ops',**query):return self.get('admin/state',view=view,**query)
 def own(self,me=A,**query):return self.get('state',**me,**query)
 def join(self,*who):
  for me in who:self.post('join',me)
 def tasks(self,tasks=None):
  rev=self.get('admin/tasks')['revision']
  return self.admin('tasks',{'tasks':tasks if tasks is not None else [read('assignment')['task']],'revision':rev})['tasks']
 def work(self,id,me=A,body='到场率 81%，甲乙相差 15 个百分点。'):
  o=self.own(me);rev=next((s['revision'] for s in o['submissions'] if s['task']==id),'')
  return self.post('homework',{**me,'task':id,'text':body,'revision':rev,'taskRevision':o['tasksVersion']})
 def grade(self,id,me=A,points=18):
  key=sk(me)+'||'+id
  sub=next(x for x in self.state('grading',scope='all')['submissions'] if x['key']==key)
  return self.admin('score',{'key':key,'revision':sub['revision'],'score':{'total':points,'feedback':'计算过程还可补充。'}})
 def bank(self,bank=None):
  return self.admin('quizbank',{'action':'append','bank':bank or read('bank'),'revision':self.get('admin/quizbank')['revision']})
 def publish(self,cfg=None):
  return self.admin('quiz',{'action':'publish',**(cfg or read('paper')['config']),'revision':self.get('admin/quizbank')['revision']})
 def submit(self,me=A,fill=True):
  q=self.own(me)['quiz']
  answers={x['id']:dict(choice='B',judge='对',blank='81',short='建议按渠道随机分组并比较到场率。')[x['type']] if fill else '' for x in q['questions']}
  return self.post('quiz/submit',{**me,'answers':answers,'paperId':q['id']})
 def close(self):return self.admin('quiz',{'action':'close','paperId':self.state()['quiz']['paper']['id']})
 def pg(self,url,ctx=None,mobile=False):
  p=new_page(ctx or self.c,mobile)
  p.set_default_timeout(8500)
  p.goto(url.replace('{room}',self.code))
  return p
 def learner(self,browser,base,me=A):
  ctx=browser.new_context(base_url=base,locale='zh-CN',has_touch=True,reduced_motion='reduce')
  p=self.pg('/join?room={room}',ctx,True);p.fill('#name',me['name']);p.fill('#tail',me['tail']);p.click('#enter')
  expect(p.locator('#main')).to_be_visible()
  return p
 def hist(self):return self.get('admin/history',view='index')
@contextmanager
def classroom(showcase=False,engine='chromium',executable=None):
 with fixture(showcase) as base, sync_playwright() as pw:
  assert base.startswith('http://127.0.0.1:')
  options={}
  if executable:options['executable_path']=executable
  b=getattr(pw,engine).launch(**options)
  c=b.new_context(base_url=base,locale='zh-CN',reduced_motion='reduce')
  assert c.request.post('/auth/local',data={'password':'demo'}).ok
  c.set_default_timeout(8500)
  try:yield b,c,base
  finally:b.close()


def check(*cases):
 parser=argparse.ArgumentParser()
 parser.add_argument('--browser',default='chromium')
 parser.add_argument('--executable')
 parser.add_argument('--only',nargs='*')
 args=parser.parse_args()
 with classroom(engine=args.browser,executable=args.executable) as env:
  for case in cases:
   if args.only and case.__name__ not in args.only:continue
   case(*env)
   print('PASS ',case.__name__,flush=True)

def invite(browser, base, room, role='assistant', name='协作老师'):
    """Sign in through the isolated preview's staff selector, never a live account."""
    staff = room.post('teachers', dict(name=name, role=role))['teacher']
    team = room.get('admin/team')
    room.admin('team', dict(members=team['members']+[staff['id']], revision=team['revision']))
    ctx = browser.new_context(base_url=base, locale='zh-CN', reduced_motion='reduce')
    sign_in = ctx.request.post('/auth/local', data={'password':'demo', 'fixtureStaff':staff['id']})
    assert sign_in.ok and sign_in.json()['teacher']['role']==role
    return Room(ctx, code=room.code)
