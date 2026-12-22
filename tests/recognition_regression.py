"""Run the actual worker-based browser app on private, labeled test photographs.

Usage: python tests/recognition_regression.py /path/to/fixtures
Optional: CHROMIUM_EXECUTABLE=/path/to/chromium
Install Playwright and Chromium separately. No photos are included in the repo.
"""
import base64, functools, http.server, json, os, pathlib, sys, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(sys.argv[1])
ANGLE = [
    (0,0,'Cherry Blossom',6),(1,0,'Maple',2),(2,0,'Maple',4),(3,0,'Maple',8),
    (0,1,'Cherry Blossom',2),(1,1,'Maple',5),(2,1,'Royal Poinciana',7),
    (0,2,'Willow',6),(1,2,'Tulip Poplar',1),(2,2,'Jacaranda',8),(3,2,'Jacaranda',3),
    (1,3,'Tulip Poplar',5),
]
ALIGNED = [
    (0,1,'Maple',1),(1,1,'Maple',2),(2,1,'Tulip Poplar',1),
    (3,1,'Maple',4),(4,1,'Maple',5),(5,1,'Maple',8),
    (1,0,'Tulip Poplar',5),(2,0,'Jacaranda',3),
    (2,2,'Cherry Blossom',2),(5,2,'Royal Poinciana',7),
]
FIVE = [(0,0,"Maple",5),(1,0,"Cherry Blossom",6),(2,0,"Cherry Blossom",2),
        (0,1,"Willow",6),(1,1,"Royal Poinciana",7)]
CASES = [
    ('angled-front-card-only.jpeg', ANGLE, 'review', True),
    ('angled-zero-cards.jpeg', ANGLE, 'review', True),
    ('aligned-clipped.jpeg', ALIGNED, 'review', False),
    ('aligned-clear.jpeg', ALIGNED, 'ready', False),
    ('scattered.jpeg', None, 'retake', False),
]
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),
    functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        opts=dict(headless=True,args=['--no-sandbox','--disable-gpu','--disable-software-rasterizer','--use-gl=disabled','--no-zygote'])
        if os.environ.get('CHROMIUM_EXECUTABLE'):
            opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
        browser=p.chromium.launch(**opts)
        page=browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function('window.ready === true', timeout=60000)
        for filename, expected, quality, recovered in CASES:
            src='data:image/jpeg;base64,'+base64.b64encode((FIXTURES/filename).read_bytes()).decode()
            result=page.evaluate('(src)=>run(src)',src)
            assert result['quality']['status']==quality, (filename,result['quality'])
            assert bool(result.get('recovered'))==recovered, (filename,'unexpected recovery path')
            if expected is not None:
                actual=[(*c['grid'],c['species'],c['value']) for c in result['cards']]
                assert sorted(actual)==sorted(expected),(filename,actual,expected)
                assert page.locator('#confirm').is_enabled(), (filename,'cannot confirm valid board')
            else:
                assert page.locator('#confirm').is_disabled(), (filename,'retake must not pass unreviewed')
            print(filename, len(result['cards']), quality, round(result['timing']['fullMs']/1000,2),'seconds',flush=True)
        # Test the same perspective photo at three input resolutions: the first
        # previously relied on a single corner digit, the latter two missed cards.
        filename = 'five-card-repeat.jpeg'
        src='data:image/jpeg;base64,'+base64.b64encode((FIXTURES/filename).read_bytes()).decode()
        for limit in [1500, 1200, 1000]:
            result=page.evaluate('([src, limit])=>run(src,limit)',[src,limit])
            actual=[(*c['grid'],c['species'],c['value']) for c in result['cards']]
            assert sorted(actual)==sorted(FIVE),(filename,limit,actual,FIVE)
            assert page.locator('#confirm').is_enabled(), (filename,limit,'cannot confirm')
            if limit<1500:
                assert result.get('recoveryMethod')=='zoom', (filename,limit,'expected zoom recovery')
                assert result['quality']['status']=='review'
            else:
                two=next(c for c in result['cards'] if c['species']=='Cherry Blossom' and c['value']==2)
                assert two.get('numberRefined') and two['votes'].count(2)>=3,two
            print(filename,limit,len(result['cards']),result['quality']['status'],round(result['timing']['fullMs']/1000,2),'seconds',flush=True)
        # Distant board in a cluttered photo with a large unrelated blue region
        # and a rotated lower card. Recovery should anchor to detected cards.
        filename='five-card-distant.jpeg'
        src='data:image/jpeg;base64,'+base64.b64encode((FIXTURES/filename).read_bytes()).decode()
        result=page.evaluate('(src)=>run(src)',src)
        actual=[(*c['grid'],c['species'],c['value']) for c in result['cards']]
        assert sorted(actual)==sorted(FIVE),(filename,actual,FIVE)
        assert result['quality']['status']=='review' and page.locator('#confirm').is_enabled()
        print(filename,len(result['cards']),result['quality']['status'],round(result['timing']['fullMs']/1000,2),'seconds',flush=True)
        # Simulate a failed partial scan so the manual-correction guard has a direct test.
        page.evaluate("""() => {original={quality:{status:'retake',incomplete:true,reasons:['Incomplete scan']},timing:{endToEndMs:1000}};cards=[{species:'Maple',value:1,grid:[0,0],id:'a'}];history=[];confirmed=false;document.querySelector('#report').hidden=false;render()}""")
        assert page.locator('#physicalCount').is_visible()
        assert page.locator('#confirm').is_disabled()
        page.locator('#physicalCount').fill('12')
        assert page.locator('#confirm').is_disabled()
        page.evaluate("""() => {history.push([]);cards.push({species:'Maple',value:2,grid:[1,0],id:'b'});render()}""")
        assert page.locator('#confirm').is_disabled()
        page.locator('#physicalCount').fill('2')
        assert page.locator('#confirm').is_enabled()
        print('PASS: incomplete scan requires matching actual card count',flush=True)
        browser.close()
finally:
    server.shutdown()
