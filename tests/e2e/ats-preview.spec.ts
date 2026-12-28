import {test, expect} from '@playwright/test';
import {jsPDF} from 'jspdf';

test('free ATS scan shows real counts and renders both original PDF pages',async({page})=>{
  test.setTimeout(60000);
  const doc=new jsPDF();
  doc.setFillColor(27,60,90);
  doc.rect(0,0,50,297,'F');
  doc.text('Alex Example',65,40);
  doc.text('Experience',65,60);
  doc.text('Built SQL reports for 20 teams from 2022 to 2025.',65,80);
  doc.addPage();
  doc.text('Education',25,35);
  doc.text('Bachelor of Science in Statistics, 2021',25,55);
  await page.goto('/free-tools/ats-score-checker');
  await page.locator('input[type=file]').setInputFiles({
    name:'columns.pdf', mimeType:'application/pdf',buffer:Buffer.from(doc.output('arraybuffer')),
  });
  const reply=page.waitForResponse(r=>r.url().endsWith('/api/ats-checker') && r.request().method()==='POST');
  const start=Date.now();
  await page.getByRole('button',{name:'Check my resume score'}).click();
  const progress=page.getByRole('region',{name:'Resume scan progress'});
  await expect(progress).toBeVisible();
  const result=await (await reply).json();
  await expect(progress).toContainText(result.stats.wordCount+' words read');
  await expect(page.getByText('Your resume report')).toBeVisible({timeout:30000});
  expect(result.report.pageWords).toHaveLength(2);
  expect(result.report.pageWords.every((n:number)=>n>0)).toBe(true);
  expect(result.report).not.toHaveProperty('parseRatePercent');
  await expect(page.getByText('How your score is calculated')).toBeVisible();
  expect(Date.now()-start).toBeGreaterThanOrEqual(10000);
  const canvas=page.getByRole('img',{name:'Uploaded PDF page 1'});
  await expect(canvas).toBeVisible({timeout:12000});
  const pixel=await canvas.evaluate((c:HTMLCanvasElement)=>[...c.getContext('2d')!.getImageData(10,10,1,1).data]);
  // jsPDF rounds each color channel to a decimal fraction of 1.
  for(const [channel,value] of [27,60,90,255].entries()) {
    expect(Math.abs(pixel[channel]-value)).toBeLessThanOrEqual(2);
  }
  await page.getByRole('button',{name:'Next page'}).click();
  await expect(page.getByRole('img',{name:'Uploaded PDF page 2'})).toBeVisible();
  await expect.poll(()=>canvasOnPageTwo()).toEqual([255,255,255,255]);
  function canvasOnPageTwo() {
    return page.getByRole('img',{name:'Uploaded PDF page 2'})
      .evaluate((c:HTMLCanvasElement)=>[...c.getContext('2d')!.getImageData(10,10,1,1).data]);
  }
  await expect(page.getByRole('button',{name:'ATS text'})).toHaveCount(0);
  await page.getByRole('button',{name:'Date format',exact:true}).click();
  await expect(canvas).toBeVisible();
  const marker=page.locator('[data-highlight="issue"]').first();
  await expect(marker).toBeVisible();
  const before=await marker.boundingBox();
  await page.getByRole('button',{name:'Zoom in'}).click();
  await expect.poll(async()=> (await marker.boundingBox())!.width / before!.width).toBeCloseTo(1.25,1);
  await page.getByRole('button',{name:'Clear highlight'}).click();
  await expect(marker).toHaveCount(0);
});
