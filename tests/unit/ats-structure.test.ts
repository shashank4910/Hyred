import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAtsCompatibility } from '../../lib/ats-checker';
import { buildFactChecks } from '../../lib/ats-fact-checks';
import {
  parseResumeStructure,
  resumeContainsEvidence,
  sectionForLine,
  stripBullet,
} from '../../lib/ats-resume-parse';

function fact(text: string, id: string) {
  const parsed = parseResumeStructure(text);
  return buildFactChecks(parsed, checkAtsCompatibility(text)).find((c) => c.id === 'fact-' + id)!;
}

test('Word headings with inline list items keep the first item, without treating a birthday as tenure', () => {
  const text = [
    'Email-person@example.invalid',
    'Mob.-2025550100',
    'EDUCATIONAL QUALIFICATION:-\t- Completed a degree in 2021',
    'EXPERIENCE:-\t- 1 year working in a community clinic',
    '- Assisted the intake team with record keeping',
    'KEY STRENGTHS:-\t- Teamwork',
    'Personal details',
    'DOB: 09/11/1999',
  ].join('\n');
  const p = parseResumeStructure(text);
  assert.equal(p.bulletCount, 4);
  assert.ok(p.lines.includes('- 1 year working in a community clinic'));
  assert.equal(p.contact.email, 'person@example.invalid');
  assert.equal(p.contact.phone, '2025550100');
  assert.equal(fact(text, 'sections').status, 'pass');
  assert.equal(fact(text, 'dates').status, 'info');
  assert.deepEqual(p.dateTokens, []);
});

test('section boundaries are shared across headings, common aliases and spaced capitals', () => {
  const headings = {
    work: [
      'EXPERIENCE:-',
      'Example Experience',
      'Experience Summary',
      'Employment History',
      'PROFESSION AL EXP ERIENCE',
      'Internships',
      'Work History',
      'Experience- 3.5 years',
    ],
    projects: ['Selected Projects', 'Academic Projects', 'Project Experience', 'Personal Projects'],
    education: ['ACADEMICS', 'EDUCA T ION', 'Academic background', 'Education & Certifications'],
    skills: ['Areas of Expertise', 'Core Competencies', 'Technical Skill Set', 'Skills: SQL, Python'],
    other: ['Honors and Awards', 'Summary', 'Professional Profile', 'Certifications', 'Languages'],
  };
  for (const [expected, labels] of Object.entries(headings)) {
    for (const label of labels) assert.equal(sectionForLine(label), expected, label);
  }
  for (const body of [
    'Senior Project Engineer',
    'Example Technologies',
    'Experience in SQL',
    'User Experience',
    'Improved customer experience',
    'Good communication skills',
    'Experience: 5 years',
    '5 years of experience',
    '• Skills',
    'Work Experience : 2020-2021',
    'Languages: English',
  ])
    assert.equal(sectionForLine(body), undefined, body);
});

test('project portfolios retain their own section and never supply employment dates', () => {
  const p = parseResumeStructure(
    'Academic Projects\nPrototype | Jan 2020 - Dec 2021\nACADEMICS\n2018-2022\nSkills: SQL',
  );
  assert.deepEqual(
    p.sections.filter((s) => s.found).map((s) => s.label),
    ['Education', 'Skills', 'Projects'],
  );
  assert.deepEqual(p.dateTokens, []);
  assert.ok(p.lines.includes('SQL'));
});

test('abbreviated work dates and headings extracted after the date are recognized', () => {
  for (const period of [
    "Jan'23-Jun'23",
    'Jan’23 – Jun’23',
    "Sept. ' 22 to Present",
    'Jan 23 - Jun 23',
    'Apr-22 to Sep-23',
    '10/2023 - 01/2024',
    "Mar'2023 to Present",
    'Jan. 2023 - Now',
    'EmployerSep 2023 - Present',
  ]) {
    const text = 'Work Experience\nAnalyst | ' + period + '\nAcademics\n2014-2018';
    assert.equal(fact(text, 'dates').status, 'pass', period);
    assert.equal(parseResumeStructure(text).dateTokens.length, 1);
  }
  const columns =
    'Date of birth: 03/01/1998\nAnalyst | 08/2023 - 01/2024\nSkills\nAcademics\nWork Experience';
  assert.equal(fact(columns, 'dates').status, 'pass');
  assert.deepEqual(parseResumeStructure(columns).dateTokens, ['Analyst | 08/2023 - 01/2024']);
});

test('year-only advice quotes only the relevant job, even with mixed date formats', () => {
  const raw = [
    'Work History',
    "Analyst | Apr'21 - Present",
    'Assistant | 2019-2021',
    '- Compiled reports for 2018-2019',
    'Academic qualifications',
    '2014-2018',
  ].join('\n');
  const dates = fact(raw, 'dates');
  assert.equal(dates.status, 'warn');
  assert.deepEqual(dates.quotes, [{ text: 'Assistant | 2019-2021' }]);
  assert.ok(resumeContainsEvidence(raw, dates.quotes![0].text));
  for (const line of ['DOB: 04/02/1995', '13/2023', 'May 12', 'Marching 2024', '- Won in Jan 2021']) {
    assert.equal(fact('Work Experience\n' + line, 'dates').status, 'info', line);
  }
});

test('contact recovery handles late columns, labels, broken email domains and spaced PDF digits', () => {
  for (const line of [
    'Ph.2025550100',
    '2025550100 | City, State',
    'Example+1-2025550100',
    '(+1) 202 555 0100',
  ]) {
    const phone = parseResumeStructure('heading\n'.repeat(15) + line).contact.phone;
    assert.ok(phone?.replace(/\D/g, '').endsWith('2025550100'), line);
  }
  assert.equal(parseResumeStructure('user@example.\norg\nSkills').contact.email, 'user@example.org');
  const c = parseResumeStructure('Name +1-2 0 2 5 5 5 0 1 0 0 u s e r@e x a m p l e. o r g').contact;
  assert.equal(c.email, 'user@example.org');
  assert.equal(c.phone, '+1-2025550100');
  for (const line of [
    '2020-2024',
    '2021\n2022\n2023',
    'DOB 07-12-1990',
    'ID: 1234567890',
    'Processed 1234567890 transactions',
    'https://example.org/1234567890',
  ]) {
    assert.equal(parseResumeStructure(line).contact.phone, undefined, line);
  }
});

test('list markers need content and do not consume signs, decimals or years', () => {
  for (const marker of ['•', '✓', '✔', '◦', '\uf0b7', '\uf0d8', '\uf076', '1.', '2)', '(3)', '—', '▪']) {
    const line = marker + ' Built a small reporting tool.';
    assert.equal(stripBullet(line), 'Built a small reporting tool.');
    assert.equal(parseResumeStructure(line).bulletCount, 1);
    assert.equal(parseResumeStructure(marker).bulletCount, 0);
  }
  for (const line of ['  plain text  ', '-30% lower costs', '2.5 years', '2024. Analyst', '---']) {
    assert.equal(stripBullet(line), line.trim());
    assert.equal(parseResumeStructure(line).bulletCount, 0);
  }
  assert.equal(parseResumeStructure('• +1 202 555 0100\n• user@example.org').bulletCount, 0);
});
