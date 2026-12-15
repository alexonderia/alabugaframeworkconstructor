/** Fixture-only audit evidence; does not execute evaluation methods or render. */
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {catalog, slots, generateDraft, newDraft, executeCommands, draftDocument, type AIProvider} from '@alabuga/ai';
import {validateDocument} from '@alabuga/framework/schema';
import {Dataset} from '../../bridge/dataset';

const dataset = new Dataset(fileURLToPath(new URL('../../datasets/development_extended_2026_v2/', import.meta.url)));
const output:any = {catalog: Object.fromEntries((['page','presentation'] as const).map(kind =>
  [kind, catalog(kind).map(c => ({...c, slots:slots(c.id,kind)}))])), probes: []};
for (const group of ['websites','presentations'] as const) for (const ref of dataset.release.datasets[group]) {
  if (!['web_route_product','web_route_product_table','web_workshop_compare','web_training_hierarchy',
    'web_supplier_pilot','pres_energy_decision','pres_handover_load','pres_service_repeat_clean',
    'pres_service_repeat_echo'].includes(ref.id)) continue;
  const input=dataset.input(group,ref);
  const probe:any={ref};
  const provider:AIProvider={contentOnly:true,
    status:async()=>({model:'audit-fixture',version:'fixture',digest:'fixture',context:8192}),
    generate:async(_system,_prompt,format)=>{
      const props:any=format.properties;
      const fields=props.sections.items.properties;
      probe.enum=fields.composition.enum;
      probe.purposes=fields.purpose.enum;
      return {title:'Проверка каталога',sections:Array.from({length:input.request.count},(_,i)=>({
        title:`Раздел ${i+1}`,composition:'text',purpose:fields.purpose.enum[i%fields.purpose.enum.length]}))};
    }};
  const result=await generateDraft(newDraft(input.request,'audit-fixture','fixture'),provider,input.materials,
    new AbortController().signal,async()=>{},async()=>[],undefined,{outlineOnly:true});
  probe.accepted_outline=result.outline;
  probe.errors=result.errors;
  probe.status=result.status;
  probe.warnings=result.warnings;
  assert.equal(result.outline.length,input.request.count,ref.id);
  assert.equal(result.awaitingOutline,true,ref.id);
  output.probes.push(probe);
}
const quoteInput=dataset.input('presentations',{id:'pres_welcome_quote_fill',version:2});
const quoteText=quoteInput.request.sources.split('\n')[2];
const quote=executeCommands({commands:[
  {tool:'createSection',composition:'quote',theme:'light',motion:'none'},
  {tool:'setQuote',slot:0,text:quoteText,author:'Учебный центр'},
]} as any,'presentation','quote',[],quoteInput.request.sources).section;
const document={schemaVersion:3,kind:'presentation',title:quoteInput.verified_state!.title,pages:[quote]};
const initial=newDraft(quoteInput.request,'audit-fixture','fixture');
initial.title=quoteInput.verified_state!.title;
initial.outline=quoteInput.verified_state!.outline;
initial.sections=[null];
const quoteProvider:AIProvider={contentOnly:true,
  status:async()=>({model:'audit-fixture',version:'fixture',digest:'fixture',context:8192}),
  generate:async()=>({composition:'quote',content:{slot0:{text:quoteText,author:'Учебный центр'}}})};
const nativeQuote=await generateDraft(initial,quoteProvider,quoteInput.materials,new AbortController().signal,
  async()=>{},async()=>[],0);
assert.equal(validateDocument(document).success,true);
assert.equal(nativeQuote.status.stage,'ready');
assert.deepEqual(nativeQuote.errors,{});
output.literal_counterexample={document,framework_valid:validateDocument(document).success,
  native_status:nativeQuote.status,native_errors:nativeQuote.errors,native_document:draftDocument(nativeQuote),
  note:'Static criterion counterexample: requested name occurs in quote text but author field is wrong; native fill also accepts the fixture. No criterion executor was run.'};
writeFileSync(fileURLToPath(new URL('./catalog_evidence.json',import.meta.url)),JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({catalog:Object.fromEntries(Object.entries(output.catalog).map(([k,v]:any)=>[k,v.map((c:any)=>c.id)])),
 probes:output.probes.map((p:any)=>({ref:p.ref,enum:p.enum,accepted:p.accepted_outline.map((x:any)=>x.composition)})),
 literal_counterexample_valid:output.literal_counterexample.framework_valid},null,2));
