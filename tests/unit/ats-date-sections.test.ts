import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResumeStructure } from '../../lib/ats-resume-parse';
import { buildFactChecks } from '../../lib/ats-fact-checks';
import { checkAtsCompatibility } from '../../lib/ats-checker';

function dateCheck(text: string) {
  return buildFactChecks(parseResumeStructure(text), checkAtsCompatibility(text)).find((c) => c.id === 'fact-dates');
}

test('education year ranges do not trigger missing employment months', () => {
  const text = 'Alex Example\nPROFESSIONAL EXPERIENCE\nEngineer | Example Co | Jan 2021 - Present\n- Built reports.\nEngineer | Other Co | Jun 2018 - Dec 2020\nEDUCATION\nB.Tech | University | 2014 - 2018';
  assert.equal(dateCheck(text)?.status, 'pass');
  assert.deepEqual(parseResumeStructure(text).yearOnlyDateLines, []);
});

test('year-only employment still gets a specific, grounded suggestion', () => {
  const text = 'EXPERIENCE\nEngineer | Example Co | 2021 - 2024\nEDUCATION\nDegree | 2014 - 2018';
  assert.equal(dateCheck(text)?.status, 'warn');
  assert.deepEqual(dateCheck(text)?.quotes?.map((q) => q.text), ['Engineer | Example Co | 2021 - 2024']);
});

test('education months and prose containing May do not establish job date precision', () => {
  const text = 'EXPERIENCE\nEngineer | 2021 - 2024\n- May improve reporting.\nEDUCATION\nUniversity | May 2018';
  assert.equal(dateCheck(text)?.status, 'warn');
  assert.equal(parseResumeStructure(text).hasMonthInDates, false);
});
