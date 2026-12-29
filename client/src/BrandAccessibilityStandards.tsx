import { contrastRatio, isHexColor } from './lib/wcagContrast'
import { ACCESSIBILITY_ROLE_CONFIG, type AccessibilityColorPair } from './lib/accessibilityStandards'

interface Props {
  value: AccessibilityColorPair[]
  onChange: (value: AccessibilityColorPair[]) => void
}

export default function BrandAccessibilityStandards({ value, onChange }: Props) {
  const update = (role: AccessibilityColorPair['role'], field: 'foreground' | 'background', next: string) => {
    onChange(value.map((pair) => (pair.role === role ? { ...pair, [field]: next } : pair)))
  }

  return (
    <section className="bf-accessibility-standards" aria-labelledby="bf-accessibility-standards-title">
      <div className="bf-accessibility-standards-heading">
        <div>
          <span className="bf-contrast-eyebrow">ACCESSIBILITY</span>
          <h3 id="bf-accessibility-standards-title">Approved color pairs</h3>
          <p>
            Choose readable color pairs for each use. The image audit measures the actual artwork.
            Normal text needs 4.5:1 contrast and large text needs 3:1.
          </p>
        </div>
        <span className="bf-contrast-count">5 standards</span>
      </div>

      <div className="bf-accessibility-role-list">
        {ACCESSIBILITY_ROLE_CONFIG.map((config) => {
          const pair = value.find((item) => item.role === config.role)
          const foreground = pair?.foreground ?? ''
          const background = pair?.background ?? ''
          const valid = isHexColor(foreground) && isHexColor(background)
          const ratio = valid ? contrastRatio(foreground, background) : null
          const passes = ratio !== null && ratio >= config.targetRatio
          return (
            <article className="bf-accessibility-role-row" key={config.role}>
              <div className="bf-accessibility-role-copy">
                <strong>{config.label}</strong>
                <small>{config.description}</small>
                <span className={passes ? 'is-pass' : 'is-fail'}>
                  {ratio === null
                    ? 'Enter valid hex colours'
                    : `${ratio.toFixed(2)}:1 · ${passes ? 'Meets' : 'Below'} ${config.targetRatio.toFixed(1)}:1 target`}
                </span>
              </div>
              <div className="bf-accessibility-role-fields">
                <label>
                  <span>Text</span>
                  <span className="bf-accessibility-color-field">
                    <input
                      type="color"
                      aria-label={`${config.label} text colour picker`}
                      value={isHexColor(foreground) ? foreground : '#17262A'}
                      onChange={(event) =>
                        update(config.role, 'foreground', event.target.value.toUpperCase())
                      }
                    />
                    <input
                      type="text"
                      aria-label={`${config.label} text hex`}
                      value={foreground}
                      maxLength={7}
                      placeholder="#17262A"
                      spellCheck={false}
                      onChange={(event) => update(config.role, 'foreground', event.target.value)}
                    />
                  </span>
                </label>
                <label>
                  <span>Background</span>
                  <span className="bf-accessibility-color-field">
                    <input
                      type="color"
                      aria-label={`${config.label} background colour picker`}
                      value={isHexColor(background) ? background : '#FFFFFF'}
                      onChange={(event) =>
                        update(config.role, 'background', event.target.value.toUpperCase())
                      }
                    />
                    <input
                      type="text"
                      aria-label={`${config.label} background hex`}
                      value={background}
                      maxLength={7}
                      placeholder="#FFFFFF"
                      spellCheck={false}
                      onChange={(event) => update(config.role, 'background', event.target.value)}
                    />
                  </span>
                </label>
              </div>
            </article>
          )
        })}
      </div>
      <p className="bf-accessibility-standards-note">
        Save with the brand profile. If these colors change, run the image audit again.
      </p>
    </section>
  )
}
