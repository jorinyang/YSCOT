"""Live cards, withdrawal and real wall-clock pause/resume in an isolated class."""
from scenario import A,Room,check,expect
from ui_smoke import fits
from time import monotonic,sleep
import re


def actual_clock(browser,teacher,base):
    r=Room(teacher)
    r.join(A)
    control=r.pg('/ops?room={room}#workshop')
    remote=r.pg('/remote?room={room}',mobile=True)
    remote.click('[data-pad=work]')
    remote.click('#work [data-view=workshop]')
    wall=r.pg('/screen?room={room}')
    expect(wall.locator('#workshopView')).to_be_visible()
    expect(control.locator('#wsTimer')).to_have_text('未开始')
    control.fill('#wsMin','1')
    control.click('#wsStart')
    expect(remote.locator('#clock')).not_to_have_text('--:--')
    first=r.own()['timer']
    assert first['running'] and first['duration']==60000
    expect(wall.locator('#wsStatus')).to_contain_text('进行中')
    remote.click('#wsPause')
    expect(remote.locator('#clockLabel')).to_have_text('已暂停')
    paused=r.state()['timer']
    assert paused['status']=='paused' and 0<paused['remaining']<60000
    r.admin('timer',dict(action='reset',revision=first['revision']),409)
    start=monotonic()
    expect(control.locator('#wsTimer')).to_contain_text('已暂停')
    expect(wall.locator('#wsStatus')).to_have_text('已暂停')
    assert wall.locator('#wsClock').inner_text()==remote.locator('#clock').inner_text()
    frozen=remote.locator('#clock').inner_text()
    fits(remote)
    sleep(max(0,20-(monotonic()-start)))
    assert remote.locator('#clock').inner_text()==frozen
    assert r.own()['timer']['remaining']==paused['remaining']
    second=monotonic()
    control.click('#wsPause')
    expect(control.locator('#wsTimer')).to_contain_text('进行中')
    continued=r.own()['timer']
    assert paused['remaining']-3000 <=continued['remaining']<=paused['remaining']
    print('Paused 20 s / retained ms / resumed ms',paused['remaining'],continued['remaining'],flush=True)
    timeout=continued['remaining']+10000
    expect(remote.locator('#clockLabel')).to_have_text('时间到',timeout=timeout)
    assert monotonic()-second>=paused['remaining']/1000-2
    expect(wall.locator('#wsStatus')).to_have_text('时间到')
    expect(wall.locator('#wsClock')).to_have_text('00:00')
    expect(control.locator('#wsTimer')).to_contain_text('时间到')
    for t in [r.state()['timer'],r.state('remote')['timer'],r.get('screen')['timer'],r.own()['timer']]:
        assert not t['running'] and t['status']=='finished'
    control.click('#wsStart')
    expect(control.locator('#wsTimer')).to_contain_text('进行中')
    # Confirm from the controller after it has seen the new cycle. A stale
    # revision must never erase a timer another teacher just restarted.
    expect(remote.locator('#clockLabel')).to_have_text('进行中')
    remote.click('#wsReset')
    remote.click('[data-ok]')
    expect(wall.locator('#wsClock')).to_have_text('--:--',timeout=8000)
    for p in [remote,wall,control]:p.close()


def active_cards(browser,teacher,base):
    r=Room(teacher)
    p=r.pg('/ops?room={room}#workshop')
    l=r.learner(browser,base)
    r.admin('workshop',dict(open=True))
    l.evaluate('refresh()')
    expect(l.locator('#wsCard')).to_contain_text('等待讲师推送')
    assert 'T1 活动策划方案' not in l.locator('body').inner_text()
    p.fill('#cardTheme','计算到场率')
    p.fill('#cardContent','先核对签到人数')
    p.click('#cardAdd')
    p.click('[data-card-op=push]')
    expect(p.locator('#wsState')).to_have_text('已推送')
    l.evaluate('refresh()')
    expect(l.locator('#activeCard')).to_contain_text('计算到场率')
    assert r.get('screen')['activeCardData']['theme']=='计算到场率'
    p.click('[data-card-op=delete]')
    p.click('[data-ok]')
    expect(p.locator('#wsState')).to_have_text('未推送')
    l.evaluate('refresh()')
    expect(l.locator('#wsCard')).to_be_hidden()
    assert r.own()['card'] is None and not r.state('remote')['config']['workshopOpen']
    assert not r.get('screen')['activeCardData']
    p.close()
    l.context.close()
    for which in ['custom','old','sample']:
        if which=='sample':
            code=r.post('rooms/create',dict(title='显式示例课',sample=True))['code']
            t=Room(teacher,code=code)
            assert len(t.state()['cards'])==6
        elif which=='custom':
            t=Room(teacher)
            t.tasks()
        else:t=Room(teacher,code='K7P2')
        t.join(A)
        added=t.admin('cards',dict(action='add',theme='取数'))
        item=added['list'][-1]['id']
        for action in ['withdraw','delete']:
            t.admin('cards',dict(action='push',id=item))
            assert t.own()['card']['theme']=='取数'
            t.admin('cards',dict(action=action,id=item))
            assert t.own()['card'] is None and not t.own()['workshopOpen']
            assert not t.get('screen')['activeCardData'] and not t.state('remote')['config']['activeCard']
    x=Room(teacher)
    x.admin('buzz',dict(action='enable'))
    x.admin('buzz',dict(action='start'))
    current=next(c for c in x.get('rooms')['rooms'] if c['code']==x.code)
    assert current['active'] and current['live']==['抢答']
    x.admin('buzz',dict(action='disable'))
    x.join(A)
    task=x.tasks()[0]
    x.admin('hw',dict(open=True))
    x.work(task['id'])
    current=next(c for c in x.get('rooms')['rooms'] if c['code']==x.code)
    assert not current['active'] and current['collecting'] and current['grading']==1


if __name__=='__main__':
    check(actual_clock,active_cards)
