/**
 * Opt-in Edge regression against private local files. No names, document text,
 * contact details or credentials go into source control or the JSON evidence.
 * Set ATS_CORPUS to a local directory, ATS_MANIFEST to a JSON list of
 * { file, same, score, b, issues } where same is the SHA256 of the file.
 * Set ATS_EVIDENCE to a private directory outside the repository.
 */
import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';

type Entry = { file: string; same: string; score: number | null; b: number; issues: string[] };
const { ATS_CORPUS, ATS_MANIFEST, ATS_EVIDENCE, ATS_ROWS } = process.env;
const rows: Entry[] =
  ATS_MANIFEST && ATS_CORPUS && ATS_EVIDENCE ? JSON.parse(readFileSync(ATS_MANIFEST, 'utf8')) : [];
const subset = ATS_ROWS?.split(',').map(Number);
test.use({
  channel: 'msedge',
  trace: 'off',
  screenshot: 'off',
  video: 'off',
  storageState: { cookies: [], origins: [] },
});
rows.forEach((entry, index) => {
  const id = index + 1;
  if (subset && !subset.includes(id)) return;
  test('guest upload ' + id, async ({ page }) => {
    test.setTimeout(110000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.name));
    const file = join(ATS_CORPUS!, basename(entry.file));
    const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
    expect(digest).toBe(entry.same);
    const evidence = (suffix: string) => join(ATS_EVIDENCE!, String(id) + suffix);
    await page.goto('/free-tools/ats-score-checker');
    await page.locator('input[type=file]').setInputFiles(file);
    const resPromise = page.waitForResponse(
      (r) => r.url().endsWith('/api/ats-checker') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Check my resume score' }).click();
    const res = await resPromise;
    expect(res.status()).toBe(200);
    const data = await res.json();
    const score = data.report.scoreWithheld ? null : data.overallScore;
    const checks = data.report.categories
      .filter((c: { locked: boolean }) => !c.locked)
      .flatMap((c: { checks: unknown[] }) => c.checks);
    const issues = checks
      .filter((c: { status: string }) => ['warn', 'fail'].includes(c.status))
      .map((c: { id: string }) => c.id);
    await expect(page.getByText('Your resume report', { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(
      page.getByText(new RegExp('^What to improve|^Checks complete|^Reading check')).first(),
    ).toBeVisible();
    if (score === null) {
      await expect(page.getByRole('img', { name: /ATS score/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Upload (a searchable file|your completed resume)/ })).toBeVisible();
      expect(data.preview).toBeFalsy();
    } else {
      await expect(page.getByRole('img', { name: 'ATS score ' + score + ' out of 100' })).toBeVisible();
      await expect(
        page.getByText(new RegExp('\\b' + data.stats.bulletCount + ' list items\\b')).first(),
      ).toBeVisible();
      await expect(page.getByText('How your score is calculated')).toBeVisible();
    }
    if (entry.file.toLowerCase().endsWith('.pdf'))
      await expect(page.getByRole('img', { name: 'Uploaded PDF page 1' })).toBeVisible({
        timeout: 20000,
      });
    if ([1, 3, 12, 16, 17, 18, 19, 22, 24, 27, 28, 29, 33, 35, 40, 43, 44].includes(id)) {
      await page.screenshot({ path: evidence('-report.png') });
    }
    let located = false;
    if ([28, 35, 40].includes(id)) {
      const show = page.getByRole('button', { name: /Show on resume/ }).first();
      await show.click();
      await expect(page.locator('[data-highlight=issue]').first()).toBeVisible({ timeout: 15000 });
      located = true;
      await page.screenshot({ path: evidence('-highlight.png') });
    }
    if (id === 28) {
      await page.getByText('How your score is calculated').click();
      await expect(page.getByText('Readability and contact details', { exact: true })).toBeVisible();
      await page.screenshot({ path: evidence('-details.png') });
      await page.getByText('How your score is calculated').click();
      await page.setViewportSize({ width: 375, height: 812 });
      await page.getByText('Your resume report', { exact: true }).scrollIntoViewIfNeeded();
      const counts = await page.getByText(/words · .*list items/).boundingBox();
      expect(counts?.x).toBeGreaterThanOrEqual(0);
      await page.screenshot({ path: evidence('-mobile.png') });
      expect(await page.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth + 1)).toBe(
        true,
      );
    }
    writeFileSync(
      evidence('.json'),
      JSON.stringify({
        id,
        digest,
        score,
        b: data.stats.bulletCount,
        issues,
        errors,
        located,
        preview: !!data.preview,
      }),
    );
    expect(errors).toEqual([]);
    expect(score).toBe(entry.score);
    expect(data.stats.bulletCount).toBe(entry.b);
    expect(issues.sort()).toEqual([...entry.issues].sort());
  });
});
