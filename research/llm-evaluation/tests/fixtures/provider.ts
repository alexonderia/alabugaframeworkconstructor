import type {Arguments, StatusPayload} from '../../bridge/protocol';

export const modelStatus = (model: string): StatusPayload => ({model, version: 'fixture', digest: 'fixture', context: 4096});

type FixtureInput = {args: Arguments; index: number | null; count: number; kind: 'page' | 'presentation'};
const facts = [
  'Практикум «Люмен» знакомит новых сотрудников с учётом заявок.',
  'Практикум проходит 14 мая.',
  'Практикум начинается в 10:00.',
];

export function fixtureResponse({args, index, count, kind}: FixtureInput) {
  // Fixtures use the supplied schema to pick from the few known Lumen response shapes.
  const properties = args.format.properties as Record<string, any>;
  if (properties.sections) {
    const titles = kind === 'page' ? ['О практикуме', 'Расписание', 'Регистрация'] :
      ['Цель практикума', 'Расписание'];
    const fields = properties.sections.items.properties;
    return {title: 'Практикум «Люмен»', sections: Array.from({length: count}, (_, i) => ({
      title: titles[i], composition: kind === 'page' && i === 2 ? 'cta' : 'text',
      purpose: fields.purpose.enum ? fields.purpose.enum[i] : titles[i],
    }))};
  }
  const content = Object.fromEntries(Object.entries(properties.content.properties).map(([slot, field]: [string, any]) => {
    const p = field.properties;
    if (p.href) return [slot, {label: p.label.const ?? 'Зарегистрироваться',
      href: p.href.const ?? p.href.enum.find((url: string) => url) ?? ''}];
    const heading = p.heading.const ?? (index === 1 ? 'Расписание' : index === 2 ? 'Регистрация' : 'Цель практикума');
    if (p.sourceId) {
      const id = 'F' + ((index ?? 0) + 1);
      return [slot, {heading, sourceId: p.sourceId.enum.includes(id) ? id : p.sourceId.enum[0]}];
    }
    const copy = index === 2 ? 'Перейдите на страницу регистрации практикума.' : facts[index ?? 0];
    return [slot, {heading, text: p.text.const ?? copy}];
  }));
  return {composition: properties.composition.const, content};
}
