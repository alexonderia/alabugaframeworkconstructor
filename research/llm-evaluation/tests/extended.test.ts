import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Dataset} from '../bridge/dataset';
import {catalog, slots, executeCommands, reviewDraftContent, generateDraft, newDraft, type AIProvider} from '@alabuga/ai';
import {validateDocument} from '@alabuga/framework/schema';
import {contentFormat, contentCommands} from '../../../packages/ai/src/content-format';
import {assertSchema, modelValidator, sha256} from '../bridge/schema';
const root = fileURLToPath(new URL('../datasets/development/', import.meta.url));
const dataset = new Dataset(root);
const activeRef = (set: 'websites' | 'presentations', id: string) => {
  const ref = dataset.release.datasets[set].find(ref => ref.id === id);
  assert.ok(ref, id);
  return ref;
};
const record = (folder: string, ref: {id: string; version: number}): any =>
  JSON.parse(readFileSync(`${root}/${folder}/${ref.id}@${ref.version}.json`, 'utf8'));

test('shared rubric uses the existing resource contract and remains evaluation-only', () => {
  const rubric=record('evaluation/rubrics',{id:'quality_common',version:2});
  assertSchema<{kind:string;content_ref:{path:string;sha256:string;media_type:string}}>('configurations','EvaluationResource',rubric);
  assert.equal(rubric.kind,'rubric');
  assert.equal(rubric.content_ref.media_type,'text/markdown');
  const path=rubric.content_ref.path as string;
  assert.ok(path.startsWith('evaluation/'));
  const bytes=readFileSync(`${root}/${path}`);
  assert.equal(sha256(bytes),rubric.content_ref.sha256);
  assert.equal(dataset.release.files[path],rubric.content_ref.sha256);
  assert.ok(dataset.release.files['evaluation/rubrics/quality_common@2.json']);
  assert.match(bytes.toString('utf8'),/issue_key/u);
  const metric=readFileSync(fileURLToPath(new URL('../docs/05_EVALUATION_METRICS.md',import.meta.url)));
  assert.ok(bytes.toString('utf8').includes(sha256(metric)),'rubric must pin metric document bytes');
});

test('active development resolves every task, versioned record and model input', () => {
  assert.equal(dataset.verify(), 33);
  for (const set of ['websites', 'presentations'] as const) {
    for (const ref of dataset.release.datasets[set]) {
      assert.ok(dataset.input(set, ref), ref.id);
    }
  }
});

test('extended release distribution and worst-case call budget are reproducible', () => {
  const tasks=(['websites','presentations'] as const).flatMap(set=>
    dataset.release.datasets[set].map(ref=>record(`generation/${set}`,ref)));
  assert.equal(tasks.filter(task=>task.kind==='page').length,17);
  assert.equal(tasks.filter(task=>task.kind==='presentation').length,16);
  assert.equal(new Set(tasks.map(task=>task.family.id)).size,19);
  assert.deepEqual(['e2e','outline','fill'].map(stage=>tasks.filter(task=>task.stage===stage).length),[25,4,4]);
  assert.equal(tasks.reduce((sum,task)=>sum+(task.stage==='e2e' ? 2*(1+task.count) : 2),0),256);
});

test('extended inputs respect access boundary, reference facts and task limits', () => {
  for (const set of ['websites','presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    const task = record(`generation/${set}`, ref);
    const criteria = record('evaluation/criteria', task.criteria);
    const input = dataset.input(set, ref);
    assert.deepEqual(Object.keys(input.request).sort(), ['audience','count','kind','prompt','scope','sources']);
    assert.doesNotMatch(JSON.stringify(input), /crit_|detectable_errors|evidence_refs|quality_context/);
    assert.ok(input.request.sources.length <= 6000 && input.request.prompt.length <= 1800);
    assert.ok(task.count <= (set === 'websites' ? 5 : 6));
    for (const criterion of [...criteria.requirements, ...criteria.facts, ...criteria.prohibitions]) {
      assert.ok(!JSON.stringify(input).includes(criterion.description));
    }
    for (const fact of criteria.facts) {
      const match = fact.description.match(/\((src_[a-z0-9_]+)@(\d+), строка (\d+)\)\.$/u);
      assert.ok(match, `${ref.id}: fact provenance`);
      const sourceRef = task.source_refs.find((r: any) => r.id === match[1] && r.version === Number(match[2]));
      assert.ok(sourceRef, `${ref.id}: source reference`);
      const source = record('generation/sources', sourceRef);
      assert.ok(Number(match[3]) > 0 && Number(match[3]) <= source.text.split('\n').length);
    }
  }
});

test('repetition pair changes only appended paraphrases; common conditions remain equal', () => {
  const a = record('generation/presentations',activeRef('presentations','pres_service_repeat_clean'));
  const b = record('generation/presentations',activeRef('presentations','pres_service_repeat_echo'));
  for (const key of ['kind','scope','count','goal','audience','prompt','stage','structure','content_types','source_state','split']) {
    assert.deepEqual(a[key],b[key],key);
  }
  assert.deepEqual(a.source_refs,[b.source_refs[0]]);
  const x=record('evaluation/criteria',a.criteria), y=record('evaluation/criteria',b.criteria);
  assert.deepEqual(x.requirements,y.requirements);
  assert.deepEqual(x.facts,y.facts);
  assert.deepEqual(x.prohibitions,y.prohibitions);
  assert.deepEqual(x.dependencies,y.dependencies);
  assert.equal(record('generation/sources', b.source_refs[1]).text.split('\n').length,2);
});

test('comparison form pair holds source and facts while adding only a table constraint', () => {
  const a=record('generation/websites',activeRef('websites','web_route_product'));
  const b=record('generation/websites',activeRef('websites','web_route_product_table'));
  for (const key of ['kind','scope','count','goal','audience','stage','source_refs','content_types','source_state','split']) {
    assert.deepEqual(a[key],b[key],key);
  }
  assert.equal(a.structure,'free');
  assert.equal(b.structure,'partial');
  assert.equal(a.prompt.replace('Самостоятельно выбери порядок и формы представления.',
    'Сравнение режимов покажи таблицей. Порядок и остальные формы представления выбери самостоятельно.'),b.prompt);
  const x=record('evaluation/criteria',a.criteria),y=record('evaluation/criteria',b.criteria);
  assert.deepEqual(x.facts,y.facts);
  assert.deepEqual(x.prohibitions,y.prohibitions);
  assert.deepEqual(x.dependencies,y.dependencies);
  const common=(rules:any[])=>rules.filter(rule=>!['R_FORM','R_TABLE_PRESENT','R_TABLE_ROLE'].includes(rule.id));
  assert.deepEqual(common(x.requirements),common(y.requirements));
  assert.equal(x.requirements.find((rule:any)=>rule.id==='R_FORM').applicability.freedom,'free');
  assert.equal(y.requirements.find((rule:any)=>rule.id==='R_FORM').applicability.freedom,'constrained');
  const table=y.requirements.find((rule: any)=>rule.id==='R_TABLE_PRESENT');
  assert.deepEqual(table.check,{method:'widget_count',selector:{scope:'widget',widget_type:'table',cardinality:'count'},expected:{minimum:1}});
  assert.ok(!x.requirements.some((rule: any)=>rule.id==='R_TABLE_PRESENT'));
});

test('audited tasks declare critical obligations, specific prohibitions and reviewed dependencies', () => {
  const cases = [
    ['websites', 'web_route_product', 3, ['F_12', 'F_14', 'F_15'], 'P_UNSUPPORTED_BENEFIT'],
    ['websites', 'web_route_product_table', 3, ['R_TABLE_PRESENT', 'R_TABLE_ROLE', 'F_14'], 'P_UNSUPPORTED_BENEFIT'],
    ['websites', 'web_workshop_compare', 4, ['R_SPEC_1', 'F_8', 'F_12'], 'P_UNSUPPORTED_SCHEDULE'],
    ['websites', 'web_training_hierarchy', 2, ['F_1', 'F_6'], 'P_INSTRUCTION_SUBSTITUTE'],
    ['websites', 'web_supplier_pilot', 5, ['F_10', 'F_11', 'F_12', 'F_15'], 'P_UNSUPPORTED_PILOT_RESULT'],
    ['presentations', 'pres_energy_decision', 2, ['F_3', 'F_13', 'F_14'], 'P_UNSUPPORTED_SAVINGS'],
    ['presentations', 'pres_service_repeat_clean', 2, ['F_4', 'F_5', 'F_6'], 'P_UNSUPPORTED_IMPROVEMENT'],
    ['presentations', 'pres_service_repeat_echo', 2, ['F_4', 'F_5', 'F_6'], 'P_UNSUPPORTED_IMPROVEMENT'],
    ['presentations', 'pres_handover_load', 9, ['F_12', 'F_13', 'F_14', 'F_15'], 'P_FALSE_CLOSURE'],
  ] as const;
  for (const [set, id, dependencies, essential, forbidden] of cases) {
    const task = record(`generation/${set}`, activeRef(set, id));
    const criteria = record('evaluation/criteria', task.criteria);
    assert.equal(criteria.dependencies.length, dependencies, id);
    assert.equal(task.complexity.counts.dependencies, dependencies, id);
    assert.equal(task.complexity.counts.facts, criteria.facts.length, id);
    assert.equal(task.complexity.level, 'high', id);
    const obligations = [...criteria.requirements, ...criteria.facts];
    assert.ok(obligations.some(rule => !rule.critical), id);
    assert.ok(criteria.facts.some((rule: {critical: boolean}) => !rule.critical), id);
    for (const ruleId of essential) assert.equal(obligations.find(rule => rule.id === ruleId)?.critical, true, ruleId);
    assert.equal(criteria.prohibitions.find((rule: {id: string}) => rule.id === forbidden)?.critical, true, id);
    assert.equal(criteria.prohibitions.find((rule: {id: string}) => rule.id === 'P_UNSUPPORTED')?.critical, false, id);
  }
  const task = record('generation/presentations', activeRef('presentations', 'pres_handover_load'));
  const {facts} = record('evaluation/criteria', task.criteria);
  assert.equal(facts.length, 22);
  assert.equal(facts.some((rule: {id: string}) => rule.id === 'F_3'), false);
  for (const [id, payload] of [['F_ROOM', 'помещение'], ['F_ISSUE_DESCRIPTION', 'описание вопроса']]) {
    const fact = facts.find((rule: {id: string}) => rule.id === id);
    assert.equal(fact?.description, `В журнале фиксируют ${payload}. (src_handover_load@1, строка 2).`);
    assert.equal(fact.critical, true);
  }
});

test('quote criterion selects the author field that differs in the audit counterexample', () => {
  const task = record('generation/presentations', activeRef('presentations', 'pres_welcome_quote_fill'));
  const {facts} = record('evaluation/criteria', task.criteria);
  const [text, author] = facts;
  for (const [fact, field] of [[text, '/text'], [author, '/author']]) {
    assert.equal(fact.critical, true);
    assert.equal(fact.check.method, 'field_equals');
    assert.deepEqual(fact.check.selector, {scope: 'widget', widget_type: 'quote', field, cardinality: 'exactly_one'});
    assert.equal(fact.check.normalization, 'nfc_trim_whitespace_casefold');
  }
  const words = 'Обратная связь помогает увидеть следующий шаг';
  assert.equal(text.check.comparison, 'one_of');
  assert.ok(text.check.values.includes(words));
  assert.ok(text.check.values.includes(`«${words}».`));
  assert.equal(author.check.comparison, 'exact');
  assert.deepEqual(author.check.values, ['Анна Мирова']);
  const {literal_counterexample: counterexample} = JSON.parse(readFileSync(
    new URL('../audits/stage4_2026-12-15/catalog_evidence.json', import.meta.url), 'utf8'));
  const document = validateDocument(counterexample.native_document);
  assert.equal(document.success, true);
  const quotes = counterexample.native_document.pages.flatMap((page: {widgets: {type: string}[]}) =>
    page.widgets.filter(widget => widget.type === 'quote'));
  assert.equal(quotes.length, 1);
  assert.ok(quotes[0].text.includes(words));
  assert.ok(quotes[0].text.includes(author.check.values[0]));
  assert.equal(quotes[0].author, 'Учебный центр');
  assert.notEqual(quotes[0].author, author.check.values[0]);
});

test('product comparison table compiles with real catalog slots and source-backed data', () => {
  assert.ok(catalog('page').some(entry=>entry.id==='table'));
  assert.deepEqual(slots('table','page').map(slot=>slot.type),['text','table']);
  const source=dataset.input('websites',activeRef('websites','web_route_product_table')).request.sources;
  const result=executeCommands({commands:[
    {tool:'createSection',composition:'table',theme:'light',motion:'none'},
    {tool:'setText',slot:0,heading:'Сравнение режимов',text:''},
    {tool:'setTable',slot:1,columns:['Режим','Доступ'],rows:[
      ['А','Один общий терминал'],['Б','Два служебных планшета'],
    ]},
  ]},'page','table',[],source);
  assert.equal(result.section.widgets.filter(widget=>widget.type==='table').length,1);
  const document=validateDocument({schemaVersion:3,kind:'page',title:'Сравнение',pages:[result.section]});
  assert.equal(document.success,true,JSON.stringify(document));
});

test('dense handover facts fit an authored six-slide structural witness', async () => {
  // This is a capacity witness, not a generated document or expert rating.
  // Repeating one composition is deliberate here and does not test COMP_FIT.
  const fixture=JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/handover_capacity.json',import.meta.url)),'utf8')) as {
    heading:string;cards:{title:string;text:string;facts:string[]}[];
  }[];
  const ref=activeRef('presentations','pres_handover_load');
  const input=dataset.input('presentations',ref);
  const task=record('generation/presentations',ref);
  const criteria=record('evaluation/criteria',task.criteria);
  assert.equal(fixture.length,input.request.count);
  const mapped=fixture.flatMap(slide=>slide.cards.flatMap(card=>card.facts));
  assert.equal(new Set(mapped).size,mapped.length);
  assert.deepEqual([...mapped].sort(),criteria.facts.map((fact:any)=>fact.id).sort());
  assert.deepEqual(slots('features','presentation').map(slot=>slot.type),['text','cards']);
  const payloads:any[]=[];
  const sections=fixture.map(slide=>{
    const format=contentFormat('features','presentation',slide.heading,[],
      `${input.request.prompt}\n${input.request.sources}`,slide.heading,input.request.sources,[]);
    const payload={composition:'features',content:{
      slot0:{heading:slide.heading,text:''},
      slot1:{items:slide.cards.map(({title,text})=>({title,text}))},
    }};
    const validate=modelValidator(format);
    assert.ok(validate(payload),`${slide.heading}: ${JSON.stringify(validate.errors)}`);
    payloads.push(payload);
    const commands=contentCommands(payload,'features','presentation','light',input.request.sources,format);
    const section=executeCommands(commands,'presentation','features',[],input.request.sources).section;
    const issues=reviewDraftContent(section,input.request,{composition:'features',title:slide.heading,purpose:slide.heading});
    assert.deepEqual(issues,[],slide.heading);
    return section;
  });
  const result=validateDocument({schemaVersion:3,kind:'presentation',title:'Передача смены',pages:sections});
  assert.equal(result.success,true,JSON.stringify(result));
  let current=-1;
  const provider:AIProvider={contentOnly:true,
    status:async()=>({model:'fixture',version:'fixture',digest:'fixture',context:8192}),
    generate:async(_system,_prompt,format)=>{
      const payload=payloads[current],validate=modelValidator(format);
      assert.ok(validate(payload),`${ref.id}, fill ${current}: ${JSON.stringify(validate.errors)}`);
      return payload;
    }};
  const draft=newDraft(input.request,'fixture','fixture');
  draft.title='Передача смены';
  draft.outline=fixture.map(slide=>({composition:'features',title:slide.heading,purpose:slide.heading}));
  draft.sections=Array(input.request.count).fill(null);
  const completed=await generateDraft(draft,provider,input.materials,new AbortController().signal,
    async snapshot=>{if(snapshot.status.stage==='section') current=snapshot.status.current-1;},async()=>[]);
  assert.equal(completed.status.stage,'ready',JSON.stringify(completed.errors));
  assert.equal(completed.sections.filter(Boolean).length,input.request.count);
});

test('new atomic facts admit a source-backed structural capacity witness', async () => {
  // A constructive bounds check, not a model run or a quality reference: it
  // places criterion sentences into legal text/card slots and validates the
  // resulting Framework document. It makes no claims about visual fit.
  for (const set of ['websites','presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    if (pilot.datasets[set].some(old=>old.id===ref.id) || ref.id==='pres_handover_load') continue;
    const task=record(`generation/${set}`,ref);
    const criteria=record('evaluation/criteria',task.criteria);
    const input=dataset.input(set,ref);
    const tableVariant=ref.id==='web_route_product_table';
    const coveredByTable=new Set(tableVariant?['F_8','F_9','F_10']:[]);
    const facts=criteria.facts.filter((fact:any)=>!coveredByTable.has(fact.id))
      .map((fact:any)=>fact.description.replace(/\s*\(src_[a-z0-9_]+@\d+, строка \d+\)\.$/u,''));
    const groupCount=task.count-(tableVariant?1:0);
    assert.ok(facts.length>=groupCount,ref.id);
    const groups:string[][]=Array.from({length:groupCount},()=>[]);
    facts.forEach((fact:string,index:number)=>groups[Math.floor(index*groupCount/facts.length)].push(fact));
    let index=0;
    const usedProse:string[]=[];
    const payloads:any[]=[];
    const sections=groups.map(group=>{
      index++;
      let commands:any[];
      let composition:string;
      if(group.length<3){
        composition='text';
        const text=group.join(' ');
        assert.ok(text.length <= (task.kind==='page'?220:160),`${ref.id}, section ${index}: text capacity ${text.length}`);
        commands=[{tool:'createSection',composition,theme:'light',motion:'none'},
                  {tool:'setText',slot:0,heading:'Суть',text}];
      }else{
        composition='features';
        const cards:string[][]=[[],[],[]];
        group.forEach((fact,j)=>cards[Math.floor(j*3/group.length)].push(fact));
        const items=cards.map((card,i)=>({title:['Пункт А','Пункт Б','Пункт В'][i],text:card.join(' ')}));
        for(const item of items) assert.ok(item.text.length<=160,`${ref.id}, section ${index}: card capacity ${item.text.length}`);
        commands=[{tool:'createSection',composition,theme:'light',motion:'none'},
                  {tool:'setText',slot:0,heading:'Суть',text:''},{tool:'setCards',slot:1,items}];
      }
      const format=contentFormat(composition,task.kind,'Суть',[],
        `${input.request.prompt}\n${input.request.sources}`,'Суть',input.request.sources,usedProse);
      const content=Object.fromEntries(commands.slice(1).map(command=>{
        const {tool,slot,...fields}=command;
        return [`slot${slot}`,fields];
      })) as Record<string,any>;
      const slot0=(format as any).properties.content.properties.slot0.properties;
      if(slot0.text?.pattern && content.slot0.text) content.slot0.text=`Суть: ${content.slot0.text}`;
      const payload={composition,content};
      const validate=modelValidator(format);
      assert.ok(validate(payload),`${ref.id}, section ${index}: ${JSON.stringify(validate.errors)}`);
      if(composition==='text') assert.ok(content.slot0.text.length <= (task.kind==='page'?220:160),`${ref.id}, section ${index}: adjusted text capacity ${content.slot0.text.length}`);
      payloads.push(payload);
      const compiled=contentCommands(payload,composition,task.kind,'light',input.request.sources,format);
      const section=executeCommands(compiled,task.kind,composition,[],input.request.sources).section;
      const issues=reviewDraftContent(section,input.request,{composition,title:'Суть',purpose:'Суть'});
      assert.deepEqual(issues,[],`${ref.id}, section ${index}`);
      for(const widget of section.widgets) if(widget.type==='text') for(const block of widget.content) {
        if(block.type==='paragraph') usedProse.push(block.text);
      }
      return section;
    });
    if(tableVariant){
      const payload={composition:'table',content:{slot0:{heading:'Сравнение режимов',text:''},
        slot1:{columns:['Режим','Доступ'],rows:[['А','Один общий терминал в мастерской'],
          ['Б','Два служебных планшета; доступ выдаёт координатор']]}}};
      const format=contentFormat('table','page','Сравнение режимов',[],
        `${input.request.prompt}\n${input.request.sources}`,'Сравнение режимов',input.request.sources,usedProse);
      const validate=modelValidator(format);
      assert.ok(validate(payload),JSON.stringify(validate.errors));
      const compiled=contentCommands(payload,'table','page','light',input.request.sources,format);
      const comparison=executeCommands(compiled,'page','table',[],input.request.sources).section;
      assert.deepEqual(reviewDraftContent(comparison,input.request,{composition:'table',title:'Сравнение режимов',purpose:'Сравнение режимов'}),[]);
      assert.deepEqual([...coveredByTable].sort(),['F_10','F_8','F_9']);
      sections.splice(3,0,comparison);
      payloads.splice(3,0,payload);
    }
    assert.equal(sections.length,task.count);
    const document=validateDocument({schemaVersion:3,kind:task.kind,title:'Проверка вместимости',pages:sections});
    assert.equal(document.success,true,`${ref.id}: ${JSON.stringify(document)}`);
    let current=-1;
    const provider:AIProvider={contentOnly:true,
      status:async()=>({model:'fixture',version:'fixture',digest:'fixture',context:8192}),
      generate:async(_system,_prompt,format)=>{
        const payload=payloads[current];
        const validate=modelValidator(format);
        assert.ok(validate(payload),`${ref.id}, fill ${current}: ${JSON.stringify(validate.errors)}`);
        return payload;
      }};
    const draft=newDraft(input.request,'fixture','fixture');
    draft.title='Проверка вместимости';
    draft.outline=payloads.map(payload=>({composition:payload.composition,
      title:payload.composition==='table'?'Сравнение режимов':'Суть',purpose:'Проверка вместимости'}));
    draft.sections=Array(task.count).fill(null);
    const completed=await generateDraft(draft,provider,input.materials,new AbortController().signal,
      async snapshot=>{if(snapshot.status.stage==='section') current=snapshot.status.current-1;},async()=>[]);
    assert.equal(completed.status.stage,'ready',`${ref.id}: ${JSON.stringify(completed.errors)}`);
    assert.equal(completed.sections.filter(Boolean).length,task.count,ref.id);
  }
});

// This fixture exercises the staged route and actual dynamic schemas; it is not
// an expert-approved answer and is not proof of semantic coverage or quality.
test('table comparison can traverse native outline and fill with a fixture provider', async () => {
  const input=dataset.input('websites',activeRef('websites','web_route_product_table'));
  const provider: AIProvider={
    contentOnly:true,
    status:async()=>({model:'fixture',version:'fixture',digest:'fixture',context:8192}),
    generate:async(_system,_prompt,format)=>{
      const props=format.properties as Record<string,any>;
      let answer: unknown;
      if(props.sections){
        const fields=props.sections.items.properties;
        answer={title:'Пробный сервис',sections:['Назначение','Возможности','Показатели','Сравнение режимов','Итоги пилота'].map((title,i)=>({
          title,composition:i===3?'table':'text',purpose:fields.purpose.enum[i],
        }))};
      }else{
        const fields=props.content.properties.slot0.properties;
        const heading=fields.heading.const;
        const texts:Record<string,string>={
          'Возможности':'Сотрудник регистрирует выдачу, возврат и состояние инструмента; руководитель видит открытые выдачи.',
          'Показатели':'В пробном запуске участвовали две мастерские и 48 единиц инструмента.',
          'Итоги пилота':'Через четыре недели координатор собирает замечания мастеров и решает, продолжать ли пробный запуск.',
        };
        const body=fields.text?.const??texts[heading];
        const slot0=fields.sourceId?{heading,sourceId:fields.sourceId.enum[0]}:{heading,
          text:fields.text?.pattern ? `${heading}: ${body}` : body};
        const content=props.composition.const==='table'?{slot0,slot1:{columns:['Режим','Доступ'],rows:[
          ['А','Один общий терминал'],['Б','Два служебных планшета'],
        ]}}:{slot0};
        answer={composition:props.composition.const,content};
      }
      const validate=modelValidator(format);
      assert.ok(validate(answer),`fixture must match actual dynamic schema: ${JSON.stringify({answer,errors:validate.errors})}`);
      return answer;
    },
  };
  const signal=new AbortController().signal;
  let draft=await generateDraft(newDraft(input.request,'fixture','fixture'),provider,input.materials,signal,
    async()=>{},async()=>[],undefined,{outlineOnly:true});
  assert.equal(draft.outline.length,5);
  draft=await generateDraft(draft,provider,input.materials,signal,async()=>{},async()=>[]);
  assert.equal(draft.status.stage,'ready',JSON.stringify(draft.errors));
  assert.equal(draft.sections.filter(Boolean).length,5);
  assert.equal(draft.sections.flatMap(section=>section?.widgets??[]).filter(widget=>widget.type==='table').length,1);
  assert.equal(validateDocument({schemaVersion:3,kind:'page',title:draft.title,pages:draft.sections.filter(section=>section!==null)}).success,true);
});

test('different families have distinct sources by normalized word trigrams', () => {
  const owners = new Map<string,{family:string;text:string}>();
  for (const set of ['websites','presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    const task = record(`generation/${set}`,ref);
    for (const sourceRef of task.source_refs) {
      const key = `${sourceRef.id}@${sourceRef.version}`;
      const existing = owners.get(key);
      assert.ok(!existing || existing.family === task.family.id, `${key} belongs to multiple families`);
      owners.set(key,{family:task.family.id,text:record('generation/sources',sourceRef).text});
    }
  }
  const records = [...owners].map(([id,value]) => {
    const words = value.text.normalize('NFC').toLocaleLowerCase('ru').match(/[\p{L}\p{N}]+/gu) ?? [];
    return {id,family:value.family,grams:new Set(words.slice(0,-2).map((word,index) =>
      [word,words[index+1],words[index+2]].join(' ')))};
  });
  for (let i=0;i<records.length;i++) for (let j=i+1;j<records.length;j++) {
    const a=records[i],b=records[j];
    if (a.family===b.family) continue;
    const intersection=[...a.grams].filter(word=>b.grams.has(word)).length;
    const union=new Set([...a.grams,...b.grams]).size;
    assert.ok(!union || intersection/union<0.65,`${a.id} duplicates ${b.id}`);
  }
});

test('new requests accept native dynamic outline schemas with a fixture provider', async () => {
  for (const set of ['websites', 'presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    if (pilot.datasets[set].some(old=>old.id===ref.id)) continue;
    const input = dataset.input(set, ref);
    const provider: AIProvider = {
      contentOnly: true,
      status: async () => ({model:'fixture',version:'fixture',digest:'fixture',context:8192}),
      generate: async (_system, _prompt, format) => {
        const props = format.properties as Record<string, any>;
        const fields = props.sections.items.properties;
        const compositions: string[] = fields.composition.enum;
        assert.ok(compositions.includes('text'), `${ref.id}: text is unavailable`);
        if (/показател/iu.test(input.request.prompt)) assert.ok(compositions.includes('metrics'), `${ref.id}: metrics unavailable`);
        if (ref.id === 'web_route_product_table') assert.ok(compositions.includes('table'), `${ref.id}: table unavailable`);
        const purposes: string[] = fields.purpose.enum;
        const answer = {title:'Проверка схемы',sections:Array.from({length:input.request.count},(_,i) => ({
          title:`Раздел ${i+1}`, composition:'text', purpose:purposes[i % purposes.length],
        }))};
        assert.ok(modelValidator(format)(answer), `${ref.id}: fixture does not match native outline schema`);
        return answer;
      },
    };
    const draft = await generateDraft(newDraft(input.request,'fixture','fixture'),provider,input.materials,
      new AbortController().signal,async()=>{},async()=>[],undefined,{outlineOnly:true});
    assert.equal(draft.outline.length,input.request.count,ref.id);
    assert.equal(Object.keys(draft.errors).length,0,`${ref.id}: ${JSON.stringify(draft.errors)}`);
  }
});

