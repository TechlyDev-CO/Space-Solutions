export function WelcomeArt() {
  return (
    <div className="welcome-art">
      <strong>Cabinet Studio</strong>
      <CabinetArt />
      <div>
        <h2>From the drawing to the job site.</h2>
        <p>Plan the build, coordinate your crew and walk clients through the design.</p>
      </div>
    </div>
  );
}

export function CabinetArt() {
  return (
      <svg viewBox="0 0 640 420" aria-hidden="true" fill="none" stroke="#123931" strokeWidth="2" strokeLinejoin="round">
        <defs>
          <pattern id="veneer" width="12" height="80" patternUnits="userSpaceOnUse">
            <rect width="12" height="80" fill="#dcaf7e" stroke="none" />
            <path d="M3 0q-2 22 0 40t0 40M9 0q1 23 0 40t0 40" stroke="#9e6840" strokeOpacity=".35" strokeWidth="1" />
          </pattern>
        </defs>
        <g stroke="#bce3d0" strokeWidth="1" opacity=".6">
          <path d="m60 114 356-80m-356 70v22m356-102v22M39 141v146m-9-146h18m-18 146h18M235 382l337-84m-337 74v20m337-104v20" />
          <path strokeDasharray="4 5" d="M60 114v171l175 97V195L60 114zm356-80v162l156 102V111L416 34" />
        </g>
        <path d="m64 142 349-80 155 63-337 83Z" fill="#f3ebd7" />
        <path d="M64 142v146l167 77V208Z" fill="#82b3a5" />
        <path d="M231 208v157l337-85V125Z" fill="#647b6c" />
        <g transform="matrix(1 -.247 0 1 232 209)">
          <path d="M0 0h336v145H0z" fill="#d2e5d7" />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={"translate(" + n * 112 + " 0)"}>
              {n === 1 ? (
                <>
                  <path d="M1 1h110v143H1z" fill="url(#veneer)" />
                  <path d="M1 48h110M1 96h110" />
                  {[14, 62, 110].map((y) => (
                    <path key={y} d={"M38 " + y + "h36"} strokeWidth="4" />
                  ))}
                </>
              ) : (
                <>
                  <path d="M1 1h54v143H1zM57 1h54v143H57z" fill={n === 2 ? "url(#veneer)" : "#c5ded1"} />
                  <path d="M45 16v30m22-30v30" strokeWidth="4" />
                </>
              )}
            </g>
          ))}
        </g>
        <path d="m58 132 354-81 162 65-343 86Z" fill="#fff5df" />
        <path d="M58 132v12l173 72 343-87v-13l-343 86Z" fill="#d4c6a9" />
        <path d="M231 202v14" />
        <path d="m218 125 94-22 60 23-94 24Z" fill="#668980" />
        <path d="m227 126 86-20 49 19-86 21Z" fill="#17493d" />
        <path d="M234 114V88c0-25 34-17 34 1v12" strokeWidth="9" stroke="#a58050" />
        <path d="M232 114V88c0-25 34-17 34 1v12" strokeWidth="3" stroke="#ffdfa1" />
      </svg>
  );
}
