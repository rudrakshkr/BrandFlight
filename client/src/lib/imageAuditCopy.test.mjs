import test from 'node:test'
import assert from 'node:assert/strict'
import { imageIssues } from './imageAuditCopy.ts'

test('legacy contrast warnings are grouped without altering saved receipts', () => {
  const regions = ['First', 'Second'].map((text) => ({
    text,
    location: 'top',
    backgroundType: 'VARIABLE',
    evaluation: 'MANUAL_REVIEW',
    targetRatio: 4.5,
  }))
  const findings = regions.map((r) => ({
    title: 'Text contrast needs manual review',
    category: 'ACCESSIBILITY',
    ruleCode: 'ACCESSIBILITY-02',
    severity: 'WARNING',
    evidence: `Visible text: "${r.text}"; Region: top;`,
  }))
  const audit = { findings, image: { textContrastAnalysis: { regions } } }
  const actual = imageIssues(audit)
  assert.equal(actual.length, 1)
  assert.match(actual[0].evidence, /First/)
  assert.match(actual[0].evidence, /Second/)
  assert.equal(audit.findings.length, 2)
  assert.equal(audit.findings[0].evidence, 'Visible text: "First"; Region: top;')
})

test('a logo and a palette warning under one rule remain separate', () => {
  const findings = ['Check logo', 'Check colors'].map((title) => ({
    title,
    category: 'VISUAL',
    ruleCode: 'VISUAL-01',
  }))
  assert.deepEqual(imageIssues({ findings }), findings)
})
