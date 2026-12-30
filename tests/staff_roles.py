"""Normal invited accounts in the local preview, real directory and server policy."""
from scenario import Room, expect, invite, check, A


def responsibilities(browser, teacher, base):
    r = Room(teacher, '岗位体验课')
    r.join(A)
    a = invite(browser, base, r)
    v = invite(browser, base, r, 'viewer', '观摩讲师')
    for staff, role in ((a,'assistant'),(v,'viewer')):
        assert staff.get('rooms')['rooms'][0]['role']==role
        assert staff.get('report')['role']==role
        for route in ('room/library', 'admin/state','admin/team','report.csv'):
            url = staff.path(route, {'view':'settings'})
            assert staff.api.get(url).status==403, (role, route)
    assert v.api.get(v.path('admin/state')).status==403
    assert a.state()['role']=='assistant'
    a.admin('reset', {'scope':'groups'}, 403)
    a.admin('student', {'action':'clear'}, 403)
    a.post('room/upload', {}, 403)
    a.admin('poll', dict(question='开场练习', options=['一','二'], action='start'))
    assert r.state()['poll']['active']
    a.admin('poll', dict(action='stop'))
    w = v.pg('/home', mobile=True)
    expect(w.locator('#roomTbl .row-actions a').first).to_have_text('查看报告')
    w.locator('#roomTbl .row-actions a').first.click()
    w.wait_for_url('**/report?room='+r.code)
    expect(w.locator('#opsLink')).to_be_hidden()
    for path in ('/ops?room=', '/grader?room=', '/room-setup?code='):
        w.goto(path+r.code)
        w.wait_for_url('**/report?room='+r.code)
    w.goto('/flow?room='+r.code+'#exam/3')
    expect(w.locator('#openStep')).to_have_attribute('href','/report?room='+r.code)
    w.goto('/flow?room='+r.code+'#model/1')
    expect(w.locator('#openStep')).to_contain_text('查看报告')
    p = a.pg('/room-setup?code={room}')
    p.wait_for_url('**/room?code='+r.code)
    expect(p.locator('#setupLink')).to_be_hidden()
    p.goto('/flow?room='+r.code+'#model/1')
    expect(p.locator('#detail')).to_contain_text('请联系本场负责人配置')
    p.goto('/ops?room='+r.code+'#groups')
    expect(p.locator('#resetGroups')).to_be_disabled()
    expect(p.locator('#addGroup')).to_be_enabled()
    p.click('[data-zone=students]')
    p.fill('#rosterFilter', '学员')
    expect(p.locator('#clearStudents')).to_be_disabled()
    expect(p.locator('#studentsBox [data-del]').first).to_be_disabled()
    p.click('[data-zone=workshop]')
    expect(p.locator('#matFile')).to_be_disabled()
    expect(p.locator('#matLibrary')).to_be_hidden()
    expect(p.locator('#matSend')).to_be_enabled()
    expect(p.locator('#matWithdraw')).to_be_enabled()
    p.evaluate('refresh()')
    expect(p.locator('#resetGroups')).to_be_disabled()
    p.goto('/ops?room='+r.code+'#model')
    expect(p.locator('#mdSave')).to_be_disabled()
    expect(p.locator('#mdStat')).to_contain_text('负责人')
    m = r.pg('/ops?room={room}#groups')
    expect(m.locator('#resetGroups')).to_be_enabled()
    expect(m.locator('#matFile')).to_be_enabled()
    m.close()
    team = r.get('admin/team')
    r.admin('team', dict(members=[], revision=team['revision']))
    assert not v.get('rooms')['rooms'] and not a.get('rooms')['rooms']
    assert a.api.get(a.path('admin/state')).status==403
    assert v.api.get(v.path('report')).status==403
    a.c.close()
    v.c.close()


if __name__=='__main__':
    check(responsibilities)
