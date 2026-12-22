import {chooseNewProject} from './new-project-helper';
import {widgetTools} from './property-helper';
import {chooseOption} from './choose-option';
import {openEditor} from './open-editor';
import {savedDocument} from './project-helper';
import {test,expect} from '@playwright/test';
import axe from 'axe-core';
import {pathToFileURL} from 'node:url';
const stored=savedDocument;
test('catalog theme matches insertion and navigation links use a section picker',async({page})=>{
 await openEditor(page);await page.locator('.project-menu summary').click();await chooseNewProject(page, 'new-page');await page.locator('#end-add button').click();await chooseOption(page.getByLabel('Оформление композиции',{exact:true}),'contrast');await expect(page.locator('[data-template=header] .af-composition')).toHaveClass(/af-theme--contrast/);await page.locator('[data-template=header]').click();await expect(page.locator('#canvas header.af-page')).toHaveClass(/af-theme--contrast/);
 const nav=page.locator('#canvas header.af-page .af-widget').last();await nav.hover();await (await widgetTools(page,nav)).getByRole('button',{name:'Настройки блока',exact:true}).click();const id=(await stored(page)).pages[0].id;await chooseOption(page.getByLabel('Переход к секции',{exact:true}).first(),id);await expect.poll(async()=>(await stored(page)).pages[1].widgets[1].content[0].href).toBe('#'+id);
 await page.locator('#close-inspector').click();await page.locator('.project-menu summary').click();await chooseNewProject(page, 'demo-page');expect(await page.locator('.canvas-scroll').evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
});
test('builder edits compositions motion modal actions and exports offline',async({page},info)=>{
 await openEditor(page);await page.locator('.project-menu summary').click();await chooseNewProject(page, 'demo-page');await expect(page.locator('#canvas .af-page')).toHaveCount(10);
 const quote=page.getByRole('textbox',{name:'Цитата на странице',exact:true});await quote.fill('Новая сильная мысль.');await quote.blur();
 const box=page.locator('#canvas .af-widget--quote');await box.hover();await (await widgetTools(page,box)).getByRole('button',{name:'Настройки блока',exact:true}).click();await page.locator('#properties details[data-setting=behavior] > summary').click();await page.locator('#properties details').getByText('Дополнительно: движение',{exact:true}).click();await chooseOption(page.getByLabel('Эффект',{exact:true}),'scale');await expect.poll(async()=>(await stored(page)).pages[7].widgets[0].motion.effect).toBe('scale');await page.locator('#close-inspector').click();
 await chooseOption(page.locator('#device'),'mobile');await expect(page.locator('#canvas')).toHaveCSS('width','390px');await page.locator('#preview').click();await page.frameLocator('.project-preview iframe').locator('[data-action-id]').first().click();await expect(page.frameLocator('.project-preview iframe').locator('dialog[open]')).toBeVisible();await page.keyboard.press('Escape');
 await page.locator('.preview-toolbar .af-btn:not(.af-btn--ghost)').first().click();const event=page.waitForEvent('download');await page.locator('#export').click();const file=await event,path=info.outputPath('landing.html');await file.saveAs(path);await page.route(/^https?:\/\//,r=>r.abort());await page.goto(pathToFileURL(path).href);await expect(page.locator('.af-quote')).toContainText('Новая сильная мысль.');expect(await page.locator('img').evaluateAll(nodes=>nodes.every(n=>(n as HTMLImageElement).complete&&(n as HTMLImageElement).naturalWidth>0))).toBe(true);await page.locator('[data-action-id]').first().click();await expect(page.locator('dialog[open]')).toBeVisible();
});
test('section settings preserve content and reject incompatible composition',async({page})=>{
 await openEditor(page);await page.locator('.project-menu summary').click();await chooseNewProject(page, 'demo-page');await chooseOption(page.locator('#pages'),'3');await page.locator('#page-settings-open').click();const before=(await stored(page)).pages[3].widgets;
 await chooseOption(page.getByLabel('Шаблон секции',{exact:true}),'steps');await expect.poll(async()=>(await stored(page)).pages[3].composition).toBe('steps');expect((await stored(page)).pages[3].widgets).toEqual(before);
 await chooseOption(page.getByLabel('Шаблон секции',{exact:true}),'gallery');await expect(page.locator('#status')).toContainText('другие места');await page.getByRole('button',{name:'Оставить текущую композицию',exact:true}).click();expect((await stored(page)).pages[3].composition).toBe('steps');await page.locator('#section-tab-style').click();await chooseOption(page.getByLabel('Фирменная тема',{exact:true}),'contrast');await expect(page.locator('#canvas .af-page').nth(3)).toHaveClass(/af-theme--contrast/);
});
