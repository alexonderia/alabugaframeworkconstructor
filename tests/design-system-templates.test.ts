import {test} from 'node:test';
import assert from 'node:assert/strict';
import {designSystemTemplates,makeComposition,compositionCatalog} from '@alabuga/framework/compositions';
import {validateDocument} from '@alabuga/framework/schema';
import {slots,executeCommands,sectionFormat} from '@alabuga/ai/commands';
import {contentCommands,contentFormat} from '@alabuga/ai/content-format';
import {newDraft,generateDraft} from '@alabuga/ai/generate';
import {fixtureCommands,testMaterials} from './ai-fixtures';

test('eleven presentation structures preserve roles, free geometry and corporate themes through AI',()=>{
 assert.equal(designSystemTemplates.length,11);
 for(const [id] of designSystemTemplates){
  assert.ok(!compositionCatalog('page').some(([key])=>key===id));
  const original=makeComposition(id,'presentation');
  const commands=fixtureCommands(id,'presentation');
  const generated=executeCommands(commands,'presentation',id,testMaterials,'24').section;
  assert.deepEqual(generated.widgets.map(w=>w.slot),original.widgets.map(w=>w.slot));
  assert.deepEqual(generated.widgets.map(w=>w.position),original.widgets.map(w=>w.position));
  assert.equal(generated.appearance?.theme,original.appearance?.theme);
  assert.ok(validateDocument(JSON.parse(JSON.stringify({schemaVersion:7,kind:'presentation',title:'Test',pages:[generated]}))).success,id);
  const format=contentFormat(id,'presentation',undefined,testMaterials,'24','', '');
  const content=Object.fromEntries(commands.commands.filter(c=>c.tool!=='createSection').map(({tool,slot,...data})=>['slot'+slot,data]));
  const envelope=contentCommands({composition:id,content},id,'presentation','contrast','24',format);
  assert.equal(executeCommands(envelope,'presentation',id,testMaterials,'24').section.composition,id);
  assert.ok(sectionFormat(id,'presentation'));
  assert.ok(slots(id,'presentation').every(s=>s.role!=='logo'));
 }
});

test('explicit template survives outline selection and missing media produces an actionable draft',async()=>{
 const draft=newDraft({kind:'presentation',scope:'section',count:1,composition:'ds-photo-pair',prompt:'Программа обучения',sources:'Программа обучения',audience:''},'project','anchor');
 const result=await generateDraft(draft,{status:async()=>({model:'test',version:'',digest:'',context:4096}),generate:async()=>({title:'Программа',sections:[{composition:'ds-photo-pair',title:'Программа',purpose:'Программа обучения'}]})},[],new AbortController().signal,async()=>{},async()=>[]);
 assert.equal(result.outline[0].composition,'ds-photo-pair');
 assert.match(result.errors[0],/2/);
 assert.equal(result.request.composition,'ds-photo-pair');
});

test('guided planning respects manual slide choice and skips unavailable photos in automatic mode', async () => {
  for (const composition of ['ds-divider', undefined]) {
    const draft = newDraft({
      kind:'presentation', scope:'section', count:1, prompt:'Начало главы о заводе',
      sources:'Глава о заводе', audience:'', useTemplateInstructions:true, composition,
    }, 'project','anchor');
    let plan = '';
    const result = await generateDraft(draft, {
      status: async()=>({model:'test',version:'',digest:'',context:4096}),
      generate: async (_system,prompt) => {
        plan = prompt;
        return {title:'Завод', sections:[{composition:'ds-divider',title:'Завод',purpose:'Глава о заводе'}]};
      },
    },[],new AbortController().signal,async()=>{},async()=>[],undefined,{outlineOnly:true});
    assert.equal(result.outline[0].composition,'ds-divider');
    assert.match(plan,/ds-divider — Глава с надзаголовком/);
    assert.equal(plan.includes('text — Объяснение одного вопроса'), !composition);
    assert.ok(!plan.includes('ds-photo-pair'));
  }
});

test('grouped tables reject incompatible column edits',()=>{
 const section=makeComposition('ds-data-table','presentation');
 const table=section.widgets.find(w=>w.type==='table')!;
 table.columns.pop();
 const result=validateDocument({schemaVersion:7,kind:'presentation',title:'Test',pages:[section]});
 assert.ok(!result.success);
});

test('AI table updates preserve shared cells only when no distinct values are hidden',()=>{
 const commands=fixtureCommands('ds-data-table','presentation');
 const command=commands.commands.find(c=>c.tool==='setTable')!;
 command.rows=[Array(10).fill('Shared'),Array(10).fill('Shared')];
 assert.equal(executeCommands(commands,'presentation','ds-data-table',testMaterials,'').section.widgets.find(w=>w.type==='table')!.merges?.length,2);
 command.rows[1][5]='Different';
 const table=executeCommands(commands,'presentation','ds-data-table',testMaterials,'').section.widgets.find(w=>w.type==='table')!;
 assert.equal(table.merges?.length,1);assert.equal(table.rows[1].c5,'Different');
 command.rows.pop();
 assert.equal(executeCommands(commands,'presentation','ds-data-table',testMaterials,'').section.widgets.find(w=>w.type==='table')!.merges?.length,0);
});
