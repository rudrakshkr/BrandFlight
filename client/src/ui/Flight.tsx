// Keep motion independent from the illustration so reduced motion can disable it.
export default function Flight() {
  return (
    <svg className="flight" viewBox="0 0 500 145" aria-hidden="true">
      <path
        className="flight-path"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeDasharray="5 6"
        d="M-10 112C100 119 178 22 119 26C51 31 142 181 323 68"
      />
      <g className="plane">
        <path d="M278 48L402 12 339 105 325 68Z" fill="#fffef6" />
        <path d="M278 48L402 12 314 63Z" fill="#0d7566" />
        <path d="M314 63L402 12 325 68 310 91Z" fill="#95cfb9" />
        <path d="M325 68L310 91 330 81Z" fill="#07443f" />
        <path d="M325 68L402 12 339 105Z" fill="#095950" />
      </g>
    </svg>
  )
}
