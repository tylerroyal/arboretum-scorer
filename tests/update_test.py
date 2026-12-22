"""Simulate a previously installed app and verify the online updater works.
Usage: python tests/update_test.py /path/to/old-v0.4.0-app
Optional CHROMIUM_EXECUTABLE. No private photos or game state required.
"""
import json, functools, http.server, os, pathlib, sys, tempfile, threading
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
OLD=pathlib.Path(sys.argv[1]).resolve()
VERSION=json.loads((ROOT/'release.json').read_text())['version']
parts=VERSION.split('.'); NEXT='.'.join(parts[:2]+[str(int(parts[2])+1)])
with tempfile.TemporaryDirectory() as tmp:
    mount=pathlib.Path(tmp)/'arboretum-scorer';mount.symlink_to(OLD,target_is_directory=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=tmp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/arboretum-scorer/'
    with sync_playwright() as p:
        opts=dict(headless=True,args=['--no-sandbox','--disable-gpu','--disable-software-rasterizer','--use-gl=disabled','--no-zygote'])
        if os.environ.get('CHROMIUM_EXECUTABLE'):opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
        browser=p.chromium.launch(**opts);context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        page=context.new_page();page.goto(url)
        page.wait_for_function("document.querySelector('#offline').textContent==='Offline ready'",timeout=60000)
        assert 'v0.4.0' in page.locator('.build').inner_text()
        page.evaluate("caches.open('another-app-cache')")
        context.set_offline(True);page.reload()
        page.wait_for_function('window.ready===true',timeout=60000)
        assert 'v0.4.0' in page.locator('.build').inner_text()
        context.set_offline(False)
        # Publish the new version while the old cached app still controls the tab.
        mount.unlink();mount.symlink_to(ROOT,target_is_directory=True)
        page.goto(url+'update.html?check=1')
        page.locator('#install').wait_for();page.wait_for_function("!document.querySelector('#install').disabled")
        assert ('v'+VERSION) in page.locator('#message').inner_text()
        page.locator('#install').click()
        page.wait_for_url('**/?updated='+VERSION,timeout=120000)
        page.wait_for_function("document.querySelector('#offline').textContent==='Offline ready'",timeout=60000)
        assert ('v'+VERSION) in page.locator('.build').inner_text()
        assert page.evaluate('VERSION')==VERSION
        assert 'another-app-cache' in page.evaluate('caches.keys()')
        assert 'arboretum-scan-lab-0.4.0' not in page.evaluate('caches.keys()')
        # Confirm a fresh offline navigation uses the new bundle.
        context.set_offline(True);page.close();page=context.new_page();page.goto(url)
        page.wait_for_function("window.ready===true && document.querySelector('#offline').textContent==='Offline ready'",timeout=60000)
        assert ('v'+VERSION) in page.locator('.build').inner_text() and page.evaluate('VERSION')==VERSION
        context.set_offline(False)
        # A later release produces an actionable notice without an automatic reload.
        page.route('**/release.json?check=*',lambda r:r.fulfill(json={'version':NEXT}))
        page.evaluate('checkRelease()');page.locator('#updateNotice').wait_for(state='visible')
        assert NEXT in page.locator('#updateNotice').inner_text() and page.evaluate('VERSION')==VERSION
        browser.close()
    server.shutdown()
print(f'PASS: stale v0.4.0 offline app updated to v{VERSION}; new app cold-loads offline and unrelated cache survives.')
