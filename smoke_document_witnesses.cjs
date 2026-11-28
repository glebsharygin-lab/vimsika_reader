const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname,'..');
(async()=>{
  const browser = await chromium.launch({headless:true,executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'});
  try {
    const page = await browser.newPage({viewport:{width:1500,height:1000}});
    const errors=[]; page.on('pageerror',error=>errors.push(error.message));
    // An isolated test origin and profile: no server, external traffic or user drafts.
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=='vimsika-test.invalid') return route.abort();
      const name=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
      const file=path.resolve(root,`.${name}`);
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:'Not found'});
      if(name==='/auth-config.js')return route.fulfill({contentType:'application/javascript',body:'window.VIMSIKA_AUTH_CONFIG={};'});
      const type={'.html':'text/html','.js':'application/javascript','.json':'application/json','.css':'text/css'}[path.extname(file)]||'application/octet-stream';
      await route.fulfill({contentType:type,body:fs.readFileSync(file)});
    });
    await page.goto('https://vimsika-test.invalid/',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.passage-card');
    const stats=await page.evaluate(()=>{
      const sources=state.corpus.sources.filter(s=>s.libraryDocumentId);
      let checked=0,focused=0;
      for(const source of sources)for(const passage of state.corpus.passages){
        const witness=effectiveWitness(passage,source.id);
        if(witnessUnavailable(witness))continue;
        const html=readingSentenceList(passage,source,witness);
        const dom=new DOMParser().parseFromString(html,'text/html');
        const shown=[...dom.querySelectorAll('[data-token-id]')].map(n=>n.dataset.tokenId);
        const expected=witness.tokens.map(t=>t.id);
        if(shown.length!==expected.length || new Set(shown).size!==expected.length || expected.some(id=>!shown.includes(id)))throw Error(`Reading duplicated or lost tokens: ${source.id} ${passage.id}`);
        checked++;
        for(const unit of phraseAlignments(passage)){
          if(!unit.targetTokenIds?.[source.id]?.length)continue;
          state.focusedSentenceByPassage[passage.id]=unit.id;
          const doc=new DOMParser().parseFromString(readingSentenceList(passage,source,witness),'text/html');
          const ids=[...doc.querySelectorAll('[data-token-id]')].map(n=>n.dataset.tokenId);
          if(JSON.stringify(ids)!==JSON.stringify(unit.targetTokenIds[source.id]))throw Error(`Focus mismatch: ${unit.number} ${source.id}`);
          focused++;
        }
        delete state.focusedSentenceByPassage[passage.id];
      }
      state.view='comparison';
      const p=passageById('v2'), source=sourceById('eng_chatterjee_1980');
      const dom=new DOMParser().parseFromString(collationView(p,[source]),'text/html');
      if(dom.querySelector('.full-passage-row').classList.contains('collapsed'))throw Error('Whole-passage witness is hidden in comparison');
      if(!dom.body.textContent.includes('Incomplete:'))throw Error('Scan omission missing from Comparison');
      state.view='reading';
      state.selectedSources=new Set(['san_levi_1925',...sources.map(s=>s.id)]);
      state.openPassages.add('v1');
      for(const source of sources)state.openSourcePanels.add(`v1:${source.id}`);
      renderReader();
      return {sources:sources.length,checked,focused,sourceIds:sources.map(s=>s.id)};
    });
    for(const sid of ['san_levi_1925',...stats.sourceIds]){
      const button=page.locator(`#v1 [data-token-source="${sid}"]`).first();
      const word=await button.innerText(); await button.click();
      await page.locator('.lexical-popover').waitFor();
      assert.ok((await page.locator('.lexical-popover').innerText()).includes(word));
      await page.locator('[data-close-lexical-popover]').click();
    }
    const citta = page.locator('#v1 [data-token-source="san_levi_1925"]').filter({hasText:'cittamātraṃ'}).first();
    await citta.click();
    const dictionaryToken = page.locator('.lexical-popover .dictionary-token');
    assert.match(await dictionaryToken.innerText(), /Verpoorten 2025/);
    await dictionaryToken.getByRole('button', {name:'Look up in dictionary'}).click();
    const dictionary = page.getByRole('dialog', {name:'Verpoorten dictionary'});
    assert.equal(await dictionary.getByRole('searchbox').inputValue(), 'cittamātra');
    assert.ok(await dictionary.locator('[data-dictionary-file]').isVisible());
    await dictionary.getByRole('button', {name:'Close dictionary'}).click();
    await page.locator('[data-close-lexical-popover]').click();

    // Exercise lookup on the newly linked passages, beyond the opening verse.
    for(const [sid,numbers,unitNumbers] of [
      ['eng_chatterjee_1980',[6,8,10,13,17,18,21]],
      ['eng_sharma_1993',[8,10,16,21]],
      ['eng_sharma_1993',[13,14,17,18,20,22],{13:'13.3',14:'14.12',17:'17.9',18:'18.7',20:'20.7',22:'22.6'}],
      ['eng_chatterjee_1980',[9,11,12,15,19,22],{9:'9.4',11:'11.8',12:'12.2',15:'15.7',19:'19.5',22:'22.7'}],
      ['eng_sharma_1993',[9,11,12,15,19],{9:'9.6',11:'11.7',12:'12.6',15:'15.9',19:'19.4'}],
      ['eng_chatterjee_1980',[14,16,20],{14:'14.12',16:'16.6',20:'20.9'}],
      ['eng_sharma_1993',[3,4,5,6,7],{3:'3.11',4:'4.10',5:'5.3',6:'6.3',7:'7.5'}],
      ['eng_chatterjee_1980',[3,4,5,7],{3:'3.14',4:'4.18',5:'5.4',7:'7.4'}],
      ['eng_sharma_1993',[1,2],{1:'1.7',2:'2.9'}],
      ['hin_chogdub_tripathi_1972',[3,4,5,6,7],{3:'3.12',4:'4.13',5:'5.4',6:'6.3',7:'7.4'}],
      ['hin_chogdub_tripathi_1972',[8,9,10,11,12],{8:'8.6',9:'9.4',10:'10.13',11:'11.8',12:'12.6'}],
      ['hin_chogdub_tripathi_1972',[13,14,15,16,17],{13:'13.6',14:'14.15',15:'15.8',16:'16.8',17:'17.11'}],
      ['hin_chogdub_tripathi_1972',[18,19,20,21,22],{18:'18.5',19:'19.7',20:'20.11',21:'21.6',22:'22.8'}],
      ['jpn_inazu_1929',[2],{2:'2.1'}],
      ['jpn_inazu_1929',[2],{2:'2.3'}],
      ['jpn_inazu_1929',[2,3],{2:'2.11',3:'3.11'}],
      ['eng_anacker_2005',[2,3],{2:'2.11',3:'3.11'}],
      ['eng_tola_dragonetti_2004',[2,3],{2:'2.2',3:'3.13'}],
      ['eng_kochumuttom_1982',[2,3],{2:'2.5',3:'3.11'}],
      ['eng_cook_1999',[2,3],{2:'2.10',3:'3.15'}],
      ['eng_wood_1991',[2,3],{2:'2.1',3:'3.11'}],
      ['jpn_inazu_1929',[3],{3:'3.13'}],
    ])for(const number of numbers){
      const pid=`v${number}`;
      const expected=await page.evaluate(({pid,sid,targetNumber})=>{
        const passage=passageById(pid),unit=phraseAlignments(passage)
          .find(u=>u.targetTokenIds?.[sid]?.length&&(!targetNumber||u.number===targetNumber));
        if(!unit)throw Error(`No phrase links: ${pid} ${sid}`);
        state.view='reading';state.selectedSources=new Set([sid]);
        state.openPassages.add(pid);state.openSourcePanels.add(`${pid}:${sid}`);
        state.focusedSentenceByPassage[pid]=unit.id;
        renderReader();return unit.targetTokenIds[sid];
      },{pid,sid,targetNumber:unitNumbers?.[number]});
      if (sid === 'jpn_inazu_1929' && unitNumbers[number] === '3.11') {
        const note = page.locator('#v3 .reading-source-note');
        await note.locator('summary').click();
        assert.ok(await note.locator('p').isVisible());
        assert.match(await note.innerText(),/皆同じなる/);
      }
      const tokens=page.locator(`#${pid} [data-token-source="${sid}"]`);
      assert.deepEqual(await tokens.evaluateAll(nodes=>nodes.map(n=>n.dataset.tokenId)),expected);
      const word=await tokens.first().innerText();await tokens.first().click();
      await page.locator('.lexical-popover').waitFor();
      assert.ok((await page.locator('.lexical-popover').innerText()).includes(word));
      await page.locator('[data-close-lexical-popover]').click();
      await page.evaluate(pid=>delete state.focusedSentenceByPassage[pid],pid);
    }
    await page.evaluate(() => {
      const source = sourceById('jpn_inazu_1929');
      const parse = html => new DOMParser().parseFromString(html, 'text/html');
      for (const [number, excluded, retained] of [
        ['2.10','物用あ別','夢中'],
        ['2.11','在性ある事物','乾闥城'],
        ['3.5','一第レト','限定は成立せり'],
        ['3.10','第三頃','皆同じなる'],
        ['3.11','第三頃','皆同じなる'],
      ]) {
        const passage = passageById('v'+number.split('.')[0]);
        const witness = effectiveWitness(passage, source.id);
        const unit = phraseAlignments(passage).find(row => row.number === number);
        const ids = unit.targetTokenIds[source.id];
        delete state.focusedSentenceByPassage[passage.id];
        const full = parse(readingSentenceList(passage,source,witness));
        if (!full.body.textContent.includes(excluded) || full.querySelector('.reading-source-note')) {
          throw Error('Whole witness or note visibility failed at '+number);
        }
        state.focusedSentenceByPassage[passage.id] = unit.id;
        const focus = parse(readingSentenceList(passage,source,witness));
        const comparison = parse(phraseRow(unit,passage,[source],'1fr 3fr',0));
        const visible = [focus.querySelector('.reading-sentence-body').textContent,
          alignmentTargetText(unit,passage,source.id)];
        if (number === '3.11') {
          if (!comparison.body.textContent.includes('Included in 3.10') || comparison.querySelector('[data-token-id]')) {
            throw Error('Comparison repeated or lost the shared 3.10–11 span');
          }
        } else {
          visible.push(comparison.body.textContent);
        }
        for (const shown of visible) {
          if (shown.includes(excluded) || (number.startsWith('3.') && !shown.includes(' … ')) || !shown.includes(retained)) {
            throw Error('Interleaved source text in selection '+number+': '+shown);
          }
        }
        if (number.startsWith('2.') && (!comparison.body.textContent.includes('partial source reading') ||
            !focus.querySelector('.reading-sentence-status').textContent.includes('partial source reading') ||
            !focus.querySelector('.reading-source-note')?.textContent.includes('非ざるか'))) {
          throw Error('Missing partial-coverage label or printed ending at '+number);
        }
        if (!focus.querySelector('.reading-source-note')?.textContent.includes('Inazu 1929')) {
          throw Error('Missing focused evidence at '+number);
        }
        if (focusedReadingNote(passage,source.id,{...unit,targetTexts:{[source.id]:'local draft'}},ids) ||
            focusedReadingNote(passage,source.id,unit,ids.slice(1))) {
          throw Error('Source note applied to an edited selection at '+number);
        }
        delete state.focusedSentenceByPassage[passage.id];
      }
    });
    await page.evaluate(() => {
      const p = passageById('v9'), source = sourceById('jpn_inazu_1929');
      const [first, second] = phraseAlignments(p).filter(row => ['9.4','9.5'].includes(row.number));
      const firstIds = first.targetTokenIds[source.id];
      if (!firstIds?.length || JSON.stringify(firstIds) !== JSON.stringify(second.targetTokenIds[source.id])) {
        throw Error('Japanese 9.4–5 shared source span is missing');
      }
      const parser = new DOMParser();
      const continuation = parser.parseFromString(phraseRow(second,p,[source],'1fr 3fr',0),'text/html');
      if (continuation.querySelector('[data-token-id]') ||
          !continuation.body.textContent.includes('Included in 9.4')) {
        throw Error('Comparison duplicated the Japanese 9.4–5 span');
      }
    });
    for (const [passageId, rootCells] of [['v1',2],['v2',2],['v3',4],['v4',4],['v5',1],['v6',2],['v7',1],['v8',2],['v9',2],['v10',2],['v11',2],['v12',3],['v13',2],['v14',3],
      ['v15',2],['v16',3],['v17',3],['v18',2],['v19',2],['v20',2],['v21',3],['v22',3]]) {
      const englishCoverage = await page.evaluate(({passageId, rootCells}) => {
        const mappings = window.DOCUMENT_WITNESS_INTEGRATION.corpusPhraseMappings;
        const passage = passageById(passageId);
        const sources = [...new Set(mappings.filter(m => m.passageId === passageId).map(m => m.sourceId))].map(sourceById);
        const parse = html => new DOMParser().parseFromString(html,'text/html');
        const grid = parse(collationView(passage,sources));
        for (const cell of mappings.filter(m => m.passageId === passageId)) {
          const source = sourceById(cell.sourceId);
          const row = phraseAlignments(passage).find(u => u.id === cell.unitId);
          state.focusedSentenceByPassage[passageId] = row.id;
          const doc = parse(readingSentenceList(passage,source,effectiveWitness(passage,source.id)));
          const tokens = [...doc.querySelectorAll('[data-token-id]')].map(t => t.dataset.tokenId);
          if (tokens.length !== cell.expected.count || tokens[0] !== cell.expected.first ||
              tokens.at(-1) !== cell.expected.last || alignmentTargetText(row,passage,source.id) !== cell.expected.text ||
              !doc.querySelector('.reading-sentence-body').textContent.includes(cell.expected.text) ||
              doc.querySelector('.reading-source-note p')?.textContent !== cell.note) {
            throw Error('English Focus mismatch: '+cell.sourceId+' '+row.number);
          }
          const shown = grid.querySelector('[data-alignment-row="'+row.id+'"] .phrase-cell[data-source="'+source.id+'"]');
          const sharedContinuation = cell.group && cell.group.numbers[0] !== row.number;
          if (!(shown?.textContent || '').includes(sharedContinuation ? 'Included in '+cell.group.numbers[0] : cell.expected.text)) {
            throw Error('English Comparison mismatch: '+cell.sourceId+' '+row.number);
          }
        }
        delete state.focusedSentenceByPassage[passageId];
        const wood = phraseAlignments(passage).filter(u => u.targetTokenIds.eng_wood_1991?.length);
        if (wood.length !== rootCells) throw Error('Unexpected Wood prose in '+passageId);
        return {passageId, editions:sources.length, links:mappings.filter(m=>m.passageId===passageId).length};
      },{passageId,rootCells});
      console.log('English side-by-side test',JSON.stringify(englishCoverage));
    }
    await page.evaluate(() => {
      const japanese = 'jpn_inazu_1929';
      const row = (passage, number) => phraseAlignments(passageById(passage)).find(unit => unit.number === number);
      if (row('v16','16.1').targetTokenIds[japanese]?.length) throw Error('Uncertain Japanese 16.1 was assigned');
      const split = row('v21','21.4');
      const spanText = alignmentTargetText(split,passageById('v21'),japanese);
      if (!spanText.includes('不可知の故なり') || !spanText.includes('佛の境界') || spanText.includes('ヴィシャヤ')) {
        throw Error('Japanese 21.4 included the displaced OCR gloss or lost part of the verse');
      }
      const first = row('v16','16.8');
      const second = row('v16','16.9');
      if (JSON.stringify(first.targetTokenIds[japanese]) !== JSON.stringify(second.targetTokenIds[japanese]) ||
          !first.targetTokenIds[japanese]?.length) throw Error('Japanese 16.8–9 shared selection missing');
    });
    await page.evaluate(()=>openResearchedDocument('kor_lee_gilsan_2021'));
    await page.locator('[data-open-library-source="kor_lee_gilsan_2021"]').click();
    assert.ok(await page.locator('#v1 .source-panel[data-source="kor_lee_gilsan_2021"]').count());
    await page.locator('#v1 .source-panel[data-source="kor_lee_gilsan_2021"]').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.resolve(root,'../inspection/qa-document-witnesses.png'),fullPage:false});
    const notes = page.getByRole('complementary', {name:'Notes & comments'});
    const notesTrigger = page.getByRole('button', {name:'Notes for Verse 5',exact:true});
    const editorBefore = await page.evaluate(() => localStorage.getItem('vimsika-editor-annotations-v1'));
    await notesTrigger.click();
    assert.equal(await notesTrigger.getAttribute('aria-expanded'), 'true');
    assert.match(await notes.locator('#notesContext').innerText(), /^Verse 5/);
    await notes.getByRole('searchbox').fill('Inazu');
    assert.equal(await notes.locator('.reader-note').count(), 5);
    await notes.locator('.reader-note summary').first().click();
    const firstEvidence = notes.locator('.reader-note[open]');
    assert.match(await firstEvidence.innerText(), /draft\b/i);
    await firstEvidence.getByRole('button',{name:'Focus in Reading'}).click();
    assert.match(await page.locator('#v5 .reading-sentence-controls').innerText(), /Focused on 5[.]/);
    const japanese = page.locator('#v5 .source-panel[data-source="jpn_inazu_1929"]');
    await japanese.locator('.reading-source-note summary').click();
    assert.match(await japanese.locator('.reading-source-note p').innerText({timeout:5000}), /Inazu 1929/);
    const desktop = await page.evaluate(() => {
      return {workspace:document.querySelector('.workspace').getBoundingClientRect().right,
        panel:document.getElementById('notesPanel').getBoundingClientRect().left};
    });
    assert.ok(desktop.workspace <= desktop.panel + 1, 'Desktop Notes covers Reader content');
    await notes.getByRole('button',{name:'Sources',exact:true}).click();
    assert.ok(await notes.locator('.reader-note').count());
    await notes.getByLabel('Passage scope').selectOption('all');
    await notes.getByRole('searchbox').fill('Chogdub');
    assert.match(await notes.locator('#notesContext').innerText(), /^All passages/);
    assert.ok(await notes.locator('.reader-note').count());
    await notes.getByRole('button',{name:'My notes',exact:true}).click();
    await notes.getByLabel('Passage scope').selectOption('passage');
    const memo = 'Read with Silk and Inazu.\n<citta> & vijñapti.';
    await notes.getByRole('textbox').fill(memo);
    await notes.getByRole('button',{name:'Close notes'}).click();
    assert.ok(await notes.isHidden());
    assert.equal(await notesTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await notesTrigger.evaluate(button => document.activeElement === button), true);
    await page.reload({waitUntil:'domcontentloaded'});
    await notesTrigger.click();
    await notes.getByRole('button',{name:'My notes',exact:true}).click();
    assert.equal(await notes.getByRole('textbox').inputValue(), memo);
    await notes.getByLabel('Passage scope').selectOption('all');
    await notes.getByRole('searchbox').fill('<citta>');
    assert.equal(await notes.locator('.reader-note').count(), 1);
    await notes.locator('.reader-note summary').click();
    assert.equal(await notes.locator('.reader-note citta').count(), 0);
    assert.equal(await notes.locator('.reader-note-body p').textContent(), memo);
    await notes.getByRole('button',{name:'Edit note'}).click();
    assert.equal(await notes.getByRole('textbox').inputValue(), memo);
    assert.equal(await page.evaluate(() => localStorage.getItem('vimsika-editor-annotations-v1')), editorBefore);
    await notes.getByRole('button',{name:'Alignment',exact:true}).click();
    await notes.getByRole('searchbox').fill('');
    await page.locator('#verseNav [data-verse="6"]').click();
    assert.match(await notes.locator('#notesContext').innerText(), /^Verse 6/);
    assert.ok(await page.locator('#v6 .reading-sentence-controls').isVisible(), 'Sidebar opens a full passage');
    await notes.getByRole('button',{name:'My notes',exact:true}).click();
    assert.equal(await notes.getByRole('textbox').inputValue(), '', 'Passages have separate personal notes');
    await page.locator('#verseNav [data-verse="5"]').click();
    assert.equal(await notes.getByRole('textbox').inputValue(), memo);
    await page.screenshot({path:path.resolve(root,'../inspection/qa-reader-notes.png')});
    await page.setViewportSize({width:390,height:844});
    const mobile = await notes.boundingBox();
    assert.ok(mobile.x === 0 && mobile.width === 390 && mobile.height < 430, 'Mobile Notes should be a compact bottom pane');
    await notes.getByRole('textbox').press('Escape');
    assert.ok(await notes.isHidden());
    console.log('PASS: passage and all-passage notes, source links, safe personal drafts, focus return and mobile layout.');
    assert.deepEqual(errors,[]);
    console.log('PASS:',JSON.stringify(stats),'Reading coverage, exact Focus spans, Comparison coverage notes, word lookup and source-document navigation.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
