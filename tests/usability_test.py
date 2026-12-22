"""Browser interaction tests for the mobile-first score/review workflow.
Run with python tests/usability_test.py, optionally CHROMIUM_EXECUTABLE and
ARBORETUM_TEST_PHOTO for a real private aligned-board scan. No images committed.
"""
import os, threading, http.server, functools, pathlib, tempfile
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
fixture=[
 ('Maple',1,0,1),('Maple',2,1,1),('Tulip Poplar',1,2,1),('Maple',4,3,1),
 ('Maple',5,4,1),('Maple',8,5,1),('Tulip Poplar',5,1,0),('Jacaranda',3,2,0),
 ('Cherry Blossom',2,2,2),('Royal Poinciana',7,5,2)]
with tempfile.TemporaryDirectory() as tmp:
 (pathlib.Path(tmp)/'arboretum-scorer').symlink_to(root,target_is_directory=True)
 server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=tmp))
 threading.Thread(target=server.serve_forever,daemon=True).start()
 url=f'http://127.0.0.1:{server.server_port}/arboretum-scorer/'
 with sync_playwright() as p:
  opts=dict(headless=True,args=['--no-sandbox','--disable-gpu','--disable-software-rasterizer','--use-gl=disabled','--no-zygote'])
  if os.environ.get('CHROMIUM_EXECUTABLE'):opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
  browser=p.chromium.launch(**opts)
  context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,device_scale_factor=2,has_touch=True)
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(url);page.wait_for_function('window.ready===true',timeout=60000);page.wait_for_function("document.querySelector('#offline').textContent==='Offline ready'",timeout=60000)
  def snapshot(name):
   if os.environ.get('ARBORETUM_TEST_SCREENSHOTS'):
    page.screenshot(path=str(pathlib.Path(os.environ['ARBORETUM_TEST_SCREENSHOTS'])/(name+'.png')))
  def fake_board():
   page.evaluate("""(f)=>{clearBoard();original={quality:{status:'ready',reasons:[]},timing:{endToEndMs:1000}};cards=f.map(([species,value,x,y],i)=>({species,value,grid:[x,y],id:String(i)}));showStage('review');render()}""",fixture)
  def no_overflow():
   assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'horizontal document overflow'
  def dock_visible(selector):
   assert page.locator(selector).is_visible()
   assert page.locator(selector).evaluate('(e)=>{const r=e.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=0}')
  assert page.locator('#start').is_visible() and page.locator('#report').is_hidden()
  snapshot('start')
  photo=os.environ.get('ARBORETUM_TEST_PHOTO')
  if photo:
   page.locator('#fileInput').set_input_files(photo)
   page.locator('#report').wait_for(state='visible',timeout=120000)
   assert page.locator('#stats').inner_text().startswith('10 cards')
  else:fake_board()
  no_overflow();dock_visible('#confirm');assert page.locator('#start').is_hidden() and page.locator('#scoring').is_hidden()
  snapshot('review')
  page.locator('#photoTab').click();assert page.locator('.photo-panel').is_visible() and page.locator('.board-panel').is_hidden()
  if photo:
   # Real photo taps should only open the detection which contains the tapped point.
   xy=page.evaluate("""()=>{let c=cards.find(c=>c.species==='Maple'&&c.value===5),el=$('photo'),r=el.getBoundingClientRect();return {x:r.left+c.center[0]*r.width/el.width,y:r.top+c.center[1]*r.height/el.height}}""")
   page.mouse.click(xy['x'],xy['y']);assert page.locator('#editor').is_visible()
   assert page.get_by_role('button',name='Value 5').get_attribute('aria-pressed')=='true';page.locator('#cancelEdit').click()
  page.locator('#boardTab').click();assert page.locator('.board-panel').is_visible()
  page.get_by_role('button',name='Maple 5 column 5 row 2').click()
  assert page.locator('#editor').is_visible() and page.locator('#editor').evaluate('(d)=>d.open')
  assert page.get_by_role('button',name='Value 5').get_attribute('aria-pressed')=='true'
  # The editor opens near the tapped card and stays completely on-screen.
  def anchored(cell):
   r=page.locator('#editor').bounding_box();c=cell.bounding_box()
   viewport=page.viewport_size
   assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=viewport['width']+1 and r['y']+r['height']<=viewport['height']+1,(r,viewport)
   gap=max(r['x']-c['x']-c['width'],c['x']-r['x']-r['width'],r['y']-c['y']-c['height'],c['y']-r['y']-r['height'],0)
   assert gap<=12,(r,c,gap)
  anchored(page.locator('#grid [data-grid="4,1"]'))
  assert page.locator('#speciesChoices').is_hidden()
  page.locator('#chooseSpecies').click();assert page.locator('#speciesChoices').is_visible();anchored(page.locator('#grid [data-grid="4,1"]'))
  page.locator('#speciesChoices').get_by_role('button',name='Maple').click();assert page.locator('#speciesChoices').is_hidden()
  snapshot('edit')
  page.get_by_role('button',name='Value 3').click();page.locator('#saveCard').click()
  assert page.locator('#editor').is_hidden();assert page.get_by_role('button',name='Maple 3 column 5 row 2').is_visible()
  page.locator('#undo').click();assert page.get_by_role('button',name='Maple 5 column 5 row 2').is_visible()
  # Cancel is non-destructive, and add uses a real board position.
  page.get_by_role('button',name='Maple 5 column 5 row 2').click();page.get_by_role('button',name='Value 3').click();page.locator('#cancelEdit').click()
  assert page.get_by_role('button',name='Maple 5 column 5 row 2').is_visible()
  # A cancelled move preserves both position and any unsaved changes.
  page.get_by_role('button',name='Maple 5 column 5 row 2').click();page.locator('#moveCard').click()
  assert page.locator('#editor').is_hidden() and page.locator('#confirm').is_disabled()
  page.locator('#add').click();assert page.get_by_role('button',name='Maple 5 column 5 row 2').is_visible()
  page.locator('#add').click();page.locator('#grid [data-grid="0,0"]').click()
  page.locator('#speciesChoices').get_by_role('button',name='Oak').click();page.get_by_role('button',name='Value 3').click();page.locator('#saveCard').click()
  assert page.locator('#stats').inner_text().startswith('11 cards')
  page.get_by_role('button',name='Oak 3 column 1 row 1').click();page.locator('#moveCard').click()
  assert page.locator('#editor').is_hidden() and page.locator('#confirm').is_disabled()
  page.locator('#grid [data-grid="0,2"]').click();assert page.locator('#editor').is_visible();page.locator('#saveCard').click()
  assert page.get_by_role('button',name='Oak 3 column 1 row 3').is_visible()
  page.get_by_role('button',name='Oak 3 column 1 row 3').click();page.locator('#remove').click();assert page.locator('#stats').inner_text().startswith('10 cards')
  page.locator('#confirm').click();assert page.locator('#scoring').is_visible() and page.locator('#report').is_hidden()
  assert page.locator('#scoreTotal').inner_text()=='0'
  page.get_by_role('checkbox',name='Maple',exact=True).check();assert page.locator('#scoreTotal').inner_text()=='5'
  page.get_by_role('checkbox',name='Tulip Poplar',exact=True).check();assert page.locator('#scoreTotal').inner_text()=='9'
  page.get_by_role('button',name='View Tulip Poplar path').click();assert page.locator('.mini-active').count()==3
  assert page.locator('#pathPreview').evaluate("(e)=>e.parentElement.classList.contains('score-row')")
  snapshot('score')
  page.locator('#allRights').click();assert page.locator('#scoreTotal').inner_text()=='9'
  page.locator('#clearRights').click();assert page.locator('#scoreTotal').inner_text()=='0'
  page.get_by_role('checkbox',name='Maple',exact=True).check();page.get_by_role('checkbox',name='Tulip Poplar',exact=True).check()
  page.locator('#editBoard').click();assert page.locator('#report').is_visible()
  page.get_by_role('button',name='Maple 5 column 5 row 2').click();page.get_by_role('button',name='Value 3').click();page.locator('#saveCard').click()
  page.locator('#confirm').click();assert page.locator('#scoreTotal').inner_text()=='8'
  page.locator('#editBoard').click();page.locator('#undo').click();page.locator('#confirm').click();assert page.locator('#scoreTotal').inner_text()=='9'
  dock_visible('#recordScore');no_overflow()
  page.set_viewport_size({'width':844,'height':390});no_overflow();dock_visible('#recordScore');snapshot('landscape')
  page.locator('#editBoard').click()
  target=page.locator('#grid [data-grid="4,1"]');target.click();anchored(target)
  page.locator('#cancelEdit').click();page.locator('#confirm').click()
  page.locator('#playerName').fill('Tyler');page.locator('#recordScore').click();assert page.locator('#gameResults').is_visible()
  assert 'Tyler' in page.locator('#playerResults').inner_text() and '9 pts' in page.locator('#playerResults').inner_text()
  page.locator('#nextScan').click();assert page.locator('#start').is_visible() and page.locator('#gameNav').is_visible()
  page.locator('#gameNav').click();assert page.locator('#gameResults').is_visible()
  page.locator('#nextScan').click();fake_board();page.locator('#gameNav').click();assert page.locator('#resumeBoard').is_visible()
  page.locator('#resumeBoard').click();assert page.locator('#report').is_visible()
  # The previous release's incomplete scan safeguard stays intact.
  page.evaluate("""()=>{original.quality={status:'retake',incomplete:true,reasons:['Incomplete scan']};history=[];render()}""")
  assert page.locator('#confirm').is_disabled()
  page.locator('#physicalCount').fill('12');assert page.locator('#confirm').is_disabled()
  page.locator('#physicalCount').fill('10');assert page.locator('#confirm').is_enabled()
  # Offline cold-load and no persistence.
  context.set_offline(True);page.close();page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url);page.wait_for_function('window.ready===true',timeout=60000)
  assert page.locator('#start').is_visible() and page.locator('#gameNav').is_hidden()
  if photo:
   page.locator('#fileInput').set_input_files(photo);page.locator('#report').wait_for(state='visible',timeout=120000)
   page.locator('#confirm').click();page.locator('#allRights').click();assert page.locator('#scoreTotal').inner_text()=='9'
  assert not errors,errors
  print('PASS: scan, review, anchored edit, species picker, cancel, add, move, remove, undo, score, path preview, results, incomplete scan safeguard and offline cold load.',flush=True)
  browser.close()
 server.shutdown()
