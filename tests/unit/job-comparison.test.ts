import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JobComparison } from '../../app/_components/JobComparison';
import { compareJob } from '../../lib/job-comparison';

test('uses actual job terms, excludes benefits and preserves original evidence', () => {
  const resume = 'Built APIs in C++ and React.js.\nUsed NoSQL and JavaScript.';
  const job = 'Required skills: SQL, C++, Java\nNice to have:\n- React\n- Go\nBenefits:\nFree yoga';
  const rows = compareJob(resume, job);
  assert.deepEqual(rows.map(r => [r.text, r.priority, r.status]), [
    ['SQL', 'required', 'missing'], ['C++', 'required', 'matched'],
    ['Java', 'required', 'missing'], ['React', 'preferred', 'matched'],
    ['Go', 'preferred', 'missing'],
  ]);
  for (const row of rows) {
    assert.ok(job.includes(row.text));
    assert.equal(row.evidence.length > 0, row.status !== 'missing');
    for (const quote of row.evidence) assert.ok(resume.includes(quote));
  }
});

test('handles alternatives, conjunctions, aliases, negation and unknown phrases', () => {
  const rows = compareJob('Deployed to K8s.\nPython\nNo experience with Redis.\nCapacity planning',
    'Must have:\nJava, Python, or Go\nKubernetes and Redis\nCapacity planning\nPreferred: Redis');
  assert.deepEqual(rows.map(r => r.status), ['matched', 'partial', 'matched', 'missing']);
  assert.deepEqual(rows[1].gaps, ['Redis']);
  assert.deepEqual(rows[1].evidence, ['Deployed to K8s.']);
});

test('demands duration evidence for tenure and rejects substring collisions', () => {
  const jd = 'Requirements:\n3+ years of experience with Python';
  for (const r of ['Python', '2 years of Python', '5 years in Java. Python']) {
    assert.equal(compareJob(r, jd)[0].status, 'partial');
  }
  assert.equal(compareJob('4 years using Python', jd)[0].status, 'matched');
  const rows = compareJob('C# Reactive MongoDB NoSQL JavaScript', 'Required: C++, C, React, Go, SQL, Java');
  assert.deepEqual(rows.map(r => r.status), Array(6).fill('missing'));
});

test('renders original résumé evidence, status totals and empty state', () => {
  const render = (resume: string, job: string) => renderToStaticMarkup(createElement(JobComparison, { resume, job }));
  const html = render('Built <React> views', 'Required: React\nPreferred: Rust');
  assert.match(html, /1 matched/);
  assert.match(html, /1 missing/);
  assert.match(html, /Built &lt;React&gt; views/);
  assert.match(render('', ''), /Add a résumé/);
});

test('keeps parenthesized skill lists together and checks each tool', () => {
  const [item] = compareJob('Observability with Prometheus', 'Required: Observability (Prometheus, Grafana)');
  assert.equal(item.text, 'Observability (Prometheus, Grafana)');
  assert.equal(item.status, 'partial');
  assert.deepEqual(item.gaps, ['Grafana']);
});
