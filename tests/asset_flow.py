"""Cross-room asset references, independent projections and learner releases."""
from scenario import Room, check, expect, A


def use_asset(browser, teacher, base):
    a = Room(teacher, '杭州专场')
    b = Room(teacher, '宁波专场')
    p = a.pg('/room-setup?code={room}')
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.check('#toScreen')
    p.set_input_files('#htmlFile', dict(name='随堂实验.html', mimeType='text/html', buffer=b'<h2>Lab</h2>'))
    expect(p.locator('#htmlList')).to_contain_text('随堂实验.html')
    a.join(A)
    b.join(A)
    p.goto('/ops?room='+a.code+'#workshop')
    p.click('#matLink')
    p.fill('[data-name=name]', '实践资源')
    p.fill('[data-name=url]', 'https://example.org/asset')
    p.click('[data-ok]')
    expect(p.locator('#matList')).to_contain_text('实践资源')
    p.locator('[data-matpick]').evaluate_all('els=>els.forEach(x=>x.click())')
    p.click('#matSend')
    p.click('[data-ok]')
    expect(p.locator('#matBatchMsg')).to_contain_text('可见 2 份')
    original = a.own()['materials']
    assert len(original) == 2
    stale = b.get('room/library')
    p.goto('/room-setup?code='+b.code)
    p.click('#openAssetLibrary')
    p.fill('[data-asset-search]', a.code)
    expect(p.locator('[data-reference]')).to_have_count(2)
    p.locator('[data-reference]').first.check()
    p.locator('[data-reference]').last.check()
    p.click('[data-bring]')
    expect(p.locator('#htmlList')).to_contain_text('随堂实验.html')
    assert not b.state()['courseFiles'] and not b.own()['materials']
    b.post('room/library', dict(action='reference', revision=stale['revision'], selected=[stale['rows'][0]['token']]), 409)
    p.click('[data-organize]')
    p.fill('[data-name=name]', '本地实验.html')
    p.select_option('[data-name=projection]', 'on')
    p.click('[data-ok]')
    expect(p.locator('#htmlList')).to_contain_text('本地实验.html')
    assert b.state()['courseFiles'][0]['name'] == '本地实验.html'
    assert a.state()['courseFiles'][0]['name'] == '随堂实验.html'
    p.goto('/ops?room='+b.code+'#workshop')
    link = p.locator('.mat-row').filter(has_text='实践资源')
    link.locator('[data-mrename]').click()
    p.fill('[data-name=name]', '补充练习')
    p.click('[data-ok]')
    link = p.locator('.mat-row').filter(has_text='补充练习')
    link.locator('[data-matpick]').check()
    p.click('#matSend')
    p.click('[data-ok]')
    expect(p.locator('#matBatchMsg')).to_contain_text('可见 1 份')
    assert [f['name'] for f in b.own()['materials']] == ['补充练习']
    link.locator('[data-matpick]').check()
    p.click('#matWithdraw')
    p.click('[data-ok]')
    expect(p.locator('#matBatchMsg')).to_contain_text('可见 0 份')
    assert not b.own()['materials'] and a.own()['materials'] == original
    link.locator('[data-mdel]').click()
    expect(p.locator('.gtsc-text')).to_contain_text(a.code)
    p.click('[data-ok]')
    expect(link).to_have_count(0)
    p.click('#matLibrary')
    p.click('[data-library-tab=current]')
    expect(p.locator('[data-references]')).to_contain_text('本地实验')
    p.click('[data-library-tab=retired]')
    expect(p.locator('[data-references]')).to_contain_text('补充练习')
    expect(p.locator('[data-reference]')).to_have_count(0)
    p.click('[data-library-tab=batches]')
    expect(p.locator('[data-references] .asset-row')).to_have_count(2)
    expect(p.locator('[data-references]')).to_contain_text('撤回')
    assert a.own()['materials'] == original and not errors, errors
    p.close()


if __name__ == '__main__':
    check(use_asset)
