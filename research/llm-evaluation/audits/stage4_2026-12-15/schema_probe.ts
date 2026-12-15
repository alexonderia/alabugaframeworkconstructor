import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {assertSchema} from '../../bridge/schema';
const root=new URL('../../datasets/development_extended_2026_v2/',import.meta.url);
const release=JSON.parse(readFileSync(new URL('release.json',root),'utf8'));
const records:any[]=[];
for(const path of Object.keys(release.files)){
  if(!path.endsWith('.json'))continue;
  const entity=path.startsWith('evaluation/criteria/')?'Criteria':
    path.startsWith('evaluation/families/')?'FamilyEvaluation':
    path.startsWith('evaluation/rubrics/')?'EvaluationResource':
    path.startsWith('generation/families/')?'Family':
    path.startsWith('generation/sources/')?'Source':
    path.startsWith('generation/verified_inputs/')?'VerifiedInput':'Task';
  const value=JSON.parse(readFileSync(new URL(path,root),'utf8'));
  assertSchema(entity==='EvaluationResource'?'configurations':'dataset',entity,value);
  records.push({path,entity,status:'schema_valid'});
}
writeFileSync(fileURLToPath(new URL('./schema_evidence.json',import.meta.url)),JSON.stringify(records,null,2)+'\n');
console.log('Schema valid records (including inactive versions):',records.length);
