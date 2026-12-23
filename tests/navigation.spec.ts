import {test,expect,type Page} from '@playwright/test';

async function referenceSite(page:Page){
 await page.goto('/demo/');
 const base=new URL((await page.getByRole('link',{name:'Справочник Framework',exact:true}).getAttribute('href'))!,page.url());
 base.search='';base.hash='';if(!base.pathname.endsWith('/'))base.pathname+='/';
 // The independently deployed docs site is a remote dependency, not a second checkout.
 await page.route(url=>url.origin===base.origin&&url.pathname.startsWith(base.pathname),route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><meta charset="utf-8"><h1>Справочник Framework</h1></html>'}));
 return base;
}

test('root and index bookmarks open Framework documentation and retain query and section',async({page})=>{
 const base=await referenceSite(page);
 for(const entry of ['/?from=bookmark#buttons','/index.html?from=bookmark#colors']){
  const source=new URL(entry,'http://constructor.invalid'),expected=new URL(base);
  expected.search=source.search;expected.hash=source.hash;
  await page.goto(entry);await expect(page).toHaveURL(expected.href);
  await expect(page.getByRole('heading',{name:'Справочник Framework'})).toBeVisible();
 }
});

test('legacy component demos open independently deployed examples with their parameters',async({page})=>{
 const base=await referenceSite(page);
 for(const name of ['panel','form','slides','showcase']){
  const path=`demos/${name}.html`,query=name==='showcase'?'?kind=presentation&from=bookmark#slide-2':'';
  const expected=new URL(path+query,base);
  await page.goto('/'+path+query);await expect(page).toHaveURL(expected.href);
  await expect(page.getByRole('heading',{name:'Справочник Framework'})).toBeVisible();
 }
});

test('project help opens the full workspace documentation in a new tab',async({page})=>{
 await page.goto('/builder/');
 await page.getByRole('link',{name:'Помощь',exact:true}).click();
 const [guide]=await Promise.all([page.context().waitForEvent('page'),page.getByRole('dialog',{name:'Помощь',exact:true}).getByRole('link',{name:'Открыть документацию ↗'}).click()]);
 await expect(guide).toHaveURL(/\/docs\/ru\/projects\.html$/);
 await expect(guide.getByRole('heading',{level:1})).toHaveText('Проекты, материалы и рабочее пространство');
 await expect(guide.getByRole('heading',{name:'Локальная библиотека и корзина',exact:true})).toBeVisible();
 await guide.close();
});

test('project samples link reveals the demo gallery',async({page})=>{
 await page.goto('/builder/');
 await page.getByRole('link',{name:'Посмотреть образцы',exact:true}).click();
 await page.getByRole('dialog',{name:'Образцы проектов',exact:true}).getByRole('link',{name:'Посмотреть все образцы ↗'}).click();
 await expect(page).toHaveURL(/\/demo\/(index\.html)?#examples$/);
 await expect(page.getByRole('heading',{name:'Готовые образцы',exact:true})).toBeInViewport();
});
