import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, readDraft, saveBody } from './draft.ts'

const sample = {
  title: '  Test draft ',
  contentText: '  Copy is preserved.  ',
  tags: ['EMAIL', 'PRODUCT'],
  imageUrl: 'https://res.cloudinary.com/test/image/upload/fixture.png',
  imagePublicId: 'fixture',
  imageAltText: '  Pine trees.  ',
  imageName: 'trees.png',
  imageAuditData: { image: { name: 'trees.png' }, findings: [] },
  imageAuditReceiptId: 'art',
  textAuditReceiptId: 'copy',
  semanticStatus: 'unavailable',
  findings: [{ category: 'CLAIM', title: 'Check price' }],
}

test('saving a reopened draft keeps receipt IDs and guards against stale writes', () => {
  const body = saveBody(readDraft(sample), 'brand', '2026-03-02T00:00:00.000Z')
  assert.equal(body.title, 'Test draft')
  assert.equal(body.contentText, sample.contentText)
  assert.equal(body.textAuditReceiptId, 'copy')
  assert.equal(body.imageAuditReceiptId, 'art')
  assert.equal(body.imageAltText, 'Pine trees.')
  assert.equal(body.expectedUpdatedAt, '2026-03-02T00:00:00.000Z')
  assert.deepEqual(body.tags, sample.tags)
  assert.equal('findings' in body, false)
  assert.equal('imageAuditData' in body, false)
})

test('partial copy reviews remain partial when reopened', () => {
  const { audit } = readDraft(sample)
  assert.equal(audit.semanticStatus, 'unavailable')
  assert.deepEqual(audit.findings, sample.findings)
})
test('a stale image keeps the saved asset and requires new consent', () => {
  const draft = readDraft({ ...sample, imageAuditReceiptId: null })
  assert.equal(draft.artwork.report, undefined)
  assert.equal(draft.artwork.consent, false)
  const body = saveBody(draft, 'brand')
  assert.equal(body.imageUrl, sample.imageUrl)
  assert.equal(body.imageAuditReceiptId, null)
  assert.equal(body.imagePublicId, 'fixture')
})
test('removing artwork clears all related fields without losing the copy audit', () => {
  const body = saveBody({ ...readDraft(sample), artwork: blank.artwork }, 'brand')
  for (const key of ['imageName', 'imageUrl', 'imageAltText', 'imageAuditReceiptId', 'imagePublicId'])
    assert.equal(body[key], null)
  assert.equal(body.textAuditReceiptId, 'copy')
})
test('stale results without a receipt stay out of the studio', () => {
  const draft = readDraft({ ...sample, textAuditReceiptId: null })
  assert.equal(draft.audit, undefined)
  const body = saveBody(draft, 'brand')
  assert.equal(body.textAuditReceiptId, null)
  assert.equal(body.imageAuditReceiptId, 'art')
})
