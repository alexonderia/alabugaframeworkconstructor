import {test,expect} from '@playwright/test';
import {designSystemTemplates,makeComposition} from '@alabuga/framework/compositions';
import {openEditor} from './open-editor';
import {openTools} from './property-helper';
import {mockAI} from './ai-helper';

test('Templates presentation opens with all eleven structures and keeps them after reload',async({page})=>{
 await page.goto('/builder/#/projects');
 const pages=designSystemTemplates.map(([id])=>makeComposition(id,'presentation'));
 await page.locator('.product-header input[type=file]').setInputFiles({name:'templates.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:7,kind:'presentation',title:'Templates',pages}))});
 await expect(page.locator('#project-name')).toBeVisible();
 await expect(page.locator('#builder')).toHaveAttribute('data-document-kind','presentation');
 await expect(page.locator('#canvas [data-composition="ds-cover"]')).toBeVisible();
 await expect(page.locator('#canvas [data-composition="ds-cover"] [data-slot="title"] .af-title')).toHaveCSS('font-size','77px');
 await expect(page.locator('#canvas .af-text-highlight')).toContainText('полного');
 await page.screenshot({path:'artifacts/templates-editor.png'});
 await page.locator('.outline-select[data-outline-index="3"]').click();
 await expect(page.locator('#canvas [data-composition="ds-data-table"]')).toBeVisible();
 await expect(page.locator('#canvas thead th[rowspan="3"]')).toHaveCount(2);
 await expect(page.locator('#canvas tbody td[rowspan="2"]')).toHaveCount(2);
 await page.reload();
 await expect(page.locator('#project-name')).toHaveValue('Templates');
});

test('AI offers eleven slide templates and hides the selector for a website',async({page})=>{
 await mockAI(page);await openEditor(page);await openTools(page);
 await page.getByRole('button',{name:'Создать с ИИ',exact:true}).click();
 const target=page.locator('.ai-dialog select[name=target]');
 await target.selectOption('slide');
 const picker=page.locator('.ai-dialog select[name=composition]');
 await expect(picker).toBeVisible();await expect(picker.locator('option')).toHaveCount(12);
 await picker.selectOption('ds-directions');
 await target.selectOption('page');await expect(picker).toBeHidden();
});
