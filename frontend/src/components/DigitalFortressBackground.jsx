const NETWORK_NODES = [
  { id: 'n1', cx: 110, cy: 130, r: 4.2, delay: '0s', layer: 'far' },
  { id: 'n2', cx: 280, cy: 215, r: 5.4, delay: '1.2s', layer: 'near' },
  { id: 'n3', cx: 165, cy: 420, r: 4.5, delay: '2.4s', layer: 'far' },
  { id: 'n4', cx: 330, cy: 560, r: 5.2, delay: '0.7s', layer: 'near' },
  { id: 'n5', cx: 140, cy: 760, r: 4.0, delay: '3.1s', layer: 'far' },
  { id: 'n6', cx: 430, cy: 790, r: 4.8, delay: '1.9s', layer: 'near' },
  { id: 'n7', cx: 470, cy: 135, r: 4.6, delay: '2.8s', layer: 'far' },
  { id: 'n8', cx: 720, cy: 95, r: 5.0, delay: '0.9s', layer: 'near' },
  { id: 'n9', cx: 970, cy: 140, r: 4.6, delay: '2.1s', layer: 'far' },
  { id: 'n10', cx: 1165, cy: 220, r: 5.5, delay: '0.4s', layer: 'near' },
  { id: 'n11', cx: 1320, cy: 125, r: 4.2, delay: '3.4s', layer: 'far' },
  { id: 'n12', cx: 1280, cy: 430, r: 4.9, delay: '1.5s', layer: 'near' },
  { id: 'n13', cx: 1105, cy: 575, r: 5.2, delay: '2.7s', layer: 'near' },
  { id: 'n14', cx: 1310, cy: 750, r: 4.3, delay: '0.6s', layer: 'far' },
  { id: 'n15', cx: 1010, cy: 785, r: 4.8, delay: '2.2s', layer: 'far' },
  { id: 'n16', cx: 720, cy: 825, r: 4.5, delay: '1.1s', layer: 'near' },
]

const NETWORK_LINKS = [
  { id: 'l1', d: 'M110 130 L280 215 L470 135 L720 95', pulse: true, delay: '0s', duration: '6.5s' },
  { id: 'l2', d: 'M720 95 L970 140 L1165 220 L1320 125', pulse: true, delay: '2.1s', duration: '7.2s' },
  { id: 'l3', d: 'M110 130 L165 420 L330 560 L140 760', pulse: true, delay: '1.4s', duration: '8.0s' },
  { id: 'l4', d: 'M280 215 L165 420', pulse: false },
  { id: 'l5', d: 'M330 560 L430 790 L720 825 L1010 785', pulse: true, delay: '3.0s', duration: '7.6s' },
  { id: 'l6', d: 'M140 760 L430 790', pulse: false },
  { id: 'l7', d: 'M1165 220 L1280 430 L1105 575 L1310 750', pulse: true, delay: '0.9s', duration: '7.4s' },
  { id: 'l8', d: 'M1010 785 L1105 575', pulse: false },
  { id: 'l9', d: 'M1010 785 L1310 750', pulse: false },
  { id: 'l10', d: 'M280 215 Q500 320 720 440 Q940 320 1165 220', pulse: true, delay: '2.8s', duration: '9.0s' },
  { id: 'l11', d: 'M330 560 Q525 510 720 440 Q915 510 1105 575', pulse: false },
  { id: 'l12', d: 'M470 135 Q560 270 720 440', pulse: false },
  { id: 'l13', d: 'M970 140 Q880 270 720 440', pulse: false },
  { id: 'l14', d: 'M165 420 Q430 430 720 440 Q1000 435 1280 430', pulse: false },
]

const PARTICLES = [
  { id: 'p1', left: '7%', top: '86%', size: 3, mode: 'rise', duration: '15s', delay: '-4s', desktopOnly: false },
  { id: 'p2', left: '14%', top: '72%', size: 2.5, mode: 'rise', duration: '19s', delay: '-11s', desktopOnly: false },
  { id: 'p3', left: '21%', top: '92%', size: 3.5, mode: 'rise', duration: '17s', delay: '-7s', desktopOnly: false },
  { id: 'p4', left: '29%', top: '84%', size: 2, mode: 'rise', duration: '23s', delay: '-15s', desktopOnly: true },
  { id: 'p5', left: '38%', top: '90%', size: 3, mode: 'rise', duration: '18s', delay: '-2s', desktopOnly: true },
  { id: 'p6', left: '62%', top: '88%', size: 2.5, mode: 'rise', duration: '16s', delay: '-9s', desktopOnly: true },
  { id: 'p7', left: '71%', top: '94%', size: 3.5, mode: 'rise', duration: '21s', delay: '-14s', desktopOnly: false },
  { id: 'p8', left: '79%', top: '79%', size: 2.5, mode: 'rise', duration: '14s', delay: '-6s', desktopOnly: false },
  { id: 'p9', left: '87%', top: '91%', size: 3, mode: 'rise', duration: '20s', delay: '-12s', desktopOnly: false },
  { id: 'p10', left: '93%', top: '76%', size: 2, mode: 'rise', duration: '17s', delay: '-3s', desktopOnly: true },
  { id: 'p11', left: '6%', top: '24%', size: 2.5, mode: 'drift', duration: '24s', delay: '-8s', desktopOnly: false },
  { id: 'p12', left: '12%', top: '48%', size: 3, mode: 'drift', duration: '28s', delay: '-18s', desktopOnly: true },
  { id: 'p13', left: '18%', top: '14%', size: 2, mode: 'drift', duration: '21s', delay: '-5s', desktopOnly: false },
  { id: 'p14', left: '74%', top: '19%', size: 3, mode: 'drift', duration: '25s', delay: '-14s', desktopOnly: false },
  { id: 'p15', left: '82%', top: '37%', size: 2.5, mode: 'drift', duration: '22s', delay: '-9s', desktopOnly: true },
  { id: 'p16', left: '89%', top: '58%', size: 3.5, mode: 'drift', duration: '26s', delay: '-17s', desktopOnly: false },
  { id: 'p17', left: '46%', top: '12%', size: 2.5, mode: 'drift', duration: '29s', delay: '-12s', desktopOnly: true },
  { id: 'p18', left: '54%', top: '82%', size: 2.5, mode: 'drift', duration: '24s', delay: '-19s', desktopOnly: true },
  { id: 'p19', left: '25%', top: '34%', size: 2, mode: 'rise', duration: '22s', delay: '-10s', desktopOnly: true },
  { id: 'p20', left: '68%', top: '42%', size: 2, mode: 'rise', duration: '20s', delay: '-16s', desktopOnly: true },
]

const LIGHT_TRAILS = [
  { id: 't1', className: 'df-trail df-trail-1' },
  { id: 't2', className: 'df-trail df-trail-2' },
  { id: 't3', className: 'df-trail df-trail-3 df-desktop-only' },
  { id: 't4', className: 'df-trail df-trail-4 df-desktop-only' },
]

export function DigitalFortressBackground() {
  const farNodes = NETWORK_NODES.filter((node) => node.layer === 'far')
  const nearNodes = NETWORK_NODES.filter((node) => node.layer === 'near')

  return (
    <div className="df-stage" aria-hidden="true">
      <div className="df-atmosphere" />
      <div className="df-ambient-wave df-wave-1" />
      <div className="df-ambient-wave df-wave-2 df-desktop-only" />
      <div className="df-grid-horizon" />

      <div className="df-orb df-orb-1" />
      <div className="df-orb df-orb-2" />
      <div className="df-orb df-orb-3 df-desktop-only" />

      <div className="df-rays">
        <span className="df-ray df-ray-1" />
        <span className="df-ray df-ray-2" />
        <span className="df-ray df-ray-3 df-desktop-only" />
      </div>

      <svg
        className="df-network-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <defs>
          <radialGradient id="df-node-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#8bf2ff" stopOpacity="0.95" />
            <stop offset="45%" stopColor="#2dd4ff" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="df-mesh-layer df-mesh-far">
          {NETWORK_LINKS.map((link) => (
            <path
              key={link.id}
              d={link.d}
              className="df-link-line"
            />
          ))}
          {NETWORK_LINKS.filter((link) => link.pulse).map((link) => (
            <path
              key={`${link.id}-pulse`}
              d={link.d}
              className="df-energy-pulse"
              style={{
                '--pulse-delay': link.delay,
                '--pulse-duration': link.duration,
              }}
            />
          ))}
          {farNodes.map((node) => (
            <g
              key={node.id}
              className="df-node-group"
              style={{ '--node-delay': node.delay }}
            >
              <circle cx={node.cx} cy={node.cy} r={node.r * 3.4} fill="url(#df-node-glow)" />
              <circle cx={node.cx} cy={node.cy} r={node.r} className="df-node-core" />
            </g>
          ))}
        </g>

        <g className="df-mesh-layer df-mesh-near">
          {nearNodes.map((node) => (
            <g
              key={node.id}
              className="df-node-group"
              style={{ '--node-delay': node.delay }}
            >
              <circle cx={node.cx} cy={node.cy} r={node.r * 3.8} fill="url(#df-node-glow)" />
              <circle cx={node.cx} cy={node.cy} r={node.r} className="df-node-core df-node-bright" />
            </g>
          ))}
        </g>
      </svg>

      <div className="df-shield-stage">
        <div className="df-shield-aura" />
        <div className="df-orbital-ring df-ring-outer" />
        <div className="df-orbital-ring df-ring-inner" />

        <div className="df-shield-3d">
          <svg
            className="df-shield-svg"
            viewBox="0 0 360 420"
            fill="none"
          >
            <defs>
              <linearGradient id="df-shield-body" x1="180" y1="18" x2="180" y2="402" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#6be7ff" stopOpacity="0.24" />
                <stop offset="48%" stopColor="#2563eb" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.22" />
              </linearGradient>
              <linearGradient id="df-shield-stroke" x1="40" y1="22" x2="320" y2="395" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#7cf0ff" stopOpacity="0.92" />
                <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.9" />
              </linearGradient>
              <linearGradient id="df-shield-facet" x1="180" y1="44" x2="180" y2="372" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id="df-lock-fill" x1="180" y1="158" x2="180" y2="262" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#a5f3fc" stopOpacity="0.95" />
                <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#2563eb" stopOpacity="0.92" />
              </linearGradient>
              <clipPath id="df-shield-clip">
                <path d="M180 22 L316 74 V188 C316 286 258 358 180 398 C102 358 44 286 44 188 V74 L180 22 Z" />
              </clipPath>
              <linearGradient id="df-scan-band" x1="180" y1="0" x2="180" y2="120" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                <stop offset="50%" stopColor="#7cf0ff" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </linearGradient>
            </defs>

            <path
              d="M180 12 L328 68 V190 C328 295 266 370 180 410 C94 370 32 295 32 190 V68 L180 12 Z"
              stroke="#38bdf8"
              strokeOpacity="0.25"
              strokeWidth="1.2"
              strokeDasharray="6 8"
            />

            <path
              d="M180 22 L316 74 V188 C316 286 258 358 180 398 C102 358 44 286 44 188 V74 L180 22 Z"
              fill="url(#df-shield-body)"
              stroke="url(#df-shield-stroke)"
              strokeWidth="2.4"
            />

            <path
              d="M180 42 L296 86 V186 C296 271 246 334 180 372 C114 334 64 271 64 186 V86 L180 42 Z"
              fill="url(#df-shield-facet)"
              stroke="#7dd3fc"
              strokeOpacity="0.42"
              strokeWidth="1.2"
            />

            <path
              d="M180 42 V372 M64 150 H122 M238 150 H296 M94 272 L145 245 M266 272 L215 245"
              stroke="#67e8f9"
              strokeOpacity="0.28"
              strokeWidth="1"
            />

            <g clipPath="url(#df-shield-clip)">
              <rect
                x="32"
                y="0"
                width="296"
                height="110"
                fill="url(#df-scan-band)"
                className="df-shield-scan"
              />
            </g>

            <circle
              cx="180"
              cy="206"
              r="72"
              stroke="#67e8f9"
              strokeOpacity="0.34"
              strokeWidth="1.3"
              strokeDasharray="10 6"
              className="df-lock-reticle"
            />
            <circle
              cx="180"
              cy="206"
              r="54"
              stroke="#3b82f6"
              strokeOpacity="0.42"
              strokeWidth="1.2"
            />

            <path
              d="M153 184 V166 C153 150.5 165.1 138 180 138 C194.9 138 207 150.5 207 166 V184"
              stroke="url(#df-lock-fill)"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <rect
              x="136"
              y="182"
              width="88"
              height="68"
              rx="14"
              fill="rgb(8 24 58 / 74%)"
              stroke="url(#df-lock-fill)"
              strokeWidth="3"
            />
            <circle cx="180" cy="211" r="9" fill="#99f6ff" />
            <path d="M176.5 217 L183.5 217 L185.5 233 H174.5 Z" fill="#67e8f9" />

            <circle cx="180" cy="22" r="3.5" fill="#a5f3fc" />
            <circle cx="316" cy="74" r="3" fill="#67e8f9" />
            <circle cx="44" cy="74" r="3" fill="#67e8f9" />
            <circle cx="180" cy="398" r="3.5" fill="#a5f3fc" />
          </svg>
        </div>
      </div>

      <div className="df-trails">
        {LIGHT_TRAILS.map((trail) => (
          <span key={trail.id} className={trail.className} />
        ))}
      </div>

      <div className="df-particles">
        {PARTICLES.map((particle) => (
          <span
            key={particle.id}
            className={`df-particle df-particle-${particle.mode}${particle.desktopOnly ? ' df-desktop-only' : ''}`}
            style={{
              left: particle.left,
              top: particle.top,
              '--p-size': `${particle.size}px`,
              '--p-duration': particle.duration,
              '--p-delay': particle.delay,
            }}
          />
        ))}
      </div>
    </div>
  )
}
