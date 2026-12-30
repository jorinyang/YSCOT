"""Local Chat Completions double. Its responses are synthetic and never connect to a provider."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading

ASSIGNMENT = {
    'title': '设计一次演练', 'scenario': '组织同伴演练课程方法',
    'goal':'能独立组织练习', 'reference':'讲师示例仅供复核',
    'requirements': ['写清对象与目的', '给出验证依据'], 'deliverable': '演练方案',
    'acceptance': '可由另一位同事复现', 'rubric': [
        {'t': '目标', 'pts': 6, 'desc': '对象和任务明确'}, {'t': '方法', 'pts': 8, 'desc': '能复现'},
        {'t': '验证', 'pts': 6, 'desc': '有反馈指标'}
    ]}
QUESTIONS = {
    'choice': {'q': '应该先确定什么', 'options': ['目标','字体','颜色','纸张'], 'answer':'A', 'explanation':'先对齐目标'},
    'judge': {'q': '提交前应当复核', 'answer':'对', 'explanation':'确保操作可复现'},
    'blank': {'q': '演练应有明确的____', 'answer':'目标', 'explanation':'行动依据'},
    'short': {'q': '如何验证演练结果', 'ref':'同伴复现并记录结果', 'explanation':'方法、证据各一半'}}


@contextmanager
def model_fixture():
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            assert self.path == '/v1/chat/completions'
            assert self.headers.get('Authorization') == 'Bearer local-test-only'
            assert data['model'] == self.server.expected_model
            self.server.calls.append(data['model'])
            content = 'OK'
            if '讲课大纲' in data['messages'][-1]['content']:
                content = '# 课堂示例\n## 热身\n- 目标\n- 成果'
            if '宣传页文案' in data['messages'][-1]['content']:
                content = '标题：课程示例\n介绍：开始演练\n模块：明确目标\n- 反馈'
            assert 'thinking' not in data and 'reasoning_effort' not in data
            if 'response_format' in data:
                request = json.loads(data['messages'][-1]['content'])
                self.server.seen.append(request)
                kind = request['kind']
                if kind == 'assignment':
                    answer = ASSIGNMENT
                elif kind == 'question-check':
                    answer = {'items':[{'no':x['no'],'reason':'再算一遍得到该结果',
                                         'answer':x['options'][1] if x['type']=='choice' else '对',
                                         'issue':'',**({'alignment':'冲突','basis':'原始数据表明应选择另一组'} if 'material' in request else {})} for x in request['questions']]}
                elif kind == 'practice':
                    answer = {'materials':[{'title':f'素材{i}', 'content':'课堂资料'} for i in range(4)],
                              'homework':[dict(ASSIGNMENT, title=f'作业{i}') for i in range(6)]}
                elif kind == 'questions':
                    answer = {t: [dict(x, q=x['q']+' '+str(i+1)) for i in range(request['counts'][t])]
                              for t,x in QUESTIONS.items()}
                    if request.get('targets'):
                        topics = [t['label'] for t in request['targets'] for _ in range(t['count'])]
                        for i, row in enumerate(x for batch in answer.values() for x in batch):
                            row.update(topic=topics[i],quote=request['source'][:7],citation='模型杜撰出处')
                            if i==0 and self.server.mode=='misquote':
                                row.update(topic='范围外',quote='原文中不存在的句子')
                else:
                    answer = {'items': [{'no': r['no'],'score':round(r['max']*0.5,1),'reason':'证据清楚，补充结果',
                                         'parts':[dict(name='依据',max=r['max'],earned=round(r['max']*0.5,1))],
                                         'evidence':(r.get('answer') or request.get('content',''))[:16]}
                                        for r in request['criteria']], 'feedback':'请补充复现记录。'}
                if self.server.mode == 'disagreement':
                    answer['items'][0].update(score=0, evidence='未出现的句子')
                if self.server.mode == 'missing':
                    answer['items'].pop()
                if self.server.mode == 'excess':
                    answer['items'][0]['score'] = 9999
                if self.server.mode == 'wrong count' and kind == 'questions':
                    answer['choice'].pop()
                if self.server.mode == 'delay':
                    self.server.waiting.set()
                    self.server.resume.wait(timeout=8)
                content = json.dumps(answer, ensure_ascii=False)
            if self.server.mode == 'empty':
                content = '  '
            if self.server.mode in ('bad', 'bad-once'):
                content = 'incomplete {'
                if self.server.mode == 'bad-once':
                    self.server.mode = 'good'
            if self.server.mode == 'unavailable':
                self.send_error(503)
                return
            stop = 'length' if self.server.mode == 'truncated' else 'stop'
            payload = json.dumps({'choices':[{'finish_reason':stop,'message':{'content':content}}]}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    with ThreadingHTTPServer(('127.0.0.1',0), Handler) as model:
        model.mode = 'good'
        model.expected_model = 'studio-test'
        model.seen = []
        model.calls = []
        model.waiting = threading.Event()
        model.resume = threading.Event()
        model.config = {'baseUrl':'http://127.0.0.1:%d/v1' % model.server_port,
                        'apiKey':'local-test-only','model':'studio-test'}
        t = threading.Thread(target=model.serve_forever, daemon=True)
        t.start()
        try:
            yield model
        finally:
            model.resume.set()
            model.shutdown()
            t.join(timeout=4)
