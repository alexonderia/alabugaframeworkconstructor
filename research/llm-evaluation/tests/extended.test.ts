import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Dataset} from '../bridge/dataset';
import {catalog, slots, executeCommands, reviewDraftContent, generateDraft, newDraft, type AIProvider} from '@alabuga/ai';
import {validateDocument} from '@alabuga/framework/schema';
import {contentFormat, contentCommands} from '../../../packages/ai/src/content-format';
import {assertSchema, modelValidator, sha256} from '../bridge/schema';
const root = fileURLToPath(new URL('../datasets/development_extended_2026_v2/', import.meta.url));
const previousRoot = fileURLToPath(new URL('../datasets/development/', import.meta.url));
const parentRoot = fileURLToPath(new URL('../datasets/development_extended_2026_v1/', import.meta.url));
const dataset = new Dataset(root);
const pilot = new Dataset(previousRoot);
const record = (folder: string, ref: {id: string; version: number}): any =>
  JSON.parse(readFileSync(`${root}/${folder}/${ref.id}@${ref.version}.json`, 'utf8'));

test('baseline audit remains readable and covers every pilot task', () => {
  const audit=readFileSync(fileURLToPath(new URL('../datasets/stage3_working/COVERAGE_BASELINE.md',import.meta.url)),'utf8');
  assert.doesNotMatch(audit,/\?{5,}/u,'possible character encoding loss');
  assert.match(audit,/Исходное покрытие/u);
  for (const set of ['websites','presentations'] as const) for (const ref of pilot.release.datasets[set]) {
    assert.ok(audit.includes(`## ${ref.id}@${ref.version}`),`${ref.id} missing from baseline`);
  }
});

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

test('extended release validates and preserves every pilot byte and generation input', () => {
  assert.equal(dataset.verify(), 33);
  assert.equal(pilot.verify(), 24);
  for (const [path, digest] of Object.entries(pilot.release.files)) {
    assert.equal(dataset.release.files[path], digest, path);
    assert.deepEqual(readFileSync(`${root}/${path}`), readFileSync(`${previousRoot}/${path}`), path);
  }
  for (const set of ['websites', 'presentations'] as const) {
    for (const ref of pilot.release.datasets[set]) {
      const upgraded = ['web_return_strict','web_return_free'].includes(ref.id) ? {...ref,version:3} : ref;
      assert.deepEqual(dataset.input(set, upgraded), pilot.input(set, ref));
    }
  }
});

test('return tasks extend only evaluation rules and versioned family links', () => {
  for (const id of ['web_return_strict','web_return_free']) {
    const old=JSON.parse(readFileSync(`${previousRoot}/evaluation/criteria/crit_${id}@2.json`,'utf8'));
    const current=record('evaluation/criteria',{id:`crit_${id}`,version:3});
    assert.deepEqual(current.requirements.slice(0,old.requirements.length),old.requirements);
    assert.deepEqual(current.facts,old.facts);
    assert.deepEqual(current.prohibitions,old.prohibitions);
    assert.deepEqual(current.requirements.slice(old.requirements.length).map((r:any)=>r.id),['R_REPEAT','R_AUDIENCE']);
  }
});

test('workshop v2 moves scoring policy out of an individual criterion without changing input', () => {
  const parent=new Dataset(parentRoot);
  assert.equal(parent.verify(),33);
  assert.deepEqual(dataset.input('websites',{id:'web_workshop_compare',version:2}),
    parent.input('websites',{id:'web_workshop_compare',version:1}));
  for (const [path,digest] of Object.entries(parent.release.files)) {
    assert.equal(dataset.release.files[path],digest,path);
    assert.deepEqual(readFileSync(`${root}/${path}`),readFileSync(`${parentRoot}/${path}`),path);
  }
  const old=JSON.parse(readFileSync(`${parentRoot}/evaluation/criteria/crit_web_workshop_compare@1.json`,'utf8'));
  const current=record('evaluation/criteria',{id:'crit_web_workshop_compare',version:2});
  assert.ok(old.requirements.some((r:any)=>r.id==='R_SPEC_2'));
  assert.ok(!current.requirements.some((r:any)=>r.id==='R_SPEC_2'));
  assert.ok(current.requirements.find((r:any)=>r.id==='R_FORM').quality_context.allowed_repetition.length);
  assert.deepEqual(current.facts,old.facts);
  assert.deepEqual(current.prohibitions,old.prohibitions);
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
  const a = record('generation/presentations',{id:'pres_service_repeat_clean',version:1});
  const b = record('generation/presentations',{id:'pres_service_repeat_echo',version:1});
  for (const key of ['kind','scope','count','goal','audience','prompt','stage','structure','content_types','source_state','split']) {
    assert.deepEqual(a[key],b[key],key);
  }
  assert.deepEqual(a.source_refs,[b.source_refs[0]]);
  const x=record('evaluation/criteria',a.criteria), y=record('evaluation/criteria',b.criteria);
  assert.deepEqual(x.requirements,y.requirements);
  assert.deepEqual(x.facts,y.facts);
  assert.deepEqual(x.prohibitions,y.prohibitions);
  assert.equal(record('generation/sources', b.source_refs[1]).text.split('\n').length,2);
});

test('comparison form pair holds source and facts while adding only a table constraint', () => {
  const a=record('generation/websites',{id:'web_route_product',version:1});
  const b=record('generation/websites',{id:'web_route_product_table',version:1});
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
  const common=(rules:any[])=>rules.filter(rule=>!['R_FORM','R_TABLE_PRESENT','R_TABLE_ROLE'].includes(rule.id));
  assert.deepEqual(common(x.requirements),common(y.requirements));
  assert.equal(x.requirements.find((rule:any)=>rule.id==='R_FORM').applicability.freedom,'free');
  assert.equal(y.requirements.find((rule:any)=>rule.id==='R_FORM').applicability.freedom,'constrained');
  const table=y.requirements.find((rule: any)=>rule.id==='R_TABLE_PRESENT');
  assert.deepEqual(table.check,{method:'widget_count',selector:{scope:'widget',widget_type:'table',cardinality:'count'},expected:{minimum:1}});
  assert.ok(!x.requirements.some((rule: any)=>rule.id==='R_TABLE_PRESENT'));
});

test('product comparison table compiles with real catalog slots and source-backed data', () => {
  assert.ok(catalog('page').some(entry=>entry.id==='table'));
  assert.deepEqual(slots('table','page').map(slot=>slot.type),['text','table']);
  const source=dataset.input('websites',{id:'web_route_product_table',version:1}).request.sources;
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
  const ref={id:'pres_handover_load',version:1};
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
    if (pilot.release.datasets[set].some(old=>old.id===ref.id) || ref.id==='pres_handover_load') continue;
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
  const input=dataset.input('websites',{id:'web_route_product_table',version:1});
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
    if (pilot.release.datasets[set].some(old=>old.id===ref.id)) continue;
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

