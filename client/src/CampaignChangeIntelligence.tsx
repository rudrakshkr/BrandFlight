import { useMemo } from 'react'

type SavedRevision = {
  id: string
  version: number
  contentText: string
  imageAltText: string | null
  imageUrl: string | null
  imagePublicId: string | null
}

type DiffPart = { type: 'same' | 'added' | 'removed'; text: string }

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? []
}

function buildWordDiff(
  previousText: string,
  currentText: string,
): {
  parts: DiffPart[]
  added: number
  removed: number
  limited: boolean
} {
  const previous = tokenize(previousText)
  const current = tokenize(currentText)
  const maxTokens = 850
  if (previous.length > maxTokens || current.length > maxTokens) {
    return { parts: [], added: 0, removed: 0, limited: true }
  }

  const width = current.length + 1
  const table = new Uint16Array((previous.length + 1) * width)
  for (let i = previous.length - 1; i >= 0; i -= 1) {
    for (let j = current.length - 1; j >= 0; j -= 1) {
      const cell = i * width + j
      table[cell] =
        previous[i] === current[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }

  const operations: DiffPart[] = []
  const push = (type: DiffPart['type'], text: string) => {
    const last = operations[operations.length - 1]
    if (last?.type === type) last.text += text
    else operations.push({ type, text })
  }

  let i = 0
  let j = 0
  while (i < previous.length && j < current.length) {
    if (previous[i] === current[j]) {
      push('same', current[j])
      i += 1
      j += 1
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      push('removed', previous[i])
      i += 1
    } else {
      push('added', current[j])
      j += 1
    }
  }
  while (i < previous.length) {
    push('removed', previous[i])
    i += 1
  }
  while (j < current.length) {
    push('added', current[j])
    j += 1
  }

  const countWords = (text: string) => (text.match(/[^\s]+/g) ?? []).length
  return {
    parts: operations,
    added: operations
      .filter((part) => part.type === 'added')
      .reduce((sum, part) => sum + countWords(part.text), 0),
    removed: operations
      .filter((part) => part.type === 'removed')
      .reduce((sum, part) => sum + countWords(part.text), 0),
    limited: false,
  }
}

interface Props {
  revisions: SavedRevision[]
  currentContent: string
  currentImageUrl: string | null
  currentImagePublicId: string | null
  currentImageAltText: string | null
}

export default function CampaignChangeIntelligence({
  revisions,
  currentContent,
  currentImageUrl,
  currentImagePublicId,
  currentImageAltText,
}: Props) {
  const previous = revisions[1]
  const latest = revisions[0]
  const previousContent = previous?.contentText

  const diff = useMemo(
    () => (previousContent !== undefined ? buildWordDiff(previousContent, currentContent) : null),
    [previousContent, currentContent],
  )
  const altTextChanged = previous ? (previous.imageAltText ?? '') !== (currentImageAltText ?? '') : false
  const altTextDiff = useMemo(
    () =>
      previous && altTextChanged
        ? buildWordDiff(previous.imageAltText ?? '', currentImageAltText ?? '')
        : null,
    [previous, currentImageAltText, altTextChanged],
  )

  if (!latest || !previous) return null

  const imageAssetChanged =
    previous.imageUrl !== currentImageUrl || previous.imagePublicId !== currentImagePublicId
  const imageChanged = imageAssetChanged || altTextChanged
  const previousAltText = previous.imageAltText?.trim() || 'No alt text supplied.'
  const currentAltText = currentImageAltText?.trim() || 'No alt text supplied.'

  return (
    <section className="bf-review-section bf-change-intelligence">
      <div className="bf-change-heading">
        <div>
          <h3>What changed since v{previous.version}?</h3>
        </div>
        <span className="bf-change-version">
          v{previous.version} → v{latest.version}
        </span>
      </div>

      {diff?.limited ? (
        <p className="bf-change-empty">This text is too long to compare here. Both versions are saved.</p>
      ) : diff ? (
        <>
          <div className="bf-change-metrics">
            {previousContent === currentContent ? (
              <span>Copy unchanged</span>
            ) : (
              <>
                <span className="bf-change-added">Words added · {diff.added}</span>
                <span className="bf-change-removed">Words removed · {diff.removed}</span>
              </>
            )}
            {imageAssetChanged && <span className="bf-change-image">Image changed</span>}
            {altTextChanged && <span className="bf-change-image">Alt text changed</span>}
            {!imageChanged && (previous.imageUrl || currentImageUrl) && (
              <span className="bf-change-unchanged">Image and alt text unchanged</span>
            )}
          </div>
          {previousContent !== currentContent && (
            <div className="bf-change-diff" aria-label="Word-level revision comparison">
              {diff.parts.map((part, index) =>
                part.type === 'added' ? (
                  <ins key={`${part.type}-${index}`}>{part.text}</ins>
                ) : part.type === 'removed' ? (
                  <del key={`${part.type}-${index}`}>{part.text}</del>
                ) : (
                  <span key={`${part.type}-${index}`}>{part.text}</span>
                ),
              )}
            </div>
          )}
        </>
      ) : null}
      {imageChanged && (
        <section className="bf-change-media" aria-label="Image and alt-text changes">
          <div className="bf-change-media-heading">
            <h4>Image &amp; alt-text changes</h4>
            <span>
              {imageAssetChanged ? 'Image changed' : altTextChanged ? 'Alt text updated' : 'No media changes'}
            </span>
          </div>
          <div className="bf-change-media-grid">
            <article className="bf-change-media-card">
              <strong>Previous · v{previous.version}</strong>
              {previous.imageUrl ? (
                <img
                  src={previous.imageUrl}
                  alt={
                    previousAltText === 'No alt text supplied.' ? 'Previous campaign image' : previousAltText
                  }
                  loading="lazy"
                />
              ) : (
                <div className="bf-change-no-image">No image attached</div>
              )}
              <small>Alt text</small>
              <p>{previousAltText}</p>
            </article>
            <article className="bf-change-media-card current">
              <strong>Current · v{latest.version}</strong>
              {currentImageUrl ? (
                <img
                  src={currentImageUrl}
                  alt={currentAltText === 'No alt text supplied.' ? 'Current campaign image' : currentAltText}
                  loading="lazy"
                />
              ) : (
                <div className="bf-change-no-image">No image attached</div>
              )}
              <small>Alt text</small>
              <p>{currentAltText}</p>
            </article>
          </div>
          {altTextChanged && altTextDiff && (
            <div className="bf-change-alt-diff" aria-label="Alt-text changes">
              <strong>Alt text changes</strong>
              {altTextDiff.limited ? (
                <p>Alt text is too long for an inline comparison.</p>
              ) : (
                <p>
                  {altTextDiff.parts.map((part, index) =>
                    part.type === 'added' ? (
                      <ins key={`alt-${part.type}-${index}`}>{part.text}</ins>
                    ) : part.type === 'removed' ? (
                      <del key={`alt-${part.type}-${index}`}>{part.text}</del>
                    ) : (
                      <span key={`alt-${part.type}-${index}`}>{part.text}</span>
                    ),
                  )}
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </section>
  )
}
