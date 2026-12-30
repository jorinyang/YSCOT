"""Check draft recovery, stale reviews and the exact excerpts sent to a loopback model."""
import json
from scenario import Room, A, sk, expect, check
from model_fixture import model_fixture


def draft_collision(browser, teacher, base):
    r = Room(teacher)
    r.join(A)
    task = r.tasks()[0]
    r.admin('hw', {'open': True})
    r.work(task['id'], body='示例原稿标记，不应进入审阅日志')
    s = r.state('grading')['submissions'][0]
    r.admin('score', {'key':s['key'], 'score':{'total':12}}, 409)
    p = r.pg('/grader?room={room}')
    p.click('[data-person]:visible')
    p.fill('[data-score-total]', '12')
    p.fill('[data-feedback]', '尚待补充第三条证据')
    p.click('[data-save-draft]')
    expect(p.locator('[data-draft-msg]')).to_contain_text('已暂存到本人账号')
    assert r.state('grading')['submissions'][0]['slot']['draft']['basedOn'] == s['revision']
    p.close()
    p = r.pg('/grader?room={room}')
    p.click('[data-person]:visible')
    p.click('[data-resume]')
    p.click('[data-proceed]')
    expect(p.locator('[data-score-total]')).to_have_value('12')
    expect(p.locator('[data-feedback]')).to_have_value('尚待补充第三条证据')
    # A separate editor confirmed a grade without adopting this draft.
    r.grade(task['id'], points=16)
    r.admin('score', {'key':s['key'], 'revision':s['revision'], 'score':{'total':12}}, 409)
    p.close()
    p = r.pg('/grader?room={room}')
    p.select_option('#gradeFilter','all')
    p.click('[data-person]:visible')
    expect(p.locator('[data-conflict]')).to_be_visible()
    expect(p.locator('[data-resume]')).to_be_disabled()
    assert '尚待补充第三条证据' in p.input_value('[aria-label="可复制的评审草稿"]')
    expect(p.locator('[data-score-total]')).to_have_value('16')
    p.click('[data-forget]')
    p.click('[data-proceed]')
    expect(p.locator('[data-draft-msg]')).to_contain_text('已清除')
    p.fill('[data-score-total]', '17')
    p.click('[data-ovr]')
    expect(p.locator('[data-grade-msg]')).to_contain_text('调整理由')
    p.fill('[data-change-note]', '核实第三条证据')
    p.click('[data-ovr]')
    p.click('[data-proceed]')
    expect(p.locator('[data-grade-msg]')).to_contain_text('已保存')
    log = r.get('admin/reviews.json')['events']
    assert [x['after']['points'] for x in log] == [16,17]
    assert log[1]['before']['points'] == 16 and log[1]['reason'] == '核实第三条证据'
    assert all(x['by']['id'] and x['revision'] for x in log)
    assert '示例原稿标记' not in json.dumps(log, ensure_ascii=False)
    p.close()


def redact_and_compare(browser, teacher, base):
    r = Room(teacher)
    r.join(A)
    with model_fixture() as model:
        r.admin('model', model.config)
        r.bank({'short':[{'q':'分析指标'+str(i), 'ref':'两项分析', 'explanation':'每个维度各五分'} for i in [1,2]]})
        r.publish({'counts':{'short':2},'scores':{'short':10},'mode':'seq'})
        q = r.own()['quiz']
        answers = {a['id']:'示例隐去标记 '+str(i+1) for i,a in enumerate(q['questions'])}
        r.post('quiz/submit',dict(A,answers=answers,paperId=q['id']))
        r.close()
        p = r.pg('/ops?room={room}#quiz/review')
        p.click('#nextQuiz')
        p.locator('[data-quiz-score]').first.fill('8')
        p.locator('[data-quiz-feedback]').first.fill('手写保留')
        p.uncheck('[data-copy-row="1"] [data-include]')
        p.fill('[data-copy-row="2"] [data-copy="answer"]','已遮盖，有效作答')
        p.click('[data-assist]')
        p.wait_for_selector('[data-use="2"]')
        sent = model.seen[-1]
        assert '示例隐去标记' not in json.dumps(sent,ensure_ascii=False)
        assert len(sent['criteria'])==1 and sent['criteria'][0]['no']==2
        assert '已遮盖，有效作答' in json.dumps(sent,ensure_ascii=False)
        p.click('[data-use="2"]')
        expect(p.locator('[data-quiz-score]').last).to_have_value('5')
        p.click('[data-undo-suggestion="2"]')
        expect(p.locator('[data-quiz-score]').last).to_have_value('')
        p.click('[data-adopt]')
        expect(p.locator('[data-quiz-score]').first).to_have_value('8')
        expect(p.locator('[data-quiz-feedback]').first).to_have_value('手写保留')
        expect(p.locator('[data-quiz-score]').last).to_have_value('5')
        before = r.admin('quiz/student',{'key':sk(A)})
        assert before['pending'] and before['items'][1]['userAnswer'] == '示例隐去标记 2'
        p.click('#reviewSave')
        expect(p.locator('#examPending')).to_have_text('0')
        after = r.admin('quiz/student',{'key':sk(A)})
        assert after['score']==13 and after['items'][0]['feedback']=='手写保留'
        log = r.get('admin/reviews.json')['events']
        assert log[-1]['suggestions']==[dict(no=2,score=5,adopted=True)]
        assert '示例隐去标记' not in json.dumps(log,ensure_ascii=False)
        p.close()


if __name__=='__main__':
    check(draft_collision, redact_and_compare)
