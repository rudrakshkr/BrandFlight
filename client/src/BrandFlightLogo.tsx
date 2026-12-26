export default function BrandFlightLogo({
  variant = 'header',
}: {
  variant?: 'header' | 'auth' | 'verification'
}) {
  return (
    <span className={'wordmark ' + variant}>
      <img src="/brandflight-mark.svg" width="32" height="32" alt="" />
      BrandFlight
    </span>
  )
}
