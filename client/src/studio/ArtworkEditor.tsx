import { useEffect, useRef, useState } from 'react'
import { ImageUp, Trash2 } from 'lucide-react'
import { blankImage, type Artwork } from './draft'

export default function ArtworkEditor({
  art,
  update,
  busy,
}: {
  art: Artwork
  update: (next: Artwork) => void
  busy: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState('')
  const [drag, setDrag] = useState(false)
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!art.file) return
    const url = URL.createObjectURL(art.file)
    const timer = setTimeout(() => setPreview(url), 0)
    return () => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
  }, [art.file])
  function choose(file?: File) {
    if (!file || busy) return
    if (
      !['image/jpeg', 'image/png'].includes(file.type) ||
      file.size > 5242880 ||
      !file.size ||
      file.name.length > 255
    ) {
      setProblem('Choose a JPG or PNG up to 5 MB with a name under 256 characters.')
      return
    }
    setProblem('')
    setPreview('')
    update({ ...blankImage, file, name: file.name })
  }
  const src = art.file ? preview : art.asset?.secureUrl
  return (
    <div className="art-edit">
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg"
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button
        className="drop"
        data-drag={drag}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          choose(e.dataTransfer.files[0])
        }}
        onClick={() => input.current?.click()}
      >
        {src ? (
          <img src={src} alt={art.alt || 'Artwork preview'} />
        ) : (
          <span className="tile">
            <ImageUp />
          </span>
        )}
        <strong>{src ? 'Replace artwork' : 'Choose an image or drop it here'}</strong>
        <small>JPG or PNG · Up to 5 MB</small>
      </button>
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      {(art.file || art.asset) && (
        <>
          <div className="spread">
            <small>{art.name}</small>
            <button
              className="bare"
              onClick={() => {
                setProblem('')
                update(blankImage)
              }}
            >
              <Trash2 />
              Remove
            </button>
          </div>
          <label>
            Alt text
            <textarea
              value={art.alt}
              maxLength={1000}
              placeholder="Describe the image for someone who can’t see it."
              onChange={(e) => update({ ...art, alt: e.target.value, report: undefined })}
            />
          </label>
          <label className="consent">
            <input
              type="checkbox"
              checked={art.consent}
              onChange={(e) => update({ ...art, consent: e.target.checked })}
            />
            I’ve removed personal and confidential details. This image can be stored in Cloudinary and sent
            for AI review.
          </label>
        </>
      )}
    </div>
  )
}
